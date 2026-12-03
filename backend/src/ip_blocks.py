"""Bloqueio por endereço de internet (IP) de quem chega sem conta e cai na isca dos robôs.

Com conta, o robô bloqueia a conta (`security_alerts`). Sem conta, não há o que bloquear além do endereço: ele passa a
ser recusado no site e na API, com o aviso para falar com o administrador. O bloqueio vence sozinho em IP_BLOCK_DAYS
(endereço de casa e de celular troca de dono), e o administrador pode liberar antes no Admin.
"""
from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

# 0 = sem prazo (só o administrador libera).
BLOCK_DAYS = int(os.getenv("IP_BLOCK_DAYS", "30"))
REFRESH_SECONDS = 30
MESSAGE = "Acesso bloqueado pela proteção contra robôs do ClipGringa. Fale com o administrador para liberar."


def normalize(ip: str) -> str | None:
    """O endereço em forma única, ou None quando não é um endereço público (rede interna, local, texto solto)."""
    try:
        address = ipaddress.ip_address((ip or "").strip())
    except ValueError:
        return None
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    if address.is_private or address.is_loopback or address.is_link_local or address.is_unspecified or address.is_multicast or address.is_reserved:
        return None
    return str(address)


def _guard():
    from .security_guard import guard

    return guard


async def block(db: AsyncSession, ip: str, reason: str, detail: str = "", now: datetime | None = None) -> bool:
    """Bloqueia o endereço (ou renova o prazo de um já bloqueado). Devolve True quando o bloqueio é novo."""
    address = normalize(ip)
    if not address:
        return False
    now = now or datetime.now(timezone.utc)
    expires = now + timedelta(days=BLOCK_DAYS) if BLOCK_DAYS > 0 else None
    row = (await db.execute(text("""
        INSERT INTO blocked_ips (ip, reason, detail, hits, blocked_at, last_at, expires_at)
        VALUES (:ip, :reason, :detail, 1, :now, :now, :expires)
        ON CONFLICT (ip) DO UPDATE SET hits = blocked_ips.hits + 1, last_at = :now, expires_at = :expires,
            reason = EXCLUDED.reason, detail = EXCLUDED.detail
        RETURNING hits"""), {"ip": address, "reason": reason[:40], "detail": detail[:200], "now": now, "expires": expires})).first()
    await db.commit()
    _guard().blocked_ips.add(address)
    return bool(row and row[0] == 1)


async def unblock(db: AsyncSession, ip: str) -> bool:
    address = normalize(ip) or (ip or "").strip()
    result = await db.execute(text("DELETE FROM blocked_ips WHERE ip = :ip"), {"ip": address})
    await db.commit()
    _guard().blocked_ips.discard(address)
    return result.rowcount > 0


async def active(db: AsyncSession, now: datetime | None = None) -> list[dict[str, Any]]:
    """Os bloqueios que valem agora; os vencidos são apagados."""
    now = now or datetime.now(timezone.utc)
    await db.execute(text("DELETE FROM blocked_ips WHERE expires_at IS NOT NULL AND expires_at <= :now"), {"now": now})
    rows = (await db.execute(text(
        "SELECT ip, reason, detail, hits, blocked_at, last_at, expires_at FROM blocked_ips ORDER BY last_at DESC LIMIT 2000"))).all()
    await db.commit()
    return [{"ip": r[0], "reason": r[1], "detail": r[2], "hits": int(r[3]), "blocked_at": r[4], "last_at": r[5], "expires_at": r[6]} for r in rows]


async def refresh(db: AsyncSession) -> int:
    """Põe na memória da API os endereços bloqueados (a conferência por pedido não vai ao banco)."""
    addresses = {item["ip"] for item in await active(db)}
    _guard().blocked_ips = addresses
    return len(addresses)


async def refresh_forever(session_factory) -> None:
    while True:
        try:
            async with session_factory() as db:
                await refresh(db)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("falha ao carregar os endereços bloqueados", exc_info=True)
        await asyncio.sleep(REFRESH_SECONDS)
