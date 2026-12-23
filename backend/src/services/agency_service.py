"""Modo agência: uma conta principal (dono) liga contas de clientes e pessoas da equipe.

- ``kind = 'equipe'``: pessoa que trabalha na conta do dono, com papel ``editor`` ou ``leitor``.
- ``kind = 'conta'``: conta de cliente que o dono acompanha (números e cortes).

Permissões pretendidas: ``dono`` faz tudo na conta principal; ``editor`` gera cortes e edita;
``leitor`` só vê. Nesta primeira parte ficam guardadas as ligações, o papel de cada um e o
resumo do mês de cada conta ligada — a conta ligada continua com o próprio login e créditos.
"""

from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any, Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from .monthly_report_service import MonthlyReportService, month_label

KINDS = ("equipe", "conta")
ROLES = ("dono", "editor", "leitor")


class AgencyService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def links(self, agency_id: str) -> list[dict[str, Any]]:
        result = await self.db.execute(
            text(
                """
                SELECT l.id, l.agency_id, l.user_id, l.kind, l.role, l.label, l.created_at,
                       u.email, u.name, u.first_name
                FROM agency_links l
                JOIN users u ON u.id = l.user_id
                WHERE l.agency_id = :agency_id
                ORDER BY l.kind, COALESCE(NULLIF(l.label, ''), u.email)
                """
            ),
            {"agency_id": agency_id},
        )
        return [dict(row) for row in result.mappings().all()]

    async def agencies_of(self, user_id: str) -> list[dict[str, Any]]:
        """Contas de outras pessoas (donos) onde esta pessoa foi ligada."""
        result = await self.db.execute(
            text(
                """
                SELECT l.id, l.agency_id, l.kind, l.role, l.label, l.created_at,
                       u.email AS agency_email, u.name AS agency_name
                FROM agency_links l
                JOIN users u ON u.id = l.agency_id
                WHERE l.user_id = :user_id
                ORDER BY u.email
                """
            ),
            {"user_id": user_id},
        )
        return [dict(row) for row in result.mappings().all()]

    async def role_for(self, agency_id: str, user_id: str) -> Optional[str]:
        """Papel de uma pessoa na conta de outra: None se não estiver ligada."""
        if agency_id == user_id:
            return "dono"
        result = await self.db.execute(
            text(
                "SELECT role FROM agency_links WHERE agency_id = :agency_id AND user_id = :user_id"
            ),
            {"agency_id": agency_id, "user_id": user_id},
        )
        row = result.mappings().first()
        return (row or {}).get("role")

    async def add_link(
        self,
        agency_id: str,
        email: str,
        *,
        kind: str = "equipe",
        role: str = "editor",
        label: str = "",
    ) -> dict[str, Any]:
        kind = (kind or "equipe").strip().lower()
        role = (role or "editor").strip().lower()
        if kind not in KINDS:
            raise ValueError("kind inválido")
        if role not in ROLES:
            raise ValueError("papel inválido")

        email = (email or "").strip()
        if not email:
            raise ValueError("informe o e-mail da conta")
        found = await self.db.execute(
            text("SELECT id, email FROM users WHERE lower(email) = lower(:email)"),
            {"email": email},
        )
        target = found.mappings().first()
        if not target:
            raise ValueError("não achei nenhuma conta com esse e-mail")
        if target["id"] == agency_id:
            raise ValueError("a conta principal não pode ser ligada a ela mesma")

        link_id = secrets.token_hex(16)
        saved = await self.db.execute(
            text(
                """
                INSERT INTO agency_links (id, agency_id, user_id, kind, role, label)
                VALUES (:id, :agency_id, :user_id, :kind, :role, :label)
                ON CONFLICT (agency_id, user_id) DO UPDATE SET
                    kind = EXCLUDED.kind,
                    role = EXCLUDED.role,
                    label = EXCLUDED.label
                RETURNING id
                """
            ),
            {
                "id": link_id,
                "agency_id": agency_id,
                "user_id": target["id"],
                "kind": kind,
                "role": role,
                "label": (label or "").strip()[:120],
            },
        )
        saved.first()
        await self.db.commit()
        return {"user_id": target["id"], "email": target["email"], "kind": kind, "role": role, "label": (label or "").strip()[:120]}

    async def update_link(
        self, agency_id: str, link_id: str, *, role: Optional[str] = None, label: Optional[str] = None
    ) -> bool:
        if role is not None:
            role = role.strip().lower()
            if role not in ROLES:
                raise ValueError("papel inválido")
        sets: list[str] = []
        params: dict[str, Any] = {"agency_id": agency_id, "link_id": link_id}
        if role is not None:
            sets.append("role = :role")
            params["role"] = role
        if label is not None:
            sets.append("label = :label")
            params["label"] = label.strip()[:120]
        if not sets:
            return True
        result = await self.db.execute(
            text(
                f"UPDATE agency_links SET {', '.join(sets)} WHERE id = :link_id AND agency_id = :agency_id RETURNING id"
            ),
            params,
        )
        await self.db.commit()
        return result.first() is not None

    async def remove_link(self, agency_id: str, link_id: str) -> bool:
        result = await self.db.execute(
            text(
                "DELETE FROM agency_links WHERE id = :link_id AND agency_id = :agency_id RETURNING id"
            ),
            {"link_id": link_id, "agency_id": agency_id},
        )
        await self.db.commit()
        return result.first() is not None

    async def overview(self, agency_id: str, now: Optional[datetime] = None) -> dict[str, Any]:
        """Resumo do mês fechado de cada conta ligada, para o painel da agência."""
        links = await self.links(agency_id)
        report = MonthlyReportService(self.db)
        start, end, month = report.previous_month_window(now)
        rows = await report.collect(start, end)
        stats = {row["user_id"]: row for row in rows}

        accounts: list[dict[str, Any]] = []
        for link in links:
            row = stats.get(link["user_id"]) or {}
            accounts.append(
                {
                    "link_id": link["id"],
                    "user_id": link["user_id"],
                    "email": link["email"],
                    "name": link.get("name"),
                    "kind": link["kind"],
                    "role": link["role"],
                    "label": link.get("label") or "",
                    "clips": int(row.get("clips") or 0),
                    "minutes": float(row.get("minutes") or 0.0),
                    "posts": int(row.get("posts") or 0),
                }
            )
        totals = {
            "clips": sum(a["clips"] for a in accounts),
            "minutes": round(sum(a["minutes"] for a in accounts), 1),
            "posts": sum(a["posts"] for a in accounts),
        }
        return {"month": month, "label": month_label(month), "accounts": accounts, "totals": totals}
