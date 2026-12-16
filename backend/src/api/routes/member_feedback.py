"""Feedback dos membros (pedido do dono em 16/12): o popup do app e a página pública mandam para cá.

Cada envio fica guardado em `member_feedback` e segue por e-mail para o dono (`FEEDBACK_EMAIL`). Quem chama é sempre o
servidor do site, com assinatura: com sessão manda o id da conta; sem sessão (página pública) manda "site".
"""

import logging
import os
import re
import time
from html import escape
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ...auth_headers import get_authenticated_user_id
from ...config import get_config
from ...database import get_db
from ...services.email_service import EmailContent, SesEmailService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/member-feedback", tags=["feedback"])

DEFAULT_FEEDBACK_EMAIL = "contatoafilink@gmail.com"
ANONYMOUS = "site"
MAX_TEXT = 1500
# No máximo 5 envios por hora por conta (ou por endereço, sem conta): feedback de verdade não passa disso.
RATE_MAX = 5
RATE_WINDOW_SECONDS = 3600
# Sem conta o endereço pode ser trocado a cada envio: um teto para todos os visitantes juntos protege a caixa do dono.
ANONYMOUS_RATE_MAX = 40
EMAIL_RE = re.compile(r"^[^@\s]{1,100}@[^@\s]{1,150}\.[^@\s]{2,30}$")

_recent: dict[str, list[float]] = {}


def feedback_recipient() -> str:
    """Quem recebe o feedback. Pode ser trocado na hospedagem com FEEDBACK_EMAIL."""
    return (os.getenv("FEEDBACK_EMAIL") or "").strip() or DEFAULT_FEEDBACK_EMAIL


def allowed(key: str, now: float | None = None, limit: int = RATE_MAX) -> bool:
    now = time.monotonic() if now is None else now
    hits = [stamp for stamp in _recent.get(key, []) if now - stamp < RATE_WINDOW_SECONDS]
    if len(hits) >= limit:
        _recent[key] = hits
        return False
    hits.append(now)
    _recent[key] = hits
    if len(_recent) > 5000:  # não deixa o registro crescer sem fim
        for old in [k for k, v in _recent.items() if not v or now - v[-1] >= RATE_WINDOW_SECONDS]:
            _recent.pop(old, None)
    return True


class FeedbackBody(BaseModel):
    improve: str = Field(default="", max_length=MAX_TEXT)
    problem: str = Field(default="", max_length=MAX_TEXT)
    email: str = Field(default="", max_length=255)
    source: Literal["popup", "pagina"] = "popup"
    page: str = Field(default="", max_length=200)
    ip: str = Field(default="", max_length=64)


def build_email(*, improve: str, problem: str, who: str, name: str, source: str, page: str) -> EmailContent:
    origin = "popup dentro do ClipGringa" if source == "popup" else "página de feedback (link do e-mail)"
    rows = [("Quem enviou", f"{name} ({who})" if name and who else who or "não informou o e-mail"),
            ("De onde", origin + (f", tela {page}" if page else ""))]
    blocks = [("O que podemos melhorar", improve), ("O que está com problema", problem)]
    text_parts = ["Feedback do ClipGringa", *[f"{label}: {value}" for label, value in rows]]
    html_parts = ["<h2 style=\"margin:0 0 12px\">Feedback do ClipGringa</h2>",
                  *[f"<p style=\"margin:0 0 4px\"><b>{escape(label)}:</b> {escape(value)}</p>" for label, value in rows]]
    for label, value in blocks:
        if not value:
            continue
        text_parts.append(f"{label}:\n{value}")
        html_parts.append(f"<p style=\"margin:16px 0 4px\"><b>{escape(label)}</b></p><p style=\"margin:0;white-space:pre-wrap\">{escape(value)}</p>")
    if who:
        text_parts.append(f"Para responder, é só responder este e-mail: a resposta vai para {who}.")
        html_parts.append(f"<p style=\"margin:20px 0 0;color:#666;font-size:13px\">Para responder, é só responder este e-mail: a resposta vai para {escape(who)}.</p>")
    subject = "Feedback do ClipGringa" + (f", {who}" if who else "")
    return EmailContent(subject=subject, html="".join(html_parts), text="\n\n".join(text_parts), reply_to=who or None)


@router.post("")
async def submit_member_feedback(body: FeedbackBody, request: Request, db: AsyncSession = Depends(get_db)):
    caller = get_authenticated_user_id(request, get_config())
    improve, problem = body.improve.strip(), body.problem.strip()
    if not improve and not problem:
        raise HTTPException(status_code=400, detail="Escreva em pelo menos um dos campos para enviar.")

    user_id, email, name = None, "", ""
    if caller != ANONYMOUS:
        row = (await db.execute(text("SELECT id, email, name FROM users WHERE id = :u"), {"u": caller})).first()
        if row:
            user_id, email, name = row[0], row[1] or "", row[2] or ""
    if not email:
        typed = body.email.strip().lower()
        if typed and not EMAIL_RE.match(typed):
            raise HTTPException(status_code=400, detail="Confira o e-mail: parece estar incompleto.")
        email = typed

    if not allowed(user_id or f"ip:{body.ip.strip() or 'sem-endereco'}"):
        raise HTTPException(status_code=429, detail="Você já enviou vários feedbacks agora há pouco. Tente de novo mais tarde.")
    if not user_id and not allowed("visitantes", limit=ANONYMOUS_RATE_MAX):
        raise HTTPException(status_code=429, detail="Recebemos muitos feedbacks agora há pouco. Tente de novo mais tarde.")

    feedback_id = str(uuid4())
    page = body.page.split("?")[0][:200]
    await db.execute(text(
        "INSERT INTO member_feedback (id, user_id, email, source, improve, problem, page) VALUES (:id, :u, :e, :s, :i, :p, :g)"
    ), {"id": feedback_id, "u": user_id, "e": email or None, "s": body.source, "i": improve, "p": problem, "g": page})
    await db.commit()

    emailed = False
    try:
        content = build_email(improve=improve, problem=problem, who=email, name=name, source=body.source, page=page)
        await SesEmailService(get_config()).send_email(feedback_recipient(), content)
        await db.execute(text("UPDATE member_feedback SET emailed_at = now() WHERE id = :id"), {"id": feedback_id})
        await db.commit()
        emailed = True
    except Exception as error:  # o feedback já está guardado: a falha do e-mail não pode perder o que a pessoa escreveu
        logger.error("feedback %s guardado, mas o e-mail para o dono falhou: %s", feedback_id, type(error).__name__)
    logger.info("feedback recebido (%s, %s): e-mail %s", body.source, "com conta" if user_id else "sem conta", "enviado" if emailed else "não enviado")
    return {"ok": True, "emailed": emailed}
