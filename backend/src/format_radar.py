"""Radar de formatos: vídeos curtos de canais pequenos que estouraram, por nicho.

Fonte única: a API oficial de dados do YouTube (search, videos e channels). Nada é raspado e nenhum vídeo é
baixado. A nota de destaque é uma conta simples sobre os números do próprio YouTube: visualizações divididas
pelos inscritos do canal. Os achados ficam guardados por poucos dias (as regras da API pedem no máximo 30).

Custo de cota por nicho: 100 (busca) + 1 (vídeos) + 1 (canais). Com a cota padrão de 10.000 por dia cabem
dezenas de nichos numa varredura diária.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

YOUTUBE_API = os.getenv("YOUTUBE_API_URL", "https://www.googleapis.com/youtube/v3").rstrip("/")
WINDOW_DAYS = int(os.getenv("RADAR_WINDOW_DAYS", "7"))
# "Canal pequeno" e "estourou": limites da nota de destaque.
MAX_SUBSCRIBERS = int(os.getenv("RADAR_MAX_SUBSCRIBERS", "50000"))
MIN_VIEWS = int(os.getenv("RADAR_MIN_VIEWS", "10000"))
MIN_RATIO = float(os.getenv("RADAR_MIN_RATIO", "2"))
MAX_SECONDS = int(os.getenv("RADAR_MAX_SECONDS", "180"))
KEEP_DAYS = min(int(os.getenv("RADAR_KEEP_DAYS", "14")), 30)
MAX_NICHES = 30
SWEEP_EVERY = timedelta(hours=int(os.getenv("RADAR_SWEEP_HOURS", "20")))
CHECK_SECONDS = 30 * 60
AUDIENCES = ("admin", "members")

WRONG_KEY = ("O YouTube não aceitou a chave que está no servidor (a chave do Gemini não serve para o YouTube). Crie uma chave da "
             "YouTube Data API v3 no Google Cloud e cole em Admin, Configurações, no campo Chave da API de dados do YouTube.")
# Motivos de recusa do Google que o administrador resolve, em português.
REASONS = {
    "quotaExceeded": "A cota diária da API do YouTube acabou. O radar volta a atualizar amanhã.",
    "dailyLimitExceeded": "A cota diária da API do YouTube acabou. O radar volta a atualizar amanhã.",
    "keyInvalid": "A chave da API do YouTube não é válida. Confira a chave em Admin, Configurações.",
    "badRequest": "A chave da API do YouTube não é válida. Confira a chave em Admin, Configurações.",
    "accessNotConfigured": "A API de dados do YouTube (YouTube Data API v3) não está ativada no projeto do Google Cloud dessa chave. Ative a API no projeto e atualize de novo.",
    "API_KEY_SERVICE_BLOCKED": "A chave do Google não tem permissão para a API de dados do YouTube. Libere a YouTube Data API v3 nas restrições da chave.",
    # A chave do Gemini (Admin, "Chave do Google") não é aceita pelo YouTube: precisa de uma chave própria da API de dados.
    "CREDENTIALS_MISSING": WRONG_KEY,
    "UNAUTHENTICATED": WRONG_KEY,
    "forbidden": "O Google recusou a chave para a API de dados do YouTube. Confira as restrições da chave no Google Cloud.",
}


class RadarError(Exception):
    """Falha que o administrador precisa ler (a mensagem já vai pronta para a tela)."""


def api_key() -> str | None:
    """A chave em uso: a da API do YouTube ou, sem ela, a do Google (Admin, Configurações). Nunca é devolvida à tela."""
    from .config import get_config

    try:
        return (get_config().resolve_youtube_data_api_key() or "").strip() or None
    except Exception:  # configuração incompleta não derruba o status
        logger.warning("radar: não consegui ler a chave do YouTube", exc_info=True)
        return None


def parse_duration(value: Any) -> int:
    """Duração ISO 8601 da API (PT1M5S) em segundos."""
    match = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", str(value or ""))
    if not match:
        return 0
    days, hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return days * 86400 + hours * 3600 + minutes * 60 + seconds


def _int(value: Any) -> int:
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return 0


def ratio(views: int, subscribers: int) -> float:
    """Quantas vezes o vídeo passou o tamanho do canal (visualizações ÷ inscritos)."""
    return round(views / max(subscribers, 1), 2)


def is_find(views: int, subscribers: int, seconds: int) -> bool:
    """Vídeo curto, de canal pequeno, com muito mais visualizações do que o canal tem de inscritos."""
    if not 0 < seconds <= MAX_SECONDS or subscribers <= 0:
        return False
    return subscribers <= MAX_SUBSCRIBERS and views >= MIN_VIEWS and ratio(views, subscribers) >= MIN_RATIO


def _thumbnail(snippet: dict[str, Any]) -> str:
    thumbs = snippet.get("thumbnails") or {}
    for size in ("high", "medium", "default"):
        url = str((thumbs.get(size) or {}).get("url") or "")
        if url.startswith("https://"):
            return url
    return ""


def _when(value: Any) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None


async def _get(client: httpx.AsyncClient, path: str, params: dict[str, str]) -> dict[str, Any]:
    """Uma chamada à API. A chave vai nos parâmetros e nunca entra em mensagem de erro nem no registro."""
    try:
        response = await client.get(f"{YOUTUBE_API}/{path}", params=params)
    except httpx.HTTPError as exc:
        raise RadarError(f"Não consegui falar com a API do YouTube ({type(exc).__name__}). Tente de novo em alguns minutos.") from None
    try:
        body = response.json() if response.content else {}
    except ValueError:
        body = {}
    if response.status_code >= 400 or "error" in body:
        error = (body or {}).get("error") or {}
        details = error.get("errors") or [{}]
        reason = str(details[0].get("reason") or error.get("status") or "")
        for info in error.get("details") or []:
            reason = str(info.get("reason") or reason)
        raise RadarError(REASONS.get(reason) or f"A API do YouTube recusou o pedido (erro {response.status_code}{', ' + reason if reason else ''}).")
    return body


async def search_niche(client: httpx.AsyncClient, key: str, niche: dict[str, Any], now: datetime) -> list[dict[str, Any]]:
    """Os vídeos curtos mais vistos da semana para o termo do nicho que passam na nota de destaque."""
    found = await _get(client, "search", {
        "key": key, "part": "id", "type": "video", "videoDuration": "short", "order": "viewCount", "maxResults": "50",
        "q": str(niche["query"]), "publishedAfter": (now - timedelta(days=WINDOW_DAYS)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "relevanceLanguage": str(niche.get("language") or "pt"), "regionCode": str(niche.get("region") or "BR"),
    })
    ids = [str((item.get("id") or {}).get("videoId") or "") for item in found.get("items") or []]
    ids = [video_id for video_id in dict.fromkeys(ids) if video_id]
    if not ids:
        return []
    videos = (await _get(client, "videos", {"key": key, "part": "snippet,statistics,contentDetails", "id": ",".join(ids), "maxResults": "50"})).get("items") or []
    channel_ids = list(dict.fromkeys(str((v.get("snippet") or {}).get("channelId") or "") for v in videos))
    channel_ids = [channel_id for channel_id in channel_ids if channel_id]
    subscribers: dict[str, int] = {}
    if channel_ids:
        channels = (await _get(client, "channels", {"key": key, "part": "statistics", "id": ",".join(channel_ids[:50]), "maxResults": "50"})).get("items") or []
        for channel in channels:
            stats = channel.get("statistics") or {}
            # Canal que esconde os inscritos fica de fora: sem o número não há como dizer que é pequeno.
            if not stats.get("hiddenSubscriberCount"):
                subscribers[str(channel.get("id") or "")] = _int(stats.get("subscriberCount"))
    finds: list[dict[str, Any]] = []
    for video in videos:
        snippet, stats = video.get("snippet") or {}, video.get("statistics") or {}
        channel_id = str(snippet.get("channelId") or "")
        views, subs = _int(stats.get("viewCount")), subscribers.get(channel_id, 0)
        seconds = parse_duration((video.get("contentDetails") or {}).get("duration"))
        if not is_find(views, subs, seconds):
            continue
        finds.append({
            "video_id": str(video.get("id") or ""), "title": str(snippet.get("title") or "")[:300], "channel_id": channel_id,
            "channel_title": str(snippet.get("channelTitle") or "")[:160], "thumbnail": _thumbnail(snippet),
            "published_at": _when(snippet.get("publishedAt")), "duration_seconds": seconds, "views": views,
            "likes": _int(stats.get("likeCount")), "comments": _int(stats.get("commentCount")), "subscribers": subs,
            "ratio": ratio(views, subs),
        })
    return [find for find in finds if find["video_id"]]


async def active_niches(db: AsyncSession) -> list[dict[str, Any]]:
    rows = (await db.execute(text(
        "SELECT id, name, query, language, region FROM radar_niches WHERE active ORDER BY created_at, name LIMIT :n"), {"n": MAX_NICHES})).all()
    return [{"id": r[0], "name": r[1], "query": r[2], "language": r[3], "region": r[4]} for r in rows]


async def sweep(db: AsyncSession, *, client: httpx.AsyncClient | None = None, now: datetime | None = None) -> dict[str, Any]:
    """Varre todos os nichos, guarda os achados e apaga os antigos. Devolve o resumo; o erro fica guardado para o administrador."""
    key = api_key()
    if not key:
        raise RadarError("A chave da API do YouTube não está configurada. Cole a chave em Admin, Configurações.")
    now = now or datetime.now(timezone.utc)
    niches = await active_niches(db)
    own = client is None
    client = client or httpx.AsyncClient(timeout=httpx.Timeout(30, connect=15))
    found, error = 0, None
    try:
        for niche in niches:
            try:
                finds = await search_niche(client, key, niche, now)
            except RadarError as exc:
                # Cota ou chave: não adianta insistir nos outros nichos.
                error = str(exc)
                break
            for find in finds:
                await db.execute(text("""
                    INSERT INTO radar_finds (video_id, niche_id, title, channel_id, channel_title, thumbnail, published_at,
                        duration_seconds, views, likes, comments, subscribers, ratio, found_at, refreshed_at)
                    VALUES (:video_id, :niche_id, :title, :channel_id, :channel_title, :thumbnail, :published_at,
                        :duration_seconds, :views, :likes, :comments, :subscribers, :ratio, :now, :now)
                    ON CONFLICT (video_id, niche_id) DO UPDATE SET title = EXCLUDED.title, channel_title = EXCLUDED.channel_title,
                        thumbnail = EXCLUDED.thumbnail, views = EXCLUDED.views, likes = EXCLUDED.likes, comments = EXCLUDED.comments,
                        subscribers = EXCLUDED.subscribers, ratio = EXCLUDED.ratio, refreshed_at = EXCLUDED.refreshed_at"""),
                    {**find, "niche_id": niche["id"], "now": now})
            found += len(finds)
        # Dado do YouTube não fica guardado além do prazo: sai o que não foi visto de novo.
        await db.execute(text("DELETE FROM radar_finds WHERE refreshed_at < :limit"), {"limit": now - timedelta(days=KEEP_DAYS)})
        await db.execute(text("UPDATE radar_state SET last_sweep_at = :now, last_error = :error, last_found = :found WHERE id = 1"),
                         {"now": now, "error": error, "found": found})
        await db.commit()
    finally:
        if own:
            await client.aclose()
    return {"niches": len(niches), "found": found, "error": error}


async def state(db: AsyncSession) -> dict[str, Any]:
    row = (await db.execute(text("SELECT audience, last_sweep_at, last_error, last_found FROM radar_state WHERE id = 1"))).first()
    if not row:
        return {"audience": "admin", "last_sweep_at": None, "last_error": None, "last_found": 0}
    return {"audience": row[0] if row[0] in AUDIENCES else "admin", "last_sweep_at": row[1], "last_error": row[2], "last_found": int(row[3] or 0)}


async def due(db: AsyncSession, now: datetime | None = None) -> bool:
    last = (await state(db))["last_sweep_at"]
    return last is None or (now or datetime.now(timezone.utc)) - last >= SWEEP_EVERY


async def add_niche(db: AsyncSession, name: str, query: str, language: str, region: str) -> dict[str, Any]:
    name, query = " ".join(name.split())[:80], " ".join(query.split())[:160]
    language, region = (language or "pt").strip().lower()[:8], (region or "BR").strip().upper()[:4]
    if len(name) < 2 or len(query) < 2:
        raise ValueError("Escreva o nome do nicho e o termo de busca.")
    if not re.fullmatch(r"[a-z]{2}(-[a-z]{2})?", language) or not re.fullmatch(r"[A-Z]{2}", region):
        raise ValueError("Idioma e país usam duas letras. Ex.: pt e BR, en e US.")
    total = (await db.execute(text("SELECT COUNT(*) FROM radar_niches WHERE active"))).scalar() or 0
    if total >= MAX_NICHES:
        raise ValueError(f"O radar acompanha até {MAX_NICHES} nichos. Remova um para adicionar outro.")
    if (await db.execute(text("SELECT 1 FROM radar_niches WHERE lower(name) = lower(:n)"), {"n": name})).first():
        raise ValueError("Já existe um nicho com esse nome.")
    niche = {"id": str(uuid.uuid4()), "name": name, "query": query, "language": language, "region": region}
    await db.execute(text("INSERT INTO radar_niches (id, name, query, language, region) VALUES (:id, :name, :query, :language, :region)"), niche)
    await db.commit()
    return niche


async def sweep_forever(session_factory) -> None:
    """Uma varredura por dia, no processo da API. Sem chave configurada, só espera."""
    await asyncio.sleep(120)
    while True:
        try:
            if api_key():
                async with session_factory() as db:
                    if await due(db):
                        done = await sweep(db)
                        logger.info("radar de formatos: %s nichos, %s achados%s", done["niches"], done["found"], f" (parou: {done['error']})" if done["error"] else "")
        except asyncio.CancelledError:
            raise
        except RadarError as exc:
            logger.warning("radar de formatos adiado: %s", exc)
        except Exception:
            logger.warning("falha na varredura do radar de formatos", exc_info=True)
        await asyncio.sleep(CHECK_SECONDS)
