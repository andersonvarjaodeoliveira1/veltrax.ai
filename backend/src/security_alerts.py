"""Alertas de segurança por e-mail: agrupa os sinais (varreduras, robôs, tentativas de copiar) e manda um resumo."""
from __future__ import annotations

import asyncio
import logging
import os
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from html import escape

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from .auth_headers import get_authenticated_user_id
from .config import get_config
from .database import get_db
from .services.email_service import EmailContent, SesEmailService

logger = logging.getLogger(__name__)

# Quem recebe os alertas. Pode ser trocado na hospedagem com SECURITY_ALERT_EMAILS (lista separada por vírgula).
DEFAULT_ALERT_EMAILS = ("andersonvarjaodeoliveira1@gmail.com", "gringatools@gmail.com")
FLUSH_SECONDS = 300
MAX_EVENTS_PER_MAIL = 60
USER_THROTTLE_SECONDS = 600
BRT = timezone(timedelta(hours=-3))

KINDS = {
    "contextmenu": "clicou com o botão direito na página",
    "devtools_shortcut": "tentou abrir as ferramentas do navegador (F12 / Ctrl+Shift+I)",
    "view_source": "tentou ver o código-fonte da página (Ctrl+U)",
    "paste_code": "colou um trecho parecido com código em um campo",
    "copy_large": "copiou um bloco grande de texto da tela",
    "automation": "navegador automatizado / robô detectado (conta bloqueada)",
    "ai_agent": "agente de IA usando a conta para ler o sistema (conta bloqueada)",
    "ai_probe": "a conta pediu um arquivo que só robôs e assistentes de IA procuram",
    "ai_visit": "robô ou assistente de IA tentou ler o site (recusado)",
    "ai_probe_visit": "alguém sem conta pediu um arquivo que só robôs de IA procuram (recusado)",
    "blocked": "conta bloqueada por atividade incomum (2 tentativas)",
    "ip_blocked": "alguém sem conta pediu um arquivo que só robôs de IA procuram (endereço bloqueado)",
    "probe_visit": "alguém sem conta pediu um arquivo que só invasor procura, como .env ou .git (recusado)",
    "source_probe_visit": "alguém sem conta pediu vários arquivos de código do site em menos de 1 minuto (recusado)",
    "ip_blocked_probe": "alguém sem conta pediu um arquivo que só invasor procura, como .env ou .git (endereço bloqueado)",
    "ip_blocked_source": "alguém sem conta pediu vários arquivos de código do site em menos de 1 minuto (endereço bloqueado)",
    "ip_blocked_manual": "endereço bloqueado pelo administrador",
    "ip_admin": "pedido de robô ou de invasor vindo de um endereço que um administrador usa (endereço não bloqueado)",
    "blocked_by_ip": "conta bloqueada: entrou pelo endereço que a proteção contra robôs bloqueou",
    "blocked_manual": "conta bloqueada pelo administrador",
    "scanner": "ferramenta de varredura bloqueada",
    "probe": "tentou acessar um caminho de sondagem",
    "rate": "excesso de requisições (bloqueado)",
    "ban": "muitos erros 404 seguidos (IP bloqueado)",
}


def recipients() -> list[str]:
    raw = os.getenv("SECURITY_ALERT_EMAILS", "")
    items = [item.strip() for item in raw.split(",") if item.strip()] if raw.strip() else list(DEFAULT_ALERT_EMAILS)
    return items


class AlertBuffer:
    def __init__(self) -> None:
        self.events: deque[dict] = deque(maxlen=500)
        self.last_seen: dict[tuple[str, str], float] = {}

    def add(self, kind: str, who: str, detail: str = "", dedupe_seconds: float = 0, now: float | None = None) -> bool:
        """Registra um sinal. Com dedupe_seconds, o mesmo tipo + mesma origem só conta uma vez nesse intervalo."""
        now = time.monotonic() if now is None else now
        key = (kind, who)
        if dedupe_seconds and now - self.last_seen.get(key, -1e12) < dedupe_seconds:
            return False
        self.last_seen[key] = now
        if len(self.last_seen) > 5000:
            self.last_seen = {k: v for k, v in self.last_seen.items() if now - v < 3600}
        self.events.append({"at": datetime.now(BRT), "kind": kind, "who": who, "detail": detail[:200]})
        return True

    def drain(self) -> list[dict]:
        items = list(self.events)
        self.events.clear()
        return items


buffer = AlertBuffer()


def build_email(events: list[dict]) -> EmailContent:
    shown = events[:MAX_EVENTS_PER_MAIL]
    more = len(events) - len(shown)
    rows = "".join(
        f"<tr><td style='padding:4px 10px;white-space:nowrap'>{e['at'].strftime('%d/%m %H:%M')}</td>"
        f"<td style='padding:4px 10px'>{escape(KINDS.get(e['kind'], e['kind']))}</td>"
        f"<td style='padding:4px 10px'>{escape(e['who'])}</td>"
        f"<td style='padding:4px 10px;color:#666'>{escape(e['detail'])}</td></tr>"
        for e in shown
    )
    lines = "\n".join(f"{e['at'].strftime('%d/%m %H:%M')} · {KINDS.get(e['kind'], e['kind'])} · {e['who']} · {e['detail']}" for e in shown)
    tail = f"\n(+{more} sinais não listados)" if more > 0 else ""
    intro = "Estes sinais foram registrados no ClipGringa nos últimos minutos. Botão direito e atalhos podem ser uso normal: são pistas, não prova de cópia."
    return EmailContent(
        subject=f"Alerta de segurança ClipGringa ({len(events)} {'sinal' if len(events) == 1 else 'sinais'})",
        html=(
            f"<p>{escape(intro)}</p>"
            f"<table style='border-collapse:collapse;font-size:13px'>{rows}</table>"
            + (f"<p>+{more} sinais não listados.</p>" if more > 0 else "")
            + "<p>Equipe ClipGringa</p>"
        ),
        text=f"{intro}\n\n{lines}{tail}\n\nEquipe ClipGringa",
    )


async def flush_once() -> int:
    events = buffer.drain()
    if not events:
        return 0
    service = SesEmailService(get_config())
    if not service.is_configured:
        logger.warning("alertas de segurança não enviados: e-mail de envio não configurado (%d sinais)", len(events))
        return 0
    content = build_email(events)
    sent = 0
    for address in recipients():
        try:
            await service.send_email(address, content)
            sent += 1
        except Exception:
            logger.warning("falha ao enviar alerta de segurança para um destinatário", exc_info=True)
    return sent


async def alert_forever() -> None:
    while True:
        await asyncio.sleep(FLUSH_SECONDS)
        try:
            await flush_once()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("falha no envio dos alertas de segurança", exc_info=True)


router = APIRouter(prefix="/security", tags=["security"])


class Report(BaseModel):
    kind: str = Field(max_length=40)
    page: str = Field(default="", max_length=120)
    detail: str = Field(default="", max_length=120)


# Tentativas de copiar o aplicativo que contam para o bloqueio. Botão direito só gera alerta, não conta.
STRIKE_KINDS = ("devtools_shortcut", "view_source", "paste_code", "copy_large", "automation", "ai_agent", "ai_probe")
# Robô confirmado: bloqueia na hora, sem esperar a segunda tentativa.
INSTANT_BLOCK_KINDS = ("automation", "ai_agent")
BLOCK_AT = 2
STRIKE_DEDUPE_SECONDS = 20
# Atitudes dentro do app que abrem o aviso com "Entendido". Depois do primeiro aviso a pessoa tem um minuto para
# ler: o que ela fizer nesse minuto ainda é a mesma ocorrência, não a segunda (um Ctrl+Shift+I seguido de Ctrl+U
# não bloqueia ninguém antes de o aviso aparecer). Robô e arquivo-isca não têm essa folga.
WARNING_KINDS = ("devtools_shortcut", "view_source", "paste_code", "copy_large")
WARNING_GRACE_SECONDS = 60


async def _strike_state(db: AsyncSession, user_id: str) -> dict:
    row = (await db.execute(
        text("SELECT strikes, blocked_at, acknowledged_at FROM security_strikes WHERE user_id = :u"), {"u": user_id}
    )).first()
    strikes = int(row[0]) if row else 0
    # acknowledged: a pessoa já apertou "Entendido" no aviso. Enquanto não apertar, o aviso volta a cada tela.
    return {"strikes": strikes, "blocked": bool(row and row[1]), "limit": BLOCK_AT, "acknowledged": bool(row and row[2])}


@router.post("/report")
async def report(body: Report, request: Request, db: AsyncSession = Depends(get_db)):
    """O site avisa quando alguém tenta copiar o aplicativo (botão direito, F12, colar código, robô). Administradores não contam.
    Na 1ª tentativa a pessoa vê um aviso que só fecha em "Entendido". Na 2ª (ou na hora, se for robô) a conta é
    bloqueada e a pessoa é mandada falar com o administrador."""
    if body.kind not in ("contextmenu",) + STRIKE_KINDS:
        raise HTTPException(status_code=400, detail="Tipo desconhecido")
    user_id = get_authenticated_user_id(request, get_config())
    row = (await db.execute(text("SELECT email, is_admin FROM users WHERE id = :u"), {"u": user_id})).first()
    if not row or row[1]:
        return {"ok": True, "strikes": 0, "blocked": False, "limit": BLOCK_AT, "acknowledged": False}
    who = row[0] or user_id
    page = body.page.split("?")[0]
    buffer.add(body.kind, who, f"{page} {body.detail}".strip(), dedupe_seconds=USER_THROTTLE_SECONDS)
    if body.kind not in STRIKE_KINDS:
        return {"ok": True, **await _strike_state(db, user_id)}
    current = (await db.execute(
        text("SELECT strikes, blocked_at, last_at, last_kind, warned_at, acknowledged_at FROM security_strikes WHERE user_id = :u"),
        {"u": user_id},
    )).first()
    strikes = int(current[0]) if current else 0
    blocked = bool(current and current[1])
    acknowledged = bool(current and current[5])
    if not blocked:
        now = datetime.now(timezone.utc)
        recent = bool(current and current[3] == body.kind and (now - current[2]).total_seconds() < STRIKE_DEDUPE_SECONDS)
        # A folga só existe quando o aviso veio de uma atitude dentro do app: quem começou pedindo arquivo-isca
        # não está lendo aviso nenhum.
        reading = bool(
            current and strikes >= 1 and body.kind in WARNING_KINDS and current[3] in WARNING_KINDS and current[4]
            and (now - current[4]).total_seconds() < WARNING_GRACE_SECONDS
        )
        if body.kind in INSTANT_BLOCK_KINDS:
            strikes = max(strikes, BLOCK_AT)
        elif not recent and not reading:
            strikes += 1
        blocked = strikes >= BLOCK_AT
        await db.execute(
            text(
                """
                INSERT INTO security_strikes (user_id, strikes, last_kind, last_at, blocked_at, warned_at)
                VALUES (:u, :s, :k, now(), CASE WHEN :b THEN now() END, CASE WHEN :w THEN now() END)
                ON CONFLICT (user_id) DO UPDATE SET strikes = :s, last_kind = :k, last_at = now(),
                    blocked_at = COALESCE(security_strikes.blocked_at, CASE WHEN :b THEN now() END),
                    warned_at = COALESCE(security_strikes.warned_at, CASE WHEN :w THEN now() END)
                """
            ),
            {"u": user_id, "s": strikes, "k": body.kind, "b": blocked, "w": strikes >= 1},
        )
        if blocked:
            # O bloqueio vale no servidor, não só na tela: as sessões abertas caem e a conta não entra de novo
            # até o administrador liberar (a tela de entrada mostra o contato).
            await close_sessions(db, user_id)
        await db.commit()
        if blocked:
            buffer.add("blocked", who, f"{page} {body.kind}", dedupe_seconds=3600)
            from . import owner_alerts

            reason = KINDS.get(body.kind, body.kind).replace(" (conta bloqueada)", "")
            await owner_alerts.notify(db, "\n".join([
                "🚫 ClipGringa: conta bloqueada", f"Conta: {who}", f"Motivo: {reason}" + (f" ({page})" if page else ""),
                "As sessões foram encerradas. Para liberar: Admin, Atividade, Contas avisadas e bloqueadas.",
                f"Quando: {datetime.now(BRT):%d/%m %H:%M}"]), f"cg-conta:{user_id}:{owner_alerts.today()}")
    return {"ok": True, "strikes": strikes, "blocked": blocked, "limit": BLOCK_AT, "acknowledged": acknowledged}


@router.post("/ack")
async def acknowledge(request: Request, db: AsyncSession = Depends(get_db)):
    """A pessoa apertou "Entendido" no aviso de atitude suspeita. O aviso para de voltar; a próxima ocorrência bloqueia."""
    user_id = get_authenticated_user_id(request, get_config())
    await db.execute(
        text("UPDATE security_strikes SET acknowledged_at = COALESCE(acknowledged_at, now()) WHERE user_id = :u AND strikes >= 1"),
        {"u": user_id},
    )
    await db.commit()
    return {"ok": True, **await _strike_state(db, user_id)}


async def close_sessions(db: AsyncSession, user_id: str) -> None:
    """Encerra as sessões da conta. A tabela é do site (Better Auth); num banco só do servidor ela pode não existir."""
    try:
        async with db.begin_nested():
            await db.execute(text('DELETE FROM session WHERE "userId" = :u'), {"u": user_id})
    except Exception:
        logger.warning("não foi possível encerrar as sessões da conta bloqueada", exc_info=True)


class Visit(BaseModel):
    kind: str = Field(max_length=40)
    ip: str = Field(default="", max_length=60)
    page: str = Field(default="", max_length=120)
    detail: str = Field(default="", max_length=120)


# Pedidos sem conta que bloqueiam o endereço (18/12: além da isca, arquivo de invasor e caça ao código do site).
# Nos três casos as contas que entraram pelo endereço são bloqueadas junto (até IP_BLOCK_MAX_ACCOUNTS) e perdem o acesso.
IP_BLOCK_VISITS = {"ai_probe_visit": "ip_blocked", "probe_visit": "ip_blocked_probe", "source_probe_visit": "ip_blocked_source"}
VISIT_REASONS = {
    "ai_probe_visit": "pediu o arquivo-isca que só robô de IA procura",
    "probe_visit": "pediu um arquivo que só invasor procura",
    "source_probe_visit": "pediu vários arquivos de código do site em menos de 1 minuto",
}


def ip_block_message(ip: str, visit_kind: str, page: str, agent: str, members: list[dict], accounts_blocked: int) -> str:
    """Texto do aviso no Telegram: o que foi bloqueado, por quê e de quem é a conta, quando há uma."""
    lines = ["🚫 ClipGringa: endereço bloqueado", f"Endereço: {ip}", f"Motivo: {VISIT_REASONS.get(visit_kind, visit_kind)} ({page})" if page else f"Motivo: {VISIT_REASONS.get(visit_kind, visit_kind)}"]
    if agent:
        lines.append(f"Navegador: {agent}")
    if members:
        shown = [f"{account['email'] or account['user_id']} ({'conta bloqueada' if account['blocked'] or accounts_blocked else 'conta não bloqueada'})" for account in members[:6]]
        lines.append("Contas que entraram por este endereço: " + ", ".join(shown) + (" e outras" if len(members) > 6 else ""))
        if not accounts_blocked and not all(account["blocked"] for account in members):
            lines.append("Muita gente usa este endereço, então as contas não foram bloqueadas sozinhas. Para bloquear: Admin, Atividade.")
    else:
        lines.append("Nenhuma conta entrou por este endereço: é um visitante sem login, não dá para saber o e-mail.")
    lines.append(f"Quando: {datetime.now(BRT):%d/%m %H:%M}")
    return "\n".join(lines)


@router.post("/visit")
async def visit(body: Visit, request: Request, db: AsyncSession = Depends(get_db)):
    """O site avisa quando recusa um robô ou assistente de IA que chegou sem conta (um alerta por origem a cada 10 min).
    Quem pediu o arquivo-isca tem o endereço bloqueado: sem conta, é a única coisa que dá para bloquear."""
    if body.kind != "ai_visit" and body.kind not in IP_BLOCK_VISITS:
        raise HTTPException(status_code=400, detail="Tipo desconhecido")
    get_authenticated_user_id(request, get_config())
    page = body.page.split("?")[0]
    detail = f"{page} {body.detail}".strip()
    blocked, kind, accounts_blocked = False, body.kind, 0
    if body.kind in IP_BLOCK_VISITS:
        from . import ip_blocks

        if ip_blocks.normalize(body.ip) is not None:
            accounts = await ip_blocks.linked_accounts(db, body.ip)
            members = [account for account in accounts if not account["admin"]]
            if len(members) < len(accounts):
                # Endereço de administrador: bloquear tiraria o dono do próprio sistema. Só avisa.
                kind = "ip_admin"
            else:
                await ip_blocks.block(db, body.ip, body.kind, detail)
                blocked, kind = True, IP_BLOCK_VISITS[body.kind]
                if members and len(members) <= ip_blocks.MAX_AUTO_ACCOUNTS:
                    for account in members:
                        if not account["blocked"]:
                            await block_account(db, account["user_id"], "ai_probe_ip")
                            buffer.add("blocked_by_ip", account["email"] or account["user_id"], body.ip, dedupe_seconds=3600)
                            accounts_blocked += 1
                    await db.commit()
            if members:
                names = ", ".join((account["email"] or account["user_id"]) for account in members[:4])
                state = "bloqueadas" if accounts_blocked or all(account["blocked"] for account in members) else "não bloqueadas, confira no Admin"
                detail = f"contas neste endereço ({state}): {names}{' e outras' if len(members) > 4 else ''} · {detail}"
            if blocked:
                from . import owner_alerts

                address = ip_blocks.normalize(body.ip) or body.ip
                await owner_alerts.notify(db, ip_block_message(address, body.kind, page, body.detail, members, accounts_blocked),
                                          f"cg-ip:{address}:{owner_alerts.today()}")
    buffer.add(kind, body.ip or "desconhecido", detail, dedupe_seconds=USER_THROTTLE_SECONDS)
    return {"ok": True, "blocked": blocked, "accounts_blocked": accounts_blocked}


async def block_account(db: AsyncSession, user_id: str, kind: str) -> None:
    """Bloqueia a conta agora (sem esperar a segunda tentativa) e encerra as sessões. Quem chama confirma a transação."""
    await db.execute(
        text(
            """
            INSERT INTO security_strikes (user_id, strikes, last_kind, last_at, blocked_at)
            VALUES (:u, :s, :k, now(), now())
            ON CONFLICT (user_id) DO UPDATE SET strikes = GREATEST(security_strikes.strikes, :s), last_kind = :k, last_at = now(),
                blocked_at = COALESCE(security_strikes.blocked_at, now())
            """
        ),
        {"u": user_id, "s": BLOCK_AT, "k": kind[:40]},
    )
    await close_sessions(db, user_id)


@router.get("/blocked-ips")
async def blocked_ips(request: Request, db: AsyncSession = Depends(get_db)):
    """Lista que o site consulta (pedido assinado) para recusar os endereços bloqueados antes de qualquer tela."""
    get_authenticated_user_id(request, get_config())
    from . import ip_blocks

    return {"ips": [item["ip"] for item in await ip_blocks.active(db)]}


class IpBlock(BaseModel):
    ip: str = Field(max_length=60)
    note: str = Field(default="", max_length=120)


@router.get("/ip-blocks")
async def list_ip_blocks(request: Request, db: AsyncSession = Depends(get_db)):
    """Administrador vê os endereços bloqueados, o motivo e até quando."""
    from . import ip_blocks
    from .admin_auth import require_admin_user

    await require_admin_user(request, db, get_config())
    iso = lambda value: value.astimezone(timezone.utc).isoformat() if value else None  # noqa: E731
    items = []
    for item in await ip_blocks.active(db):
        accounts = [{**account, "last_at": iso(account["last_at"])} for account in await ip_blocks.linked_accounts(db, item["ip"])]
        items.append({**item, "blocked_at": iso(item["blocked_at"]), "last_at": iso(item["last_at"]), "expires_at": iso(item["expires_at"]), "accounts": accounts})
    return {"days": ip_blocks.BLOCK_DAYS, "max_accounts": ip_blocks.MAX_AUTO_ACCOUNTS, "items": items}


@router.post("/ip-blocks")
async def add_ip_block(body: IpBlock, request: Request, db: AsyncSession = Depends(get_db)):
    """Administrador bloqueia um endereço na mão (por exemplo, o que veio num alerta por e-mail)."""
    from . import ip_blocks
    from .admin_auth import require_admin_user

    await require_admin_user(request, db, get_config())
    address = ip_blocks.normalize(body.ip)
    if not address:
        raise HTTPException(status_code=400, detail="Esse não é um endereço de internet público. Confira os números, por exemplo 203.0.113.9.")
    if address == ip_blocks.normalize(guard_ip(request)):
        raise HTTPException(status_code=400, detail="Esse é o endereço que você está usando agora. Bloquear tiraria o seu próprio acesso.")
    await ip_blocks.block(db, address, "ip_blocked_manual", body.note.strip())
    return {"ok": True, "ip": address}


@router.delete("/ip-blocks/{ip}")
async def remove_ip_block(ip: str, request: Request, db: AsyncSession = Depends(get_db)):
    """Administrador libera um endereço bloqueado."""
    from . import ip_blocks
    from .admin_auth import require_admin_user

    await require_admin_user(request, db, get_config())
    if not await ip_blocks.unblock(db, ip):
        raise HTTPException(status_code=404, detail="Endereço não está bloqueado")
    return {"ok": True}


def guard_ip(request: Request) -> str:
    """O endereço de quem pediu, como o site repassa (o Admin chega pela rede interna, com o IP da pessoa no cabeçalho)."""
    return (request.headers.get("x-cg-ip") or "").strip()


@router.get("/status")
async def status(request: Request, db: AsyncSession = Depends(get_db)):
    """Se a conta está avisada ou bloqueada por atividade incomum (o site mostra o aviso amarelo)."""
    user_id = get_authenticated_user_id(request, get_config())
    return await _strike_state(db, user_id)


@router.get("/account-blocks")
async def list_account_blocks(request: Request, db: AsyncSession = Depends(get_db)):
    """Administrador vê as contas avisadas ou bloqueadas por atitude suspeita, para liberar quando a pessoa chamar."""
    from .admin_auth import require_admin_user

    await require_admin_user(request, db, get_config())
    rows = (await db.execute(text(
        """
        SELECT s.user_id, u.email, u.name, s.strikes, s.last_kind, s.last_at, s.blocked_at, s.acknowledged_at
        FROM security_strikes s JOIN users u ON u.id = s.user_id
        WHERE s.strikes >= 1 OR s.blocked_at IS NOT NULL
        ORDER BY (s.blocked_at IS NULL), s.last_at DESC
        LIMIT 200
        """
    ))).all()
    iso = lambda value: value.astimezone(timezone.utc).isoformat() if value else None  # noqa: E731
    return {"limit": BLOCK_AT, "items": [
        {"user_id": row[0], "email": row[1], "name": row[2], "strikes": int(row[3]), "kind": row[4], "last_at": iso(row[5]),
         "blocked": bool(row[6]), "blocked_at": iso(row[6]), "acknowledged": bool(row[7])}
        for row in rows
    ]}


@router.post("/block/{user_id}")
async def block_by_admin(user_id: str, request: Request, db: AsyncSession = Depends(get_db)):
    """Administrador bloqueia uma conta na mão (por exemplo, a que entrou por um endereço bloqueado). Nunca outro administrador."""
    from .admin_auth import require_admin_user

    await require_admin_user(request, db, get_config())
    row = (await db.execute(text("SELECT email, is_admin FROM users WHERE id = :u"), {"u": user_id})).first()
    if not row:
        raise HTTPException(status_code=404, detail="Conta não encontrada")
    if row[1]:
        raise HTTPException(status_code=400, detail="Conta de administrador não pode ser bloqueada.")
    await block_account(db, user_id, "blocked_manual")
    await db.commit()
    buffer.add("blocked_manual", row[0] or user_id, "", dedupe_seconds=60)
    return {"ok": True}


@router.delete("/block/{user_id}")
async def unblock(user_id: str, request: Request, db: AsyncSession = Depends(get_db)):
    """Administrador libera uma conta bloqueada por atividade incomum."""
    from .admin_auth import require_admin_user

    await require_admin_user(request, db, get_config())
    await db.execute(text("DELETE FROM security_strikes WHERE user_id = :u"), {"u": user_id})
    await db.commit()
    return {"ok": True}
