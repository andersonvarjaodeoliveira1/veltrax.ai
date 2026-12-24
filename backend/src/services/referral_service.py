"""Programa de indicação: cada conta tem um código; quem indica ganha cortes extras.

Fluxo:
1. A conta pede o código em ``GET /referrals`` (criado na hora, se ainda não existir).
2. Quem foi indicado abre o site com ``?ref=CODIGO`` — o site já guarda esse ``ref`` em
   ``user_acquisition`` (atribuição de campanha que já existia).
3. Quando o indicado exporta o primeiro corte, o site avisa ``POST /referrals/complete``.
   O serviço confere o código, grava a indicação em ``referrals`` (uma por pessoa indicada)
   e soma ``REFERRAL_REWARD_TASKS`` cortes extras na conta de quem indicou.
"""

from __future__ import annotations

import re
import secrets
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import Config, get_config

CODE_MAX = 20
_CODE_ALLOWED = re.compile(r"[^a-z0-9]+")


def normalize_referral_code(code: Optional[str]) -> Optional[str]:
    if not code:
        return None
    cleaned = _CODE_ALLOWED.sub("-", str(code).strip().lower()).strip("-")
    return cleaned[:CODE_MAX] or None


def _code_base(user: dict[str, Any]) -> str:
    raw = (user.get("first_name") or user.get("name") or "").strip().split(" ")[0]
    if not raw:
        email = (user.get("email") or "").split("@")[0]
        raw = email or "membro"
    base = _CODE_ALLOWED.sub("", raw.lower())
    return (base or "membro")[:10]


class ReferralService:
    def __init__(self, db: AsyncSession, config: Optional[Config] = None):
        self.db = db
        self.config = config or get_config()
        self.app_url = (getattr(self.config, "app_base_url", "") or "").rstrip("/")

    async def _load_user(self, user_id: str) -> Optional[dict[str, Any]]:
        result = await self.db.execute(
            text(
                """
                SELECT id, email, name, first_name, referral_code, COALESCE(bonus_tasks, 0) AS bonus_tasks
                FROM users WHERE id = :user_id
                """
            ),
            {"user_id": user_id},
        )
        row = result.mappings().first()
        return dict(row) if row else None

    async def ensure_code(self, user_id: str) -> str:
        """Devolve o código da conta, criando um na primeira vez que for pedido."""
        user = await self._load_user(user_id)
        if not user:
            raise ValueError("User not found")
        existing = normalize_referral_code(user.get("referral_code"))
        if existing:
            return existing

        base = _code_base(user)
        for attempt in range(8):
            suffix = f"{secrets.randbelow(36 ** 3):03x}" if attempt else ""
            candidate = (f"{base}-{suffix}" if suffix else base)[:CODE_MAX]
            taken = await self.db.execute(
                text(
                    "SELECT 1 FROM users WHERE lower(referral_code) = :code AND id <> :user_id"
                ),
                {"code": candidate, "user_id": user_id},
            )
            if taken.first() is not None:
                continue
            await self.db.execute(
                text(
                    "UPDATE users SET referral_code = :code WHERE id = :user_id AND referral_code IS NULL"
                ),
                {"code": candidate, "user_id": user_id},
            )
            await self.db.commit()
            fresh = await self._load_user(user_id)
            code = normalize_referral_code((fresh or {}).get("referral_code"))
            if code:
                return code
        raise RuntimeError("Could not create a referral code")

    async def summary(self, user_id: str) -> dict[str, Any]:
        code = await self.ensure_code(user_id)
        user = await self._load_user(user_id) or {}
        result = await self.db.execute(
            text(
                """
                SELECT COUNT(*) AS total, COALESCE(SUM(reward_tasks), 0) AS rewarded
                FROM referrals WHERE referrer_id = :user_id
                """
            ),
            {"user_id": user_id},
        )
        row = result.mappings().first() or {}
        return {
            "code": code,
            "link": f"{self.app_url}/?ref={code}" if self.app_url else f"/?ref={code}",
            "reward_tasks": int(getattr(self.config, "referral_reward_tasks", 0)),
            "referred_count": int(row.get("total") or 0),
            "rewarded_tasks": int(row.get("rewarded") or 0),
            "bonus_tasks": int(user.get("bonus_tasks") or 0),
        }

    async def complete_for(self, user_id: str, now: Optional[datetime] = None) -> dict[str, Any]:
        """Marcar que a pessoa indicada exportou o primeiro corte e pagar a recompensa.

        Idempotente: chamar de novo para a mesma pessoa não paga duas vezes.
        """
        now = now or datetime.now(timezone.utc)
        user = await self._load_user(user_id)
        if not user:
            return {"rewarded": False, "reason": "user_not_found"}

        already = await self.db.execute(
            text("SELECT id, reward_tasks FROM referrals WHERE referred_id = :user_id"),
            {"user_id": user_id},
        )
        existing = already.mappings().first()
        if existing:
            return {"rewarded": False, "reason": "already_rewarded", "reward_tasks": int(existing["reward_tasks"] or 0)}

        ref_row = await self.db.execute(
            text("SELECT ref FROM user_acquisition WHERE user_id = :user_id"),
            {"user_id": user_id},
        )
        ref = ref_row.mappings().first()
        code = normalize_referral_code((ref or {}).get("ref"))
        if not code:
            return {"rewarded": False, "reason": "no_referral_code"}

        referrer_row = await self.db.execute(
            text(
                """
                SELECT r.id AS id
                FROM users r
                JOIN users u ON u.id = :user_id
                WHERE lower(r.referral_code) = :code
                  AND r.id <> :user_id
                  AND r.created_at <= u.created_at
                """
            ),
            {"code": code, "user_id": user_id},
        )
        referrer = referrer_row.mappings().first()
        if not referrer:
            return {"rewarded": False, "reason": "referrer_not_found"}

        reward = max(int(getattr(self.config, "referral_reward_tasks", 0)), 0)
        welcome = max(int(getattr(self.config, "referral_welcome_tasks", 0)), 0)
        inserted = await self.db.execute(
            text(
                """
                INSERT INTO referrals (id, referrer_id, referred_id, code, status, reward_tasks, created_at, completed_at)
                VALUES (:id, :referrer_id, :referred_id, :code, 'concluido', :reward, :now, :now)
                ON CONFLICT (referred_id) DO NOTHING
                RETURNING id
                """
            ),
            {
                "id": secrets.token_hex(16),
                "referrer_id": referrer["id"],
                "referred_id": user_id,
                "code": code,
                "reward": reward,
                "now": now,
            },
        )
        if inserted.first() is None:
            return {"rewarded": False, "reason": "already_rewarded"}

        if reward:
            await self.db.execute(
                text(
                    "UPDATE users SET bonus_tasks = COALESCE(bonus_tasks, 0) + :reward WHERE id = :id"
                ),
                {"reward": reward, "id": referrer["id"]},
            )
        if welcome:
            await self.db.execute(
                text(
                    "UPDATE users SET bonus_tasks = COALESCE(bonus_tasks, 0) + :reward WHERE id = :id"
                ),
                {"reward": welcome, "id": user_id},
            )
        await self.db.commit()
        return {
            "rewarded": True,
            "reward_tasks": reward,
            "welcome_tasks": welcome,
            "referrer_id": referrer["id"],
        }


async def complete_referral_for(db: AsyncSession, user_id: str) -> dict[str, Any]:
    """Atalho usado no fim do processamento: paga a indicação, se houver."""
    service = ReferralService(db)
    return await service.complete_for(user_id)
