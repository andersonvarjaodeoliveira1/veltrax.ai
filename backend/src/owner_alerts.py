"""Aviso de bloqueio no Telegram do dono (pedido em 18/12).

Quando o ClipGringa bloqueia um endereço ou uma conta, o dono é avisado na hora no Telegram, com o e-mail da conta
quando há uma. Quem manda a mensagem é a base da Gringatools (função `clipgringa-alerta`, que usa o mesmo aviso de
acesso que os administradores já recebem): o token do Telegram nunca vem para este servidor. O pedido vai assinado
com a mesma chave Ed25519 da conferência de assinatura, então não existe segredo compartilhado.
`OWNER_ALERT_URL=off` desliga (instalação própria e testes).
"""

import asyncio
import base64
import json
import logging
import os
import time
from datetime import datetime, timedelta, timezone

import httpx
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

DEFAULT_URL = "https://uoqpmtvmcwbbogbzrkzq.supabase.co/functions/v1/clipgringa-alerta"
SIGNATURE_HEADER = "x-cg-signature"
MAX_TEXT = 1500
BRT = timezone(timedelta(hours=-3))

_tasks: set[asyncio.Task] = set()


def alert_url() -> str | None:
    value = (os.getenv("OWNER_ALERT_URL") or DEFAULT_URL).strip()
    return None if value.lower() in ("off", "0", "false", "none") else value


def today() -> str:
    """Dia no horário de Brasília: a mesma origem só gera um aviso por dia (a base guarda a chave)."""
    return datetime.now(BRT).strftime("%Y%m%d")


async def send(key: Ed25519PrivateKey, text: str, dedupe: str, *, transport: httpx.AsyncBaseTransport | None = None) -> bool:
    url = alert_url()
    if not url:
        return False
    body = json.dumps({"texto": text[:MAX_TEXT], "chave": dedupe[:120], "ts": int(time.time())}, separators=(",", ":"), ensure_ascii=False).encode()
    signature = base64.b64encode(key.sign(body)).decode()
    try:
        async with httpx.AsyncClient(timeout=15, transport=transport) as client:
            response = await client.post(url, content=body, headers={"Content-Type": "application/json", SIGNATURE_HEADER: signature})
    except httpx.HTTPError as exc:
        logger.warning("aviso no Telegram não saiu: %s", type(exc).__name__)
        return False
    if response.status_code != 200:
        logger.warning("aviso no Telegram não saiu: a base respondeu %s", response.status_code)
        return False
    logger.info("aviso de bloqueio entregue à base para o Telegram (%s)", dedupe.split(":")[0])
    return True


async def notify(db: AsyncSession, text: str, dedupe: str) -> None:
    """Manda o aviso em segundo plano: o pedido que bloqueou não espera o Telegram, e falha de aviso não desfaz bloqueio."""
    if not alert_url():
        return
    try:
        from . import member_access

        key = await member_access.signing_key(db)
    except Exception as error:
        logger.warning("aviso no Telegram não saiu: chave de assinatura indisponível (%s)", type(error).__name__)
        return
    task = asyncio.create_task(send(key, text, dedupe))
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def drain() -> None:
    """Espera os avisos pendentes (testes e desligamento)."""
    if _tasks:
        await asyncio.gather(*list(_tasks), return_exceptions=True)
