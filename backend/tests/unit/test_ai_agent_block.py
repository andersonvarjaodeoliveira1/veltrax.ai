"""Robô ou agente de IA usando a conta de um membro: bloqueio na hora e valendo no servidor."""
import hashlib
import hmac
import time
import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from src import security_alerts
from src.database import get_db


def signed(user_id: str) -> dict[str, str]:
    stamp = str(int(time.time()))
    signature = hmac.new(b"test-backend-auth-secret", f"{user_id}:{stamp}".encode(), hashlib.sha256).hexdigest()
    return {"x-clipgringa-user-id": user_id, "x-clipgringa-ts": stamp, "x-clipgringa-signature": signature}


@pytest.fixture()
async def site(app, db_session, monkeypatch):
    monkeypatch.setattr(security_alerts, "buffer", security_alerts.AlertBuffer())
    await db_session.execute(text('''
        CREATE TABLE IF NOT EXISTS session (
            id VARCHAR(36) PRIMARY KEY, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, token VARCHAR(255) UNIQUE NOT NULL,
            "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL, "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
            "ipAddress" VARCHAR(255), "userAgent" TEXT, "userId" VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE)'''))

    async def add_user(admin=False):
        user_id = str(uuid.uuid4())
        await db_session.execute(text('INSERT INTO users (id, name, email, is_admin, "emailVerified") VALUES (:i, \'Pessoa\', :e, :a, TRUE)'),
                                 {"i": user_id, "e": f"ia-{user_id[:8]}@clipgringa.test", "a": admin})
        await db_session.execute(text('INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId") VALUES (:i, NOW() + interval \'7 days\', :t, NOW(), NOW(), :u)'),
                                 {"i": str(uuid.uuid4()), "t": uuid.uuid4().hex, "u": user_id})
        await db_session.commit()
        return user_id

    async def sessions(user_id):
        return (await db_session.execute(text('SELECT COUNT(*) FROM session WHERE "userId" = :u'), {"u": user_id})).scalar()

    async def same_session():
        yield db_session

    app.dependency_overrides[get_db] = same_session
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as http:
            http.add_user, http.sessions = add_user, sessions  # type: ignore[attr-defined]
            yield http
    finally:
        app.dependency_overrides.pop(get_db, None)
        await db_session.rollback()
        await db_session.execute(text("DELETE FROM security_strikes WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'ia-%@clipgringa.test')"))
        await db_session.execute(text("DELETE FROM users WHERE email LIKE 'ia-%@clipgringa.test'"))
        await db_session.commit()


async def test_agente_de_ia_bloqueia_a_conta_na_hora_e_encerra_a_sessao(site):
    user_id = await site.add_user()
    response = await site.post("/security/report", json={"kind": "ai_agent", "page": "/automacao", "detail": "https://chatgpt.com"}, headers=signed(user_id))
    assert response.json() == {"ok": True, "strikes": 2, "blocked": True, "limit": 2, "acknowledged": False}
    assert await site.sessions(user_id) == 0
    assert (await site.get("/security/status", headers=signed(user_id))).json()["blocked"] is True
    kinds = [event["kind"] for event in security_alerts.buffer.events]
    assert "ai_agent" in kinds and "blocked" in kinds


async def test_arquivo_isca_conta_como_tentativa_e_so_bloqueia_na_segunda(site):
    user_id = await site.add_user()
    first = await site.post("/security/report", json={"kind": "ai_probe", "page": "/llms.txt"}, headers=signed(user_id))
    assert first.json()["strikes"] == 1 and first.json()["blocked"] is False
    assert await site.sessions(user_id) == 1
    second = await site.post("/security/report", json={"kind": "devtools_shortcut", "page": "/"}, headers=signed(user_id))
    assert second.json()["blocked"] is True and await site.sessions(user_id) == 0


async def test_administrador_nunca_e_bloqueado(site):
    admin = await site.add_user(admin=True)
    response = await site.post("/security/report", json={"kind": "ai_agent", "page": "/"}, headers=signed(admin))
    assert response.json()["blocked"] is False and await site.sessions(admin) == 1


async def test_robo_sem_conta_vira_alerta_para_o_administrador(site):
    refused = await site.post("/security/visit", json={"kind": "ai_visit", "ip": "203.0.113.9", "page": "/sign-in"})
    assert refused.status_code == 401  # só o site avisa
    ok = await site.post("/security/visit", json={"kind": "ai_visit", "ip": "203.0.113.9", "page": "/sign-in?x=1", "detail": "ChatGPT-User/1.0"}, headers=signed("site"))
    assert ok.json() == {"ok": True, "blocked": False, "accounts_blocked": 0}
    event = security_alerts.buffer.events[-1]
    assert (event["kind"], event["who"]) == ("ai_visit", "203.0.113.9") and "?x=1" not in event["detail"]
    assert (await site.post("/security/visit", json={"kind": "blocked", "ip": "x"}, headers=signed("site"))).status_code == 400


def test_textos_dos_alertas_novos():
    for kind in ("ai_agent", "ai_probe", "ai_visit", "ai_probe_visit"):
        assert kind in security_alerts.KINDS
    assert set(security_alerts.INSTANT_BLOCK_KINDS) == {"automation", "ai_agent"}



# ---------------------------------------------------------------------------------------------------------------------
# Aviso de atitude suspeita com "Entendido" e bloqueio na segunda vez (pedido do dono em 08/12).
# Primeira ocorrência: a pessoa vê um aviso que só fecha em "Entendido". Segunda: a conta é bloqueada no servidor
# e só o administrador libera.
# ---------------------------------------------------------------------------------------------------------------------


async def report(site, user_id, kind, page="/"):
    response = await site.post("/security/report", json={"kind": kind, "page": page}, headers=signed(user_id))
    assert response.status_code == 200, response.text
    return response.json()


async def past_the_reading_minute(db_session, user_id):
    await db_session.execute(
        text("UPDATE security_strikes SET warned_at = now() - interval '5 minutes', last_at = now() - interval '5 minutes' WHERE user_id = :u"),
        {"u": user_id},
    )
    await db_session.commit()


async def test_primeira_ocorrencia_avisa_e_o_aviso_fica_ate_o_entendido(site, db_session):
    user_id = await site.add_user()

    first = await report(site, user_id, "devtools_shortcut")
    assert first == {"ok": True, "strikes": 1, "blocked": False, "limit": 2, "acknowledged": False}
    # Recarregar a tela não some com o aviso: o servidor continua dizendo que ele não foi confirmado.
    status = (await site.get("/security/status", headers=signed(user_id))).json()
    assert status == {"strikes": 1, "blocked": False, "limit": 2, "acknowledged": False}

    done = (await site.post("/security/ack", headers=signed(user_id))).json()
    assert done == {"ok": True, "strikes": 1, "blocked": False, "limit": 2, "acknowledged": True}
    assert (await site.get("/security/status", headers=signed(user_id))).json()["acknowledged"] is True
    assert await site.sessions(user_id) == 1


async def test_segunda_ocorrencia_bloqueia_a_conta_e_encerra_a_sessao(site, db_session):
    user_id = await site.add_user()
    await report(site, user_id, "devtools_shortcut")
    await site.post("/security/ack", headers=signed(user_id))
    await past_the_reading_minute(db_session, user_id)

    second = await report(site, user_id, "copy_large")

    assert second["strikes"] == 2 and second["blocked"] is True
    assert await site.sessions(user_id) == 0
    assert (await site.get("/security/status", headers=signed(user_id))).json()["blocked"] is True
    kinds = [event["kind"] for event in security_alerts.buffer.drain()]
    assert "blocked" in kinds


async def test_o_que_a_pessoa_faz_enquanto_le_o_aviso_ainda_e_a_mesma_ocorrencia(site, db_session):
    # Ctrl+Shift+I e, dois segundos depois, Ctrl+U: sem a folga a conta era bloqueada antes de o aviso aparecer.
    user_id = await site.add_user()
    await report(site, user_id, "devtools_shortcut")
    again = await report(site, user_id, "view_source")
    assert again["strikes"] == 1 and again["blocked"] is False
    assert await site.sessions(user_id) == 1

    # Passado o minuto, a ocorrência seguinte bloqueia, mesmo que a pessoa não tenha apertado "Entendido".
    await past_the_reading_minute(db_session, user_id)
    assert (await report(site, user_id, "view_source"))["blocked"] is True


async def test_robo_nao_tem_minuto_de_folga(site):
    user_id = await site.add_user()
    await report(site, user_id, "devtools_shortcut")
    assert (await report(site, user_id, "automation"))["blocked"] is True


async def test_botao_direito_so_alerta_e_nao_conta(site):
    user_id = await site.add_user()
    for _ in range(3):
        state = await report(site, user_id, "contextmenu")
    assert state["strikes"] == 0 and state["blocked"] is False and state["acknowledged"] is False


async def test_entendido_sem_aviso_nao_cria_nada(site, db_session):
    user_id = await site.add_user()
    done = (await site.post("/security/ack", headers=signed(user_id))).json()
    assert done == {"ok": True, "strikes": 0, "blocked": False, "limit": 2, "acknowledged": False}
    rows = (await db_session.execute(text("SELECT COUNT(*) FROM security_strikes WHERE user_id = :u"), {"u": user_id})).scalar()
    assert rows == 0


async def test_liberado_pelo_administrador_a_conta_volta_sem_aviso(site, db_session):
    user_id = await site.add_user()
    await report(site, user_id, "devtools_shortcut")
    await past_the_reading_minute(db_session, user_id)
    await report(site, user_id, "paste_code")
    admin_id = await site.add_user(admin=True)

    assert (await site.delete(f"/security/block/{user_id}", headers=signed(admin_id))).status_code == 200

    assert (await site.get("/security/status", headers=signed(user_id))).json() == {"strikes": 0, "blocked": False, "limit": 2, "acknowledged": False}
    # E o ciclo recomeça: a próxima ocorrência é de novo só o aviso.
    assert (await report(site, user_id, "devtools_shortcut"))["blocked"] is False


async def test_administrador_nao_recebe_aviso(site):
    admin_id = await site.add_user(admin=True)
    assert await report(site, admin_id, "devtools_shortcut") == {"ok": True, "strikes": 0, "blocked": False, "limit": 2, "acknowledged": False}


async def test_administrador_ve_as_contas_avisadas_e_bloqueadas_e_libera(site, db_session):
    avisada = await site.add_user()
    bloqueada = await site.add_user()
    limpa = await site.add_user()
    admin_id = await site.add_user(admin=True)
    await report(site, avisada, "devtools_shortcut")
    await report(site, bloqueada, "view_source")
    await past_the_reading_minute(db_session, bloqueada)
    await report(site, bloqueada, "paste_code")

    # Só administrador vê a lista.
    assert (await site.get("/security/account-blocks", headers=signed(avisada))).status_code in (401, 403)
    listed = (await site.get("/security/account-blocks", headers=signed(admin_id))).json()
    by_id = {item["user_id"]: item for item in listed["items"]}
    assert listed["limit"] == 2 and limpa not in by_id
    assert by_id[avisada]["blocked"] is False and by_id[avisada]["strikes"] == 1 and by_id[avisada]["acknowledged"] is False
    assert by_id[avisada]["kind"] == "devtools_shortcut" and by_id[avisada]["email"].endswith("@clipgringa.test")
    assert by_id[bloqueada]["blocked"] is True and by_id[bloqueada]["kind"] == "paste_code"
    # Bloqueadas primeiro: é quem vai chamar no WhatsApp.
    ours = [item["user_id"] for item in listed["items"] if item["user_id"] in (avisada, bloqueada)]
    assert ours == [bloqueada, avisada]

    assert (await site.delete(f"/security/block/{bloqueada}", headers=signed(admin_id))).status_code == 200
    after = {item["user_id"] for item in (await site.get("/security/account-blocks", headers=signed(admin_id))).json()["items"]}
    assert bloqueada not in after and avisada in after
