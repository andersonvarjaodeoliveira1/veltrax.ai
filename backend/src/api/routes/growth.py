"""Rotas do membro para o relatório mensal, o programa de indicação e o modo agência."""

from __future__ import annotations

import re
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from ...auth_headers import get_authenticated_user_id
from ...config import get_config
from ...database import get_db
from ...services.agency_service import AgencyService
from ...services.monthly_report_service import MonthlyReportService
from ...services.referral_service import ReferralService

router = APIRouter(tags=["growth"])

MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _user_id(request: Request) -> str:
    return get_authenticated_user_id(request, get_config())


# ---------------------------------------------------------------- relatório mensal


@router.get("/account/monthly-report")
async def get_monthly_report(
    request: Request,
    month: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """Números do mês fechado (ou do mês pedido, ``?month=YYYY-MM``)."""
    if month and not MONTH_RE.match(month):
        raise HTTPException(status_code=400, detail="month deve ser YYYY-MM")
    service = MonthlyReportService(db)
    return await service.collect_for_user(_user_id(request), month)


# ---------------------------------------------------------------- indicação


@router.get("/referrals")
async def get_my_referrals(request: Request, db: AsyncSession = Depends(get_db)):
    """Código e link de indicação, quantos indicados e cortes extras ganhos."""
    service = ReferralService(db)
    try:
        return await service.summary(_user_id(request))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/referrals/complete")
async def complete_my_referral(request: Request, db: AsyncSession = Depends(get_db)):
    """Avisa que esta conta exportou o primeiro corte; paga a indicação uma vez só."""
    service = ReferralService(db)
    return await service.complete_for(_user_id(request))


# ---------------------------------------------------------------- modo agência


class AgencyLinkRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    kind: Literal["equipe", "conta"] = "equipe"
    role: Literal["dono", "editor", "leitor"] = "editor"
    label: str = ""


class AgencyLinkPatch(BaseModel):
    role: Optional[Literal["dono", "editor", "leitor"]] = None
    label: Optional[str] = None


@router.get("/agency")
async def agency_home(request: Request, db: AsyncSession = Depends(get_db)):
    """Ligações da minha conta (equipe e contas de clientes) e contas onde fui ligado."""
    user_id = _user_id(request)
    service = AgencyService(db)
    return {"links": await service.links(user_id), "agencies": await service.agencies_of(user_id)}


@router.get("/agency/overview")
async def agency_overview(request: Request, db: AsyncSession = Depends(get_db)):
    """Resumo do mês fechado de cada conta ligada, com totais da agência."""
    service = AgencyService(db)
    return await service.overview(_user_id(request))


@router.post("/agency/links")
async def agency_add_link(
    body: AgencyLinkRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    service = AgencyService(db)
    try:
        return await service.add_link(
            _user_id(request), body.email, kind=body.kind, role=body.role, label=body.label
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch("/agency/links/{link_id}")
async def agency_update_link(
    link_id: str,
    body: AgencyLinkPatch,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    service = AgencyService(db)
    try:
        updated = await service.update_link(
            _user_id(request), link_id, role=body.role, label=body.label
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="ligação não encontrada")
    return {"status": "ok"}


@router.delete("/agency/links/{link_id}")
async def agency_remove_link(
    link_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    service = AgencyService(db)
    if not await service.remove_link(_user_id(request), link_id):
        raise HTTPException(status_code=404, detail="ligação não encontrada")
    return {"status": "ok"}
