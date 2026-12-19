"""Aviso de bloqueio no Telegram do dono (18/12): pedido assinado para a base, sem segredo compartilhado."""
import base64
import json
import uuid

import httpx
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from sqlalchemy import text

from src import owner_alerts, security_alerts
from src.database import get_db
from tests.unit.test_ip_blocks import signed


def test_desligado_quando_a_instalacao_pede(monkeypatch):
    monkeypatch.delenv("OWNER_ALERT_URL", raising=False)
    assert owner_alerts.alert_url() == owner_alerts.DEFAULT_URL
    monkeypatch.setenv("OWNER_ALERT_URL", "off")
    assert owner_alerts.alert_url() is None


async def test_pedido_vai_assinado_e_a_base_confere_com_a_chave_publica(monkeypatch):
    monkeypatch.setenv("OWNER_ALERT_URL", "https://base.exemplo/functions/v1/clipgringa-alerta")
    key = Ed25519PrivateKey.generate()
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"], seen["body"], seen["signature"] = str(request.url), request.content, request.headers[owner_alerts.SIGNATURE_HEADER]
        return httpx.Response(200, json={"ok": True, "enviado": True})

    assert await owner_alerts.send(key, "🚫 ClipGringa: endereço bloqueado\nEndereço: 203.0.113.9", "cg-ip:203.0.113.9:20261218", transport=httpx.MockTransport(handler))
    assert seen["url"] == "https://base.exemplo/functions/v1/clipgringa-alerta"
    key.public_key().verify(base64.b64decode(seen["signature"]), seen["body"])  # levanta se a assinatura não conferir
    body = json.loads(seen["body"])
    assert body["texto"].startswith("🚫 ClipGringa") and body["chave"] == "cg-ip:203.0.113.9:20261218" and isinstance(body["ts"], int)


async def test_falha_da_base_nao_levanta_erro_e_texto_grande_e_cortado(monkeypatch):
    monkeypatch.setenv("OWNER_ALERT_URL", "https://base.exemplo/alerta")
    key = Ed25519PrivateKey.generate()
    sizes = []

    def refuse(request: httpx.Request) -> httpx.Response:
        sizes.append(len(json.loads(request.content)["texto"]))
        return httpx.Response(401, json={"ok": False})

    def broken(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("fora do ar")

    assert await owner_alerts.send(key, "x" * 5000, "k", transport=httpx.MockTransport(refuse)) is False
    assert sizes == [owner_alerts.MAX_TEXT]
    assert await owner_alerts.send(key, "texto", "k", transport=httpx.MockTransport(broken)) is False
    monkeypatch.setenv("OWNER_ALERT_URL", "off")
    assert await owner_alerts.send(key, "texto", "k", transport=httpx.MockTransport(refuse)) is False


@pytest.fixture()
async def member(app, db_session, monkeypatch):
    monkeypatch.setattr(security_alerts, "buffer", security_alerts.AlertBuffer())
    sent: list[tuple[str, str]] = []

    async def fake_send(key, text, dedupe, **_):
        sent.append((text, dedupe))
        return True

    monkeypatch.setenv("OWNER_ALERT_URL", "https://base.exemplo/alerta")
    monkeypatch.setattr(owner_alerts, "send", fake_send)
    user_id = str(uuid.uuid4())
    email = f"tg-{user_id[:8]}@clipgringa.test"
    await db_session.execute(text('INSERT INTO users (id, name, email, "emailVerified") VALUES (:i, \'Pessoa\', :e, TRUE)'), {"i": user_id, "e": email})
    await db_session.commit()

    async def same_session():
        yield db_session

    app.dependency_overrides[get_db] = same_session
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as http:
            http.user_id, http.email, http.sent = user_id, email, sent  # type: ignore[attr-defined]
            yield http
    finally:
        app.dependency_overrides.pop(get_db, None)
        await db_session.rollback()
        await db_session.execute(text("DELETE FROM security_strikes WHERE user_id = :u"), {"u": user_id})
        await db_session.execute(text("DELETE FROM users WHERE id = :u"), {"u": user_id})
        await db_session.commit()


async def test_conta_bloqueada_avisa_no_telegram_com_o_email_so_quando_bloqueia(member):
    report = {"kind": "ai_probe", "page": "/api/interno/mapa-do-sistema.json", "detail": "Chrome/134"}
    first = await member.post("/security/report", json=report, headers=signed(member.user_id))
    assert first.json()["blocked"] is False
    await owner_alerts.drain()
    assert member.sent == []  # a primeira vez é só o aviso na tela

    second = await member.post("/security/report", json={**report, "kind": "automation", "page": "/minhas-apis"}, headers=signed(member.user_id))
    assert second.json()["blocked"] is True
    await owner_alerts.drain()
    ((message, dedupe),) = member.sent
    assert message.splitlines()[:2] == ["🚫 ClipGringa: conta bloqueada", f"Conta: {member.email}"]
    assert "Motivo: navegador automatizado / robô detectado (/minhas-apis)" in message
    assert "Contas avisadas e bloqueadas" in message
    assert dedupe.startswith(f"cg-conta:{member.user_id}:")

    # Já bloqueada: novos sinais não geram outro aviso.
    await member.post("/security/report", json=report, headers=signed(member.user_id))
    await owner_alerts.drain()
    assert len(member.sent) == 1
