"""Várias contas do Flow e do Google por membro, com troca quando os créditos acabam.

O membro cadastra as contas que usa no Flow (rótulo e e-mail, sem senha). A conta
*ativa* é a que a extensão está usando: é nela que o aviso de status do Flow grava
plano e créditos lidos na tela. Quando a ativa chega a zero, a vez passa para a
próxima conta que ainda tem crédito (ou cujo saldo ainda não foi lido).
"""

from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

DEFAULT_LABEL = "Conta do Flow"


def _clean_label(value: Any) -> str:
    return " ".join(str(value or "").split())[:80]


def _clean_authuser(value: Any) -> Optional[int]:
    if value is None or value == "":
        return None
    try:
        index = int(value)
    except (TypeError, ValueError):
        raise ValueError("Conta Google inválida (use 0 para a primeira conta logada no navegador)")
    if index < 0 or index > 9:
        raise ValueError("Conta Google inválida (use de 0 a 9)")
    return index


def _clean_email(value: Any) -> Optional[str]:
    email = str(value or "").strip().lower()
    if not email:
        return None
    if "@" not in email or " " in email or len(email) > 255:
        raise ValueError("E-mail inválido")
    return email


class FlowAccountsService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def _rows(self, user_id: str) -> list[dict[str, Any]]:
        result = await self.db.execute(
            text(
                """
                SELECT id, label, email, plan, credits, active, authuser, created_at, checked_at
                FROM flow_accounts
                WHERE user_id = :u
                ORDER BY active DESC, created_at
                """
            ),
            {"u": user_id},
        )
        rows = [dict(row) for row in result.mappings().all()]
        for row in rows:
            row["active"] = bool(row["active"])
        return rows

    async def list_accounts(self, user_id: str) -> dict[str, Any]:
        rows = await self._rows(user_id)
        active = next((row for row in rows if row["active"]), None)
        return {
            "accounts": rows,
            "active_id": active["id"] if active else None,
            "needs_switch": bool(active and active["credits"] == 0 and len(rows) > 1),
        }

    async def _activate(self, user_id: str, account_id: str) -> None:
        # Dois passos para não esbarrar no índice de "uma ativa por membro".
        await self.db.execute(
            text("UPDATE flow_accounts SET active = false WHERE user_id = :u AND active"),
            {"u": user_id},
        )
        await self.db.execute(
            text("UPDATE flow_accounts SET active = true WHERE user_id = :u AND id = :id"),
            {"u": user_id, "id": account_id},
        )

    async def add_account(
        self, user_id: str, label: Any = "", email: Any = "", authuser: Any = None
    ) -> dict[str, Any]:
        email_text = _clean_email(email)
        authuser_index = _clean_authuser(authuser)
        label_text = _clean_label(label) or (email_text or DEFAULT_LABEL)
        account_id = secrets.token_hex(16)
        has_any = bool(await self._rows(user_id))
        await self.db.execute(
            text(
                """
                INSERT INTO flow_accounts (id, user_id, label, email, authuser, active, created_at)
                VALUES (:id, :u, :label, :email, :authuser, :active, :now)
                """
            ),
            {
                "id": account_id,
                "u": user_id,
                "label": label_text,
                "email": email_text or "",
                "authuser": authuser_index,
                "active": not has_any,
                "now": datetime.now(timezone.utc),
            },
        )
        await self.db.commit()
        return {
            "id": account_id,
            "label": label_text,
            "email": email_text or "",
            "authuser": authuser_index,
            "active": not has_any,
        }

    async def set_authuser(self, user_id: str, account_id: str, authuser: Any) -> bool:
        """Guarda qual conta Google do navegador (0 = primeira logada) corresponde a esta conta."""
        index = _clean_authuser(authuser)
        result = await self.db.execute(
            text("UPDATE flow_accounts SET authuser = :a WHERE user_id = :u AND id = :id"),
            {"a": index, "u": user_id, "id": account_id},
        )
        if getattr(result, "rowcount", 0) == 0:
            exists = (
                await self.db.execute(
                    text("SELECT 1 FROM flow_accounts WHERE user_id = :u AND id = :id"),
                    {"u": user_id, "id": account_id},
                )
            ).first()
            if not exists:
                return False
        await self.db.commit()
        return True

    async def set_active(self, user_id: str, account_id: str) -> bool:
        exists = (
            await self.db.execute(
                text("SELECT 1 FROM flow_accounts WHERE user_id = :u AND id = :id"),
                {"u": user_id, "id": account_id},
            )
        ).first()
        if not exists:
            return False
        await self._activate(user_id, account_id)
        await self.db.commit()
        return True

    async def remove_account(self, user_id: str, account_id: str) -> bool:
        rows = await self._rows(user_id)
        target = next((row for row in rows if row["id"] == account_id), None)
        if not target:
            return False
        await self.db.execute(
            text("DELETE FROM flow_accounts WHERE user_id = :u AND id = :id"),
            {"u": user_id, "id": account_id},
        )
        if target["active"]:
            remaining = [row for row in rows if row["id"] != account_id]
            if remaining:
                await self._activate(user_id, remaining[0]["id"])
        await self.db.commit()
        return True

    async def _ensure_active(self, user_id: str) -> Optional[dict[str, Any]]:
        """Conta ativa do membro; cria a primeira (ou promove uma) quando ainda não há."""
        rows = await self._rows(user_id)
        if not rows:
            await self.add_account(user_id)
            rows = await self._rows(user_id)
        active = next((row for row in rows if row["active"]), None)
        if active is None and rows:
            await self._activate(user_id, rows[0]["id"])
            await self.db.commit()
            active = {**rows[0], "active": True}
        return active

    async def report_status(
        self,
        user_id: str,
        *,
        connected: bool,
        plan: Optional[str] = None,
        credits: Optional[int] = None,
        account_id: Optional[str] = None,
        account_email: Optional[str] = None,
    ) -> dict[str, Any]:
        """Grava o status lido na tela do Flow na conta certa e troca a ativa se os créditos zeraram.

        Quando a extensão informa o e-mail da conta Google aberta no Flow, a leitura vai para a conta
        cadastrada com esse e-mail. Se ela não é a ativa (o membro ainda não trocou de conta no
        navegador), o saldo zerado não é lançado na ativa nem dispara outra troca: isso impede a
        roda continuar girando sozinha enquanto o Flow continua na conta que acabou.
        """
        if account_id:
            await self.set_active(user_id, account_id)
        active = await self._ensure_active(user_id)
        if active is None:  # pragma: no cover - _ensure_active sempre devolve uma conta
            return {"ok": True, "active_id": None, "switched": False}
        target = active
        if not account_id and account_email and account_email.strip():
            email = account_email.strip().lower()
            match = next((row for row in await self._rows(user_id) if str(row["email"] or "").lower() == email), None)
            if match is not None:
                target = match
        if account_id is None or active["id"] == account_id:
            await self.db.execute(
                text(
                    """
                    UPDATE flow_accounts
                    SET checked_at = :now,
                        plan = CASE WHEN :c THEN COALESCE(:p, plan) ELSE plan END,
                        credits = CASE WHEN :c THEN COALESCE(:k, credits) ELSE credits END
                    WHERE id = :id
                    """
                ),
                {
                    "id": target["id"],
                    "c": connected,
                    "p": plan,
                    "k": credits,
                    "now": datetime.now(timezone.utc),
                },
            )
            await self.db.commit()
        switched_to = None
        if connected and credits is not None:
            if target["id"] == active["id"]:
                if credits <= 0:
                    switched_to = await self._switch_for_no_credits(user_id, active["id"])
            elif credits > 0:
                # O Flow está em outra conta cadastrada com créditos: a vez é dela.
                await self._activate(user_id, target["id"])
                await self.db.commit()
                active = target
        return {
            "ok": True,
            "active_id": switched_to or active["id"],
            "switched": switched_to is not None,
        }

    async def _switch_for_no_credits(self, user_id: str, current_id: str) -> Optional[str]:
        """Passa a vez para outra conta com crédito ou saldo ainda não lido. None quando não há."""
        rows = await self._rows(user_id)
        candidates = [
            row
            for row in rows
            if row["id"] != current_id and (row["credits"] is None or row["credits"] > 0)
        ]
        if not candidates:
            return None
        # Conta com crédito lido passa na frente da que nunca foi lida.
        candidates.sort(key=lambda row: (row["credits"] is not None, row["credits"] or 0), reverse=True)
        nxt = candidates[0]
        await self._activate(user_id, nxt["id"])
        await self.db.commit()
        return nxt["id"]
