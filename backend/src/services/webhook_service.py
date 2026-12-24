"""Webhook de saída: avisa o sistema do membro quando os cortes ficam prontos.

O endereço fica em ``users.webhook_url`` (ajustado em Ajustes, com botão de teste).
O aviso é um POST JSON com o id da tarefa e a lista de cortes; qualquer falha
só vai para o log, nunca muda o resultado da tarefa.
"""

from __future__ import annotations

import logging
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 10
MAX_URL_LENGTH = 500


def normalize_url(value: Any) -> Optional[str]:
    """URL http(s) absoluta, ou None quando vazio. Valor torto levanta ValueError."""
    url = value.strip() if isinstance(value, str) else ""
    if not url:
        return None
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Informe um endereço http(s) completo, por exemplo https://hooks.zapier.com/...")
    if len(url) > MAX_URL_LENGTH:
        raise ValueError(f"O endereço passa de {MAX_URL_LENGTH} caracteres")
    return url


def build_payload(task_id: str, clips: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "event": "task.completed",
        "task_id": task_id,
        "status": "completed",
        "clip_count": len(clips),
        "clips": clips,
    }


class WebhookService:
    def __init__(self, db: AsyncSession, client: Optional[httpx.AsyncClient] = None):
        self.db = db
        # Cliente injetado nos testes; em produção abre-se um por envio.
        self.client = client

    async def get_url(self, user_id: str) -> Optional[str]:
        row = (
            await self.db.execute(
                text("SELECT webhook_url FROM users WHERE id = :id"), {"id": user_id}
            )
        ).first()
        return (row[0] or None) if row else None

    async def set_url(self, user_id: str, url: Optional[str]) -> Optional[str]:
        await self.db.execute(
            text("UPDATE users SET webhook_url = :url WHERE id = :id"),
            {"url": url, "id": user_id},
        )
        await self.db.commit()
        return url

    async def task_clips(self, task_id: str) -> list[dict[str, Any]]:
        rows = (
            await self.db.execute(
                text(
                    """
                    SELECT id, filename, start_time, end_time, duration, text, virality_score
                    FROM generated_clips
                    WHERE task_id = :task_id
                    ORDER BY clip_order
                    """
                ),
                {"task_id": task_id},
            )
        ).all()
        return [
            {
                "id": row[0],
                "filename": row[1],
                "start_time": row[2],
                "end_time": row[3],
                "duration": row[4],
                "text": row[5],
                "virality_score": row[6],
                "video_url": f"/tasks/{task_id}/clips/{row[0]}/file",
            }
            for row in rows
        ]

    async def send(self, url: str, payload: dict[str, Any]) -> bool:
        """Manda o POST. Devolve False (e só registra no log) quando o outro lado falha."""
        client = self.client
        try:
            if client is None:
                client = httpx.AsyncClient(timeout=TIMEOUT_SECONDS)
            try:
                response = await client.post(
                    url, json=payload, headers={"X-ClipGringa-Event": str(payload.get("event", ""))}
                )
            finally:
                if self.client is None:
                    await client.aclose()
            if response.status_code >= 400:
                logger.warning("webhook respondeu %s em %s", response.status_code, url)
                return False
            return True
        except Exception:
            logger.warning("falha ao chamar o webhook %s", url, exc_info=True)
            return False

    async def send_task_completed(self, task_id: str) -> bool:
        """Avisa o dono da tarefa (se tiver webhook salvo) que os cortes estão prontos."""
        try:
            row = (
                await self.db.execute(
                    text(
                        """
                        SELECT u.webhook_url
                        FROM tasks t JOIN users u ON u.id = t.user_id
                        WHERE t.id = :task_id
                        """
                    ),
                    {"task_id": task_id},
                )
            ).first()
            url = (row[0] or None) if row else None
            if not url:
                return False
            return await self.send(url, build_payload(task_id, await self.task_clips(task_id)))
        except Exception:
            logger.warning("falha ao preparar o webhook da tarefa %s", task_id, exc_info=True)
            return False

    async def send_test(self, user_id: str) -> bool:
        url = await self.get_url(user_id)
        if not url:
            raise ValueError("Salve um endereço de webhook antes de mandar o teste")
        payload = {"event": "webhook.test", "task_id": None, "status": "test", "clip_count": 0, "clips": []}
        return await self.send(url, payload)
