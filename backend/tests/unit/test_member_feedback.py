"""Feedback dos membros (16/12): fica guardado e segue por e-mail para o dono, com resposta direto para o membro."""
import hashlib
import hmac
import json
import time
import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from src.api.routes import member_feedback
from src.database import get_db
from src.services.email_service import EmailContent, SesEmailService


def signed(user_id: str) -> dict[str, str]:
    stamp = str(int(time.time()))
    signature = hmac.new(b"test-backend-auth-secret", f"{user_id}:{stamp}".encode(), hashlib.sha256).hexdigest()
    return {"x-clipgringa-user-id": user_id, "x-clipgringa-ts": stamp, "x-clipgringa-signature": signature}


@pytest.fixture()
async def site(app, db_session, monkeypatch, tmp_path):
    monkeypatch.setattr(member_feedback, "_recent", {})
    monkeypatch.setenv("EMAIL_OUTBOX_DIR", str(tmp_path))
    monkeypatch.delenv("FEEDBACK_EMAIL", raising=False)

    async def add_user():
        user_id = str(uuid.uuid4())
        await db_session.execute(text('INSERT INTO users (id, name, email, "emailVerified") VALUES (:i, \'Marina Souza\', :e, TRUE)'),
                                 {"i": user_id, "e": f"fb-{user_id[:8]}@clipgringa.test"})
        await db_session.commit()
        return user_id

    def outbox():
        return [json.loads(path.read_text(encoding="utf-8")) for path in sorted(tmp_path.glob("*.json"))]

    async def rows():
        result = await db_session.execute(text("SELECT user_id, email, source, improve, problem, page, emailed_at FROM member_feedback WHERE email LIKE '%@clipgringa.test' OR email IS NULL ORDER BY created_at"))
        return [dict(row._mapping) for row in result]

    async def same_session():
        yield db_session

    app.dependency_overrides[get_db] = same_session
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as http:
            http.add_user, http.outbox, http.rows = add_user, outbox, rows  # type: ignore[attr-defined]
            yield http
    finally:
        app.dependency_overrides.pop(get_db, None)
        await db_session.rollback()
        await db_session.execute(text("DELETE FROM member_feedback"))
        await db_session.execute(text("DELETE FROM users WHERE email LIKE 'fb-%@clipgringa.test'"))
        await db_session.commit()


async def test_feedback_do_popup_fica_guardado_e_vai_para_o_email_do_dono(site):
    user_id = await site.add_user()
    response = await site.post("/member-feedback", headers=signed(user_id), json={
        "improve": "Escolher o tamanho dos cortes", "problem": "O corte ficou <sem> legenda", "source": "popup", "page": "/tasks/abc?x=1",
        "email": "outro@exemplo.com"})
    assert response.status_code == 200
    assert response.json() == {"ok": True, "emailed": True}

    (row,) = await site.rows()
    assert row["user_id"] == user_id and row["source"] == "popup" and row["page"] == "/tasks/abc"
    # Com sessão vale o e-mail da conta, não o que veio digitado.
    assert row["email"].startswith("fb-") and row["emailed_at"] is not None

    (mail,) = site.outbox()
    assert mail["to"] == "contatoafilink@gmail.com"
    assert mail["reply_to"] == row["email"]
    assert mail["subject"] == f"Feedback do ClipGringa, {row['email']}"
    assert "Escolher o tamanho dos cortes" in mail["text"] and "Marina Souza" in mail["text"]
    assert "popup dentro do ClipGringa, tela /tasks/abc" in mail["text"]
    # O texto do membro entra escapado no HTML.
    assert "&lt;sem&gt; legenda" in mail["html"] and "<sem>" not in mail["html"]


async def test_pagina_publica_aceita_sem_conta_com_ou_sem_email(site):
    response = await site.post("/member-feedback", headers=signed("site"), json={
        "problem": "Não consegui entrar", "source": "pagina", "email": "  Ana@Clipgringa.Test ", "ip": "203.0.113.7"})
    assert response.status_code == 200
    response = await site.post("/member-feedback", headers=signed("site"), json={"improve": "Mais modelos de legenda", "source": "pagina", "ip": "203.0.113.8"})
    assert response.status_code == 200

    first, second = await site.rows()
    assert first["user_id"] is None and first["email"] == "ana@clipgringa.test" and first["source"] == "pagina"
    assert second["email"] is None
    with_mail, without_mail = site.outbox()
    assert with_mail["reply_to"] == "ana@clipgringa.test"
    assert "página de feedback (link do e-mail)" in with_mail["text"]
    assert "reply_to" not in without_mail and "não informou o e-mail" in without_mail["text"]
    assert without_mail["subject"] == "Feedback do ClipGringa"


async def test_recusa_vazio_email_torto_e_chamada_sem_assinatura(site):
    assert (await site.post("/member-feedback", headers=signed("site"), json={"improve": "   ", "problem": ""})).status_code == 400
    torto = await site.post("/member-feedback", headers=signed("site"), json={"improve": "Algo", "email": "sem-arroba"})
    assert torto.status_code == 400 and "e-mail" in torto.json()["detail"]
    assert (await site.post("/member-feedback", json={"improve": "Algo"})).status_code == 401
    assert (await site.post("/member-feedback", headers=signed("site"), json={"improve": "x" * 1501})).status_code == 422
    assert await site.rows() == [] and site.outbox() == []


async def test_limite_de_envios_por_hora_por_conta_e_por_endereco(site):
    user_id = await site.add_user()
    for _ in range(member_feedback.RATE_MAX):
        assert (await site.post("/member-feedback", headers=signed(user_id), json={"improve": "Ideia"})).status_code == 200
    barrado = await site.post("/member-feedback", headers=signed(user_id), json={"improve": "Ideia"})
    assert barrado.status_code == 429 and "mais tarde" in barrado.json()["detail"]
    # Outro endereço, sem conta, não é afetado pelo limite daquela conta.
    assert (await site.post("/member-feedback", headers=signed("site"), json={"improve": "Ideia", "ip": "203.0.113.9"})).status_code == 200
    assert len(await site.rows()) == member_feedback.RATE_MAX + 1


async def test_teto_para_todos_os_visitantes_sem_conta_juntos(site, monkeypatch):
    monkeypatch.setattr(member_feedback, "ANONYMOUS_RATE_MAX", 3)
    for number in range(3):
        assert (await site.post("/member-feedback", headers=signed("site"), json={"improve": "Ideia", "ip": f"203.0.113.{number}"})).status_code == 200
    barrado = await site.post("/member-feedback", headers=signed("site"), json={"improve": "Ideia", "ip": "203.0.113.50"})
    assert barrado.status_code == 429 and "muitos feedbacks" in barrado.json()["detail"]
    # Quem tem conta continua conseguindo enviar.
    user_id = await site.add_user()
    assert (await site.post("/member-feedback", headers=signed(user_id), json={"improve": "Ideia"})).status_code == 200


def test_limite_esquece_depois_da_janela():
    member_feedback._recent.clear()
    for _ in range(member_feedback.RATE_MAX):
        assert member_feedback.allowed("k", now=100.0)
    assert not member_feedback.allowed("k", now=200.0)
    assert member_feedback.allowed("k", now=100.0 + member_feedback.RATE_WINDOW_SECONDS + 1)
    member_feedback._recent.clear()


async def test_falha_no_email_nao_perde_o_feedback(site, monkeypatch):
    async def quebra(self, recipient, content):
        raise RuntimeError("caixa fora do ar")

    monkeypatch.setattr(SesEmailService, "send_email", quebra)
    response = await site.post("/member-feedback", headers=signed("site"), json={"problem": "Travou no envio", "email": "ze@clipgringa.test"})
    assert response.status_code == 200 and response.json() == {"ok": True, "emailed": False}
    (row,) = await site.rows()
    assert row["problem"] == "Travou no envio" and row["emailed_at"] is None


def test_destinatario_pode_ser_trocado_na_hospedagem(monkeypatch):
    monkeypatch.delenv("FEEDBACK_EMAIL", raising=False)
    assert member_feedback.feedback_recipient() == "contatoafilink@gmail.com"
    monkeypatch.setenv("FEEDBACK_EMAIL", " outro@exemplo.com ")
    assert member_feedback.feedback_recipient() == "outro@exemplo.com"


def test_reply_to_segue_no_envio_por_smtp(monkeypatch):
    sent = {}

    class FakeServer:
        def __init__(self, *args, **kwargs): pass
        def __enter__(self): return self
        def __exit__(self, *args): return False
        def login(self, *args): pass
        def send_message(self, message): sent["message"] = message

    monkeypatch.setattr("src.services.email_service.smtplib.SMTP_SSL", FakeServer)
    service = SesEmailService.__new__(SesEmailService)
    service.smtp_user, service.smtp_password, service.smtp_host, service.smtp_port, service.smtp_from = "a@b.com", "x", "smtp.exemplo.com", 465, None
    service._send_smtp("dono@exemplo.com", EmailContent(subject="s", html="<p>h</p>", text="t", reply_to="membro@exemplo.com"))
    assert sent["message"]["Reply-To"] == "membro@exemplo.com"
    service._send_smtp("dono@exemplo.com", EmailContent(subject="s", html="<p>h</p>", text="t"))
    assert sent["message"]["Reply-To"] is None
