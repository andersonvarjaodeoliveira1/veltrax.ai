"""Relatório mensal do membro: quantos cortes, minutos de corte e postagens no mês fechado.

O fechamento roda no primeiro dia de cada mês (worker, madrugada) e manda um e-mail
para quem teve algum movimento no mês anterior. Uma linha em ``monthly_reports``
marca o que já saiu, então rodar duas vezes não manda e-mail repetido.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from html import escape
from typing import Any, Optional

from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Config, get_config
from .email_service import EmailContent, SesEmailService, first_name_for

MONTHS_PT = (
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
)


def month_label(month: str) -> str:
    """'2026-12' -> 'dezembro de 2026'."""
    try:
        year_text, month_text = month.split("-")
        return f"{MONTHS_PT[int(month_text) - 1]} de {year_text}"
    except Exception:
        return month


class MonthlyReportService:
    def __init__(
        self,
        db: AsyncSession,
        config: Optional[Config] = None,
        email_service: Optional[SesEmailService] = None,
    ):
        self.db = db
        self.config = config or get_config()
        self.email_service = email_service or SesEmailService(self.config)
        self.app_url = getattr(self.config, "app_base_url", "") or ""

    @staticmethod
    def previous_month_window(now: Optional[datetime] = None) -> tuple[datetime, datetime, str]:
        """Início (inclusive) e fim (exclusivo) do mês anterior, em UTC."""
        now = now or datetime.now(timezone.utc)
        if now.tzinfo is None:
            now = now.replace(tzinfo=timezone.utc)
        end = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        start = (end - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        start = start.replace(day=1)
        return start, end, start.strftime("%Y-%m")

    async def _clips_by_user(
        self, start: datetime, end: datetime, user_id: Optional[str] = None
    ) -> dict[str, tuple[int, float]]:
        params: dict[str, Any] = {"start": start, "end": end}
        where = ""
        if user_id:
            where = "AND t.user_id = :user_id"
            params["user_id"] = user_id
        result = await self.db.execute(
            text(
                f"""
                SELECT t.user_id AS user_id,
                       COUNT(*) AS clips,
                       COALESCE(SUM(c.duration), 0) AS seconds
                FROM generated_clips c
                JOIN tasks t ON t.id = c.task_id
                WHERE c.created_at >= :start AND c.created_at < :end {where}
                GROUP BY t.user_id
                """
            ),
            params,
        )
        out: dict[str, tuple[int, float]] = {}
        for row in result.mappings().all():
            out[row["user_id"]] = (int(row["clips"] or 0), float(row["seconds"] or 0))
        return out

    async def _posts_by_user(
        self, start: datetime, end: datetime, user_id: Optional[str] = None
    ) -> dict[str, int]:
        params: dict[str, Any] = {"start": start, "end": end}
        where = ""
        if user_id:
            where = "AND user_id = :user_id"
            params["user_id"] = user_id
        try:
            result = await self.db.execute(
                text(
                    f"""
                    SELECT user_id, COUNT(*) AS posts
                    FROM fb_posts
                    WHERE status IN ('publicado', 'agendado')
                      AND updated_at >= :start AND updated_at < :end {where}
                    GROUP BY user_id
                    """
                ),
                params,
            )
            return {row["user_id"]: int(row["posts"] or 0) for row in result.mappings().all()}
        except Exception:
            # Instalação sem a tabela do Facebook: conta zero postagens e segue.
            return {}

    async def collect(
        self,
        start: datetime,
        end: datetime,
        user_id: Optional[str] = None,
    ) -> list[dict[str, Any]]:
        """Números de cada conta no intervalo. Só entra quem teve corte ou postagem."""
        clips = await self._clips_by_user(start, end, user_id)
        posts = await self._posts_by_user(start, end, user_id)
        ids = sorted(set(clips) | set(posts))
        if not ids:
            return []

        params: dict[str, Any] = {"ids": ids[:1000]}
        result = await self.db.execute(
            text("SELECT id, email, name, first_name FROM users WHERE id IN :ids").bindparams(
                bindparam("ids", expanding=True)
            ),
            params,
        )
        people = {
            row["id"]: row
            for row in result.mappings().all()
            if row.get("email")
        }

        rows: list[dict[str, Any]] = []
        for uid in ids:
            person = people.get(uid)
            if not person:
                continue
            clips_count, seconds = clips.get(uid, (0, 0.0))
            rows.append(
                {
                    "user_id": uid,
                    "email": person["email"],
                    "name": person.get("name"),
                    "first_name": person.get("first_name"),
                    "clips": clips_count,
                    "seconds": seconds,
                    "minutes": round(seconds / 60.0, 1),
                    "posts": posts.get(uid, 0),
                }
            )
        return rows

    async def collect_for_user(self, user_id: str, month: Optional[str] = None) -> dict[str, Any]:
        """Números de uma pessoa para o mês fechado (ou para o mês pedido, YYYY-MM)."""
        now = datetime.now(timezone.utc)
        if month:
            year_text, month_text = month.split("-")
            start = datetime(int(year_text), int(month_text), 1, tzinfo=timezone.utc)
            end = (start + timedelta(days=32)).replace(day=1)
            label_month = start.strftime("%Y-%m")
        else:
            start, end, label_month = self.previous_month_window(now)
        rows = await self.collect(start, end, user_id=user_id)
        row = rows[0] if rows else None
        return {
            "month": label_month,
            "label": month_label(label_month),
            "clips": row["clips"] if row else 0,
            "seconds": row["seconds"] if row else 0.0,
            "minutes": row["minutes"] if row else 0.0,
            "posts": row["posts"] if row else 0,
        }

    def build_email(self, row: dict[str, Any], month: str) -> EmailContent:
        name = first_name_for(first_name=row.get("first_name"), full_name=row.get("name"))
        label = month_label(month)
        clips = int(row.get("clips") or 0)
        minutes = float(row.get("minutes") or 0.0)
        posts = int(row.get("posts") or 0)
        clips_word = "corte" if clips == 1 else "cortes"
        posts_word = "postagem" if posts == 1 else "postagens"
        subject = f"Seu mês na ClipGringa: {clips} {clips_word}"
        minutes_text = f"{minutes:.1f}".replace(".", ",")
        html = (
            f"<p>Oi, {escape(name)}!</p>"
            f"<p>Fechamos <strong>{escape(label)}</strong>. Este foi o seu mês na ClipGringa:</p>"
            "<ul>"
            f"<li><strong>{clips}</strong> {clips_word}</li>"
            f"<li><strong>{minutes_text}</strong> minutos de corte</li>"
            f"<li><strong>{posts}</strong> {posts_word} no Facebook</li>"
            "</ul>"
            f'<p><a href="{escape(self.app_url)}/list">Ver meus cortes</a></p>'
            "<p>Equipe ClipGringa</p>"
        )
        text_body = (
            f"Oi, {name}!\n\n"
            f"Fechamos {label}. Este foi o seu mês na ClipGringa:\n"
            f"- {clips} {clips_word}\n"
            f"- {minutes_text} minutos de corte\n"
            f"- {posts} {posts_word} no Facebook\n\n"
            f"Ver meus cortes: {self.app_url}/list\n\n"
            "Equipe ClipGringa"
        )
        return EmailContent(subject=subject, html=html, text=text_body)

    async def _already_sent(self, user_id: str, month: str) -> bool:
        result = await self.db.execute(
            text("SELECT 1 FROM monthly_reports WHERE user_id = :user_id AND month = :month"),
            {"user_id": user_id, "month": month},
        )
        return result.first() is not None

    async def _mark_sent(self, row: dict[str, Any], month: str) -> bool:
        result = await self.db.execute(
            text(
                """
                INSERT INTO monthly_reports (user_id, month, clips, seconds, posts)
                VALUES (:user_id, :month, :clips, :seconds, :posts)
                ON CONFLICT (user_id, month) DO NOTHING
                RETURNING user_id
                """
            ),
            {
                "user_id": row["user_id"],
                "month": month,
                "clips": int(row.get("clips") or 0),
                "seconds": float(row.get("seconds") or 0.0),
                "posts": int(row.get("posts") or 0),
            },
        )
        return result.first() is not None

    async def _unmark(self, user_id: str, month: str) -> None:
        await self.db.execute(
            text("DELETE FROM monthly_reports WHERE user_id = :user_id AND month = :month"),
            {"user_id": user_id, "month": month},
        )

    async def send_reports(
        self, now: Optional[datetime] = None, dry_run: bool = False
    ) -> dict[str, Any]:
        start, end, month = self.previous_month_window(now)
        rows = await self.collect(start, end)
        sent = skipped = failed = 0
        for row in rows:
            if await self._already_sent(row["user_id"], month):
                skipped += 1
                continue
            content = self.build_email(row, month)
            if dry_run:
                sent += 1
                continue
            if not await self._mark_sent(row, month):
                skipped += 1
                continue
            try:
                await self.email_service.send_email(row["email"], content)
                sent += 1
            except Exception:
                await self._unmark(row["user_id"], month)
                failed += 1
        await self.db.commit()
        return {"month": month, "sent": sent, "skipped": skipped, "failed": failed}


async def run_monthly_reports(now: Optional[datetime] = None) -> dict[str, Any]:
    """Fechamento do mês anterior. Chamado pelo worker no dia 1."""
    from ..database import AsyncSessionLocal

    async with AsyncSessionLocal() as db:
        service = MonthlyReportService(db)
        return await service.send_reports(now=now)
