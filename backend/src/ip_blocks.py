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
# Um endereço dividido por muita gente (operadora de celular, empresa) não serve para apontar uma conta:
# acima deste número de contas, nenhuma é bloqueada sozinha; o administrador decide no Admin.
MAX_AUTO_ACCOUNTS = int(os.getenv("IP_BLOCK_MAX_ACCOUNTS", "3"))
MESSAGE = "Acesso bloqueado pela proteção contra robôs do ClipGringa. Fale com o administrador no WhatsApp (11) 91314-2143 para liberar."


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
    # Bloqueio sem prazo (posto pelo dono) continua sem prazo quando o endereço tenta de novo.
    row = (await db.execute(text("""
        INSERT INTO blocked_ips (ip, reason, detail, hits, blocked_at, last_at, expires_at)
        VALUES (:ip, :reason, :detail, 1, :now, :now, :expires)
        ON CONFLICT (ip) DO UPDATE SET hits = blocked_ips.hits + 1, last_at = :now,
            expires_at = CASE WHEN blocked_ips.expires_at IS NULL THEN NULL ELSE CAST(:expires AS TIMESTAMPTZ) END,
            reason = EXCLUDED.reason, detail = EXCLUDED.detail
        RETURNING hits"""), {"ip": address, "reason": reason[:40], "detail": detail[:200], "now": now, "expires": expires})).first()
    await db.commit()
    _guard().blocked_ips.add(address)
    new = bool(row and row[0] == 1)
    # Fica no registro do servidor para dar para acompanhar de fora (o e-mail de alerta traz os detalhes).
    logger.warning("endereço %s %s (%s)", address, "bloqueado" if new else "bloqueado tentou de novo", reason)
    return new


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


async def linked_accounts(db: AsyncSession, ip: str) -> list[dict[str, Any]]:
    """As contas que entraram por esse endereço: o histórico gravado pelo site e as sessões ainda abertas."""
    address = normalize(ip)
    if not address:
        return []
    seen: dict[str, datetime | None] = {}
    for row in (await db.execute(text("SELECT user_id, last_at FROM account_ips WHERE ip = :ip"), {"ip": address})).all():
        seen[row[0]] = row[1]
    try:
        # A tabela de sessões é do site (Better Auth); num banco só do servidor ela pode não existir.
        async with db.begin_nested():
            rows = (await db.execute(text(
                """SELECT "userId", MAX("updatedAt") FROM session WHERE lower(trim(split_part("ipAddress", ',', 1))) IN (:ip, :mapped) GROUP BY 1"""),
                {"ip": address, "mapped": f"::ffff:{address}"})).all()
        for row in rows:
            if row[0] not in seen or (row[1] and (seen[row[0]] is None or row[1] > seen[row[0]])):
                seen[row[0]] = row[1]
    except Exception:
        logger.debug("sem tabela de sessões para ligar o endereço às contas", exc_info=True)
    if not seen:
        return []
    rows = (await db.execute(text(
        """SELECT u.id, u.email, u.name, u.is_admin, (s.blocked_at IS NOT NULL)
           FROM users u LEFT JOIN security_strikes s ON s.user_id = u.id WHERE u.id = ANY(:ids)"""), {"ids": list(seen)})).all()
    accounts = [{"user_id": r[0], "email": r[1], "name": r[2], "admin": bool(r[3]), "blocked": bool(r[4]), "last_at": seen.get(r[0])} for r in rows]
    return sorted(accounts, key=lambda item: (item["last_at"] is None, -(item["last_at"].timestamp() if item["last_at"] else 0)))


async def refresh(db: AsyncSession) -> int:
    """Põe na memória da API os endereços bloqueados (a conferência por pedido não vai ao banco)."""
    addresses = {item["ip"] for item in await active(db)}
    _guard().blocked_ips = addresses
    return len(addresses)


async def refresh_forever(session_factory) -> None:
    first = True
    while True:
        try:
            async with session_factory() as db:
                await refresh(db)
                if first:
                    # Só a contagem vai para o registro; os e-mails ficam no Admin.
                    for item in await active(db):
                        logger.info("endereço bloqueado %s: %d conta(s) ligada(s), %s", item["ip"], len(await linked_accounts(db, item["ip"])),
                                    f"vence em {item['expires_at']:%d/%m/%Y}" if item["expires_at"] else "sem prazo")
                    first = False
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("falha ao carregar os endereços bloqueados", exc_info=True)
        await asyncio.sleep(REFRESH_SECONDS)
