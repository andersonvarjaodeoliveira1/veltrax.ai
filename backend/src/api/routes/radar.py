"""Radar de formatos: vídeos curtos de canais pequenos que estouraram (API oficial do YouTube).

Os achados são de todos; o administrador escolhe os nichos e quem vê (só ele ou todos os membros).
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ... import format_radar as radar
from ...database import get_db
from .multiplier import _user_id

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/radar", tags=["radar"])

# Atualizar na mão gasta cota da API: no máximo uma vez a cada 10 minutos.
MANUAL_EVERY = timedelta(minutes=10)


async def _viewer(request: Request, db: AsyncSession) -> tuple[str, bool, dict[str, Any]]:
    user_id = await _user_id(request, db)
    row = (await db.execute(text("SELECT is_admin FROM users WHERE id = :u"), {"u": user_id})).first()
    return user_id, bool(row and row[0]), await radar.state(db)


async def _admin(request: Request, db: AsyncSession) -> dict[str, Any]:
    _, admin, state = await _viewer(request, db)
    if not admin:
        raise HTTPException(status_code=403, detail="Só o administrador muda o radar")
    return state


def _iso(value: datetime | None) -> str | None:
    return value.astimezone(timezone.utc).isoformat() if value else None


async def _niches(db: AsyncSession) -> list[dict[str, Any]]:
    rows = (await db.execute(text("""
        SELECT n.id, n.name, n.query, n.language, n.region, COUNT(f.video_id)
        FROM radar_niches n LEFT JOIN radar_finds f ON f.niche_id = n.id
        WHERE n.active GROUP BY n.id ORDER BY n.created_at, n.name"""))).all()
    return [{"id": r[0], "name": r[1], "query": r[2], "language": r[3], "region": r[4], "finds": int(r[5] or 0)} for r in rows]


@router.get("/status")
async def status(request: Request, db: AsyncSession = Depends(get_db)):
    """Quem pode ver, se a chave está configurada (nunca o valor) e como foi a última varredura."""
    _, admin, state = await _viewer(request, db)
    out: dict[str, Any] = {
        "can_view": admin or state["audience"] == "members",
        "admin": admin,
        "configured": radar.api_key() is not None,
        "last_sweep_at": _iso(state["last_sweep_at"]),
        "rules": {"max_subscribers": radar.MAX_SUBSCRIBERS, "min_views": radar.MIN_VIEWS, "min_ratio": radar.MIN_RATIO,
                  "window_days": radar.WINDOW_DAYS, "keep_days": radar.KEEP_DAYS},
    }
    if admin:
        out.update({"audience": state["audience"], "last_error": state["last_error"], "last_found": state["last_found"]})
    return out


@router.get("/finds")
async def finds(request: Request, niche: str = "", db: AsyncSession = Depends(get_db)):
    """Os achados, do maior destaque para o menor; com `niche`, só os daquele nicho."""
    _, admin, state = await _viewer(request, db)
    if not admin and state["audience"] != "members":
        raise HTTPException(status_code=403, detail="O radar de formatos ainda não está liberado para a sua conta.")
    clauses, params = ["n.active"], {}
    if niche:
        clauses.append("f.niche_id = :niche")
        params["niche"] = niche
    rows = (await db.execute(text(f"""
        SELECT f.video_id, f.niche_id, n.name, f.title, f.channel_title, f.thumbnail, f.published_at, f.duration_seconds,
               f.views, f.likes, f.comments, f.subscribers, f.ratio, f.refreshed_at
        FROM radar_finds f JOIN radar_niches n ON n.id = f.niche_id
        WHERE {' AND '.join(clauses)} ORDER BY f.ratio DESC, f.views DESC LIMIT 120"""), params)).all()
    items = [{
        "video_id": r[0], "niche_id": r[1], "niche": r[2], "title": r[3], "channel": r[4], "thumbnail": r[5],
        "published_at": _iso(r[6]), "duration_seconds": int(r[7] or 0), "views": int(r[8] or 0), "likes": int(r[9] or 0),
        "comments": int(r[10] or 0), "subscribers": int(r[11] or 0), "ratio": float(r[12] or 0), "refreshed_at": _iso(r[13]),
        "url": f"https://www.youtube.com/shorts/{r[0]}",
    } for r in rows]
    return {"niches": await _niches(db), "items": items}


@router.post("/sweep")
async def sweep_now(request: Request, db: AsyncSession = Depends(get_db)):
    """Atualiza agora (só administrador)."""
    state = await _admin(request, db)
    last = state["last_sweep_at"]
    if last and not state["last_error"] and datetime.now(timezone.utc) - last < MANUAL_EVERY:
        raise HTTPException(status_code=429, detail="O radar acabou de ser atualizado. Espere alguns minutos para atualizar de novo.")
    try:
        done = await radar.sweep(db)
    except radar.RadarError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if done["error"] and not done["found"]:
        raise HTTPException(status_code=400, detail=done["error"])
    return done


@router.post("/niches")
async def add_niche(request: Request, db: AsyncSession = Depends(get_db)):
    await _admin(request, db)
    body = await request.json()
    try:
        return await radar.add_niche(db, str(body.get("name") or ""), str(body.get("query") or ""),
                                     str(body.get("language") or ""), str(body.get("region") or ""))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/niches/{niche_id}")
async def remove_niche(niche_id: str, request: Request, db: AsyncSession = Depends(get_db)):
    """Tira o nicho do radar; os achados dele saem junto."""
    await _admin(request, db)
    result = await db.execute(text("DELETE FROM radar_niches WHERE id = :id"), {"id": niche_id})
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Nicho não encontrado")
    await db.commit()
    return {"ok": True}


@router.post("/audience")
async def set_audience(request: Request, db: AsyncSession = Depends(get_db)):
    """Quem vê o radar: só o administrador ou todos os membros."""
    await _admin(request, db)
    audience = str((await request.json()).get("audience") or "")
    if audience not in radar.AUDIENCES:
        raise HTTPException(status_code=400, detail="Escolha quem vê o radar: só o administrador ou todos os membros")
    await db.execute(text("UPDATE radar_state SET audience = :a WHERE id = 1"), {"a": audience})
    await db.commit()
    return {"ok": True, "audience": audience}
