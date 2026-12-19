"""Visitante sem conta que cai na isca dos robôs: o endereço (IP) fica bloqueado no site e na API até o administrador liberar."""
import hashlib
import hmac
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from src import ip_blocks, security_alerts
from src.database import get_db
from src.security_guard import guard

BOT = "45.33.32.156"
OTHER = "45.33.32.157"


def signed(user_id: str, **extra: str) -> dict[str, str]:
    stamp = str(int(time.time()))
    signature = hmac.new(b"test-backend-auth-secret", f"{user_id}:{stamp}".encode(), hashlib.sha256).hexdigest()
    return {"x-clipgringa-user-id": user_id, "x-clipgringa-ts": stamp, "x-clipgringa-signature": signature, **extra}


def test_so_endereco_publico_pode_ser_bloqueado():
    assert ip_blocks.normalize(" 45.33.32.156 ") == BOT
    assert ip_blocks.normalize("::ffff:45.33.32.156") == BOT
    assert ip_blocks.normalize("2606:4700:4700::1111") == "2606:4700:4700::1111"
    for value in ("", "desconhecido", "10.0.0.5", "172.20.0.3", "192.168.1.10", "127.0.0.1", "::1", "0.0.0.0", "45.33.32.156; DROP TABLE"):
        assert ip_blocks.normalize(value) is None, value


@pytest.fixture()
async def site(app, db_session, monkeypatch):
    monkeypatch.setattr(security_alerts, "buffer", security_alerts.AlertBuffer())
    await db_session.execute(text("DELETE FROM blocked_ips"))
    await db_session.execute(text("DELETE FROM account_ips"))
    await db_session.execute(text('''
        CREATE TABLE IF NOT EXISTS session (
            id VARCHAR(36) PRIMARY KEY, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, token VARCHAR(255) UNIQUE NOT NULL,
            "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL, "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
            "ipAddress" VARCHAR(255), "userAgent" TEXT, "userId" VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE)'''))
    await db_session.commit()
    guard.blocked_ips = set()

    async def add_user(admin=False, ip=None, session_ip=None):
        """Cria a conta; `ip` grava o histórico de entrada e `session_ip` deixa uma sessão aberta naquele endereço."""
        user_id = str(uuid.uuid4())
        await db_session.execute(text('INSERT INTO users (id, name, email, is_admin, "emailVerified") VALUES (:i, \'Pessoa\', :e, :a, TRUE)'),
                                 {"i": user_id, "e": f"ip-{user_id[:8]}@clipgringa.test", "a": admin})
        if ip:
            await db_session.execute(text("INSERT INTO account_ips (user_id, ip) VALUES (:u, :ip)"), {"u": user_id, "ip": ip})
        if session_ip:
            await db_session.execute(text('INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userId") VALUES (:i, NOW() + interval \'7 days\', :t, NOW(), NOW(), :ip, :u)'),
                                     {"i": str(uuid.uuid4()), "t": uuid.uuid4().hex, "ip": session_ip, "u": user_id})
        await db_session.commit()
        return user_id

    async def state(user_id):
        blocked = (await db_session.execute(text("SELECT blocked_at IS NOT NULL FROM security_strikes WHERE user_id = :u"), {"u": user_id})).scalar()
        sessions = (await db_session.execute(text('SELECT COUNT(*) FROM session WHERE "userId" = :u'), {"u": user_id})).scalar()
        return bool(blocked), sessions

    async def same_session():
        yield db_session

    app.dependency_overrides[get_db] = same_session
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as http:
            http.add_user, http.db, http.state = add_user, db_session, state  # type: ignore[attr-defined]
            yield http
    finally:
        app.dependency_overrides.pop(get_db, None)
        guard.blocked_ips = set()
        await db_session.rollback()
        await db_session.execute(text("DELETE FROM blocked_ips"))
        await db_session.execute(text("DELETE FROM account_ips"))
        await db_session.execute(text("DELETE FROM security_strikes WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'ip-%@clipgringa.test')"))
        await db_session.execute(text("DELETE FROM users WHERE email LIKE 'ip-%@clipgringa.test'"))
        await db_session.commit()


async def test_o_endereco_do_alerta_do_dono_ja_nasce_bloqueado(app, db_session):
    # A migração de 03/12 bloqueia o endereço que pediu a isca às 07h46.
    await db_session.execute(text("DELETE FROM blocked_ips"))
    await db_session.execute(text(open("src/migrations/sql/20261203_0001_blocked_ips.sql").read().split(";")[1]))
    await db_session.commit()
    row = (await db_session.execute(text("SELECT reason, expires_at > now() + interval '29 days' FROM blocked_ips WHERE ip = '209.101.217.112'"))).first()
    assert row and row[0] == "ai_probe_visit" and row[1] is True
    await db_session.execute(text("DELETE FROM blocked_ips"))
    await db_session.commit()


async def test_isca_sem_conta_bloqueia_o_endereco_e_a_api_passa_a_recusar(site):
    visit = {"kind": "ai_probe_visit", "ip": BOT, "page": "/api/interno/mapa-do-sistema.json?x=1", "detail": "okhttp/4.12.0"}
    assert BOT not in guard.blocked_ips
    first = await site.post("/security/visit", json=visit, headers=signed("site"))
    assert first.json() == {"ok": True, "blocked": True, "accounts_blocked": 0}
    event = security_alerts.buffer.events[-1]
    assert (event["kind"], event["who"]) == ("ip_blocked", BOT) and "okhttp/4.12.0" in event["detail"] and "?x=1" not in event["detail"]

    refused = await site.get("/radar/status", headers={"x-forwarded-for": f"{BOT}, 172.20.0.3", "user-agent": "Mozilla/5.0"})
    assert refused.status_code == 403 and refused.json()["code"] == "ip_blocked" and "administrador" in refused.json()["detail"]
    assert (await site.get("/health", headers={"x-forwarded-for": BOT})).status_code == 200  # o monitor continua vendo o servidor
    assert (await site.get("/radar/status", headers={"x-forwarded-for": OTHER, **signed("site")})).status_code != 403

    await site.post("/security/visit", json=visit, headers=signed("site"))
    row = (await site.db.execute(text("SELECT hits, reason, expires_at FROM blocked_ips WHERE ip = :ip"), {"ip": BOT})).first()
    assert row[0] == 2 and row[1] == "ai_probe_visit"
    assert timedelta(days=29) < row[2] - datetime.now(timezone.utc) <= timedelta(days=30)


async def test_robo_declarado_e_endereco_desconhecido_so_geram_alerta(site):
    assert (await site.post("/security/visit", json={"kind": "ai_visit", "ip": BOT, "page": "/sign-in"}, headers=signed("site"))).json()["blocked"] is False
    assert (await site.post("/security/visit", json={"kind": "ai_probe_visit", "ip": "desconhecido", "page": "/llms.txt"}, headers=signed("site"))).json()["blocked"] is False
    assert (await site.post("/security/visit", json={"kind": "ai_probe_visit", "ip": "172.20.0.3", "page": "/llms.txt"}, headers=signed("site"))).json()["blocked"] is False
    assert (await site.db.execute(text("SELECT COUNT(*) FROM blocked_ips"))).scalar() == 0
    assert [event["kind"] for event in security_alerts.buffer.events] == ["ai_visit", "ai_probe_visit", "ai_probe_visit"]


async def test_o_site_le_a_lista_com_pedido_assinado(site):
    await ip_blocks.block(site.db, BOT, "ai_probe_visit", "isca")
    assert (await site.get("/security/blocked-ips")).status_code in (401, 503)
    assert (await site.get("/security/blocked-ips", headers=signed("site"))).json() == {"ips": [BOT]}


async def test_bloqueio_vence_sozinho_e_a_memoria_acompanha(site):
    old = datetime.now(timezone.utc) - timedelta(days=ip_blocks.BLOCK_DAYS + 1)
    await ip_blocks.block(site.db, BOT, "ai_probe_visit", "antigo", now=old)
    await ip_blocks.block(site.db, OTHER, "ai_probe_visit", "novo")
    assert guard.blocked_ips == {BOT, OTHER}
    assert await ip_blocks.refresh(site.db) == 1
    assert guard.blocked_ips == {OTHER}


async def test_administrador_ve_bloqueia_na_mao_e_libera(site):
    admin, member = await site.add_user(admin=True), await site.add_user()
    await ip_blocks.block(site.db, BOT, "ai_probe_visit", "/llms.txt okhttp/4.12.0")
    for call in (site.get("/security/ip-blocks", headers=signed(member)), site.post("/security/ip-blocks", json={"ip": OTHER}, headers=signed(member)),
                 site.delete(f"/security/ip-blocks/{BOT}", headers=signed(member))):
        assert (await call).status_code == 403

    listed = (await site.get("/security/ip-blocks", headers=signed(admin))).json()
    assert listed["days"] == ip_blocks.BLOCK_DAYS and listed["items"][0]["ip"] == BOT and listed["items"][0]["detail"] == "/llms.txt okhttp/4.12.0"
    assert listed["items"][0]["expires_at"].endswith("+00:00")

    assert (await site.post("/security/ip-blocks", json={"ip": "192.168.0.10"}, headers=signed(admin))).status_code == 400
    mine = await site.post("/security/ip-blocks", json={"ip": OTHER}, headers=signed(admin, **{"x-cg-ip": OTHER}))
    assert mine.status_code == 400 and "próprio acesso" in mine.json()["detail"]
    added = await site.post("/security/ip-blocks", json={"ip": f" {OTHER} ", "note": "veio no alerta"}, headers=signed(admin, **{"x-cg-ip": "45.33.32.1"}))
    assert added.json() == {"ok": True, "ip": OTHER} and OTHER in guard.blocked_ips

    assert (await site.delete(f"/security/ip-blocks/{BOT}", headers=signed(admin))).status_code == 200
    assert BOT not in guard.blocked_ips
    assert (await site.delete(f"/security/ip-blocks/{BOT}", headers=signed(admin))).status_code == 404
    assert (await site.get("/radar/status", headers={"x-forwarded-for": BOT, **signed(admin)})).status_code == 200


BAIT = {"kind": "ai_probe_visit", "ip": BOT, "page": "/api/interno/mapa-do-sistema.json", "detail": "okhttp/4.12.0"}


async def test_a_conta_que_entrou_pelo_endereco_e_bloqueada_junto_e_o_alerta_diz_quem_e(site):
    by_history = await site.add_user(ip=BOT)
    by_session = await site.add_user(session_ip=f"{BOT}, 172.20.0.3")
    stranger = await site.add_user(ip=OTHER, session_ip=OTHER)
    answer = await site.post("/security/visit", json=BAIT, headers=signed("site"))
    assert answer.json() == {"ok": True, "blocked": True, "accounts_blocked": 2}
    assert await site.state(by_history) == (True, 0)
    assert await site.state(by_session) == (True, 0)  # a sessão aberta cai
    assert await site.state(stranger) == (False, 1)
    events = {event["kind"]: event for event in security_alerts.buffer.events}
    assert events["blocked_by_ip"]["detail"] == BOT and events["blocked_by_ip"]["who"].endswith("@clipgringa.test")
    assert "contas neste endereço (bloqueadas)" in events["ip_blocked"]["detail"] and "@clipgringa.test" in events["ip_blocked"]["detail"]


async def test_endereco_dividido_por_muita_gente_nao_bloqueia_conta_nenhuma(site):
    users = [await site.add_user(ip=BOT) for _ in range(ip_blocks.MAX_AUTO_ACCOUNTS + 1)]
    answer = await site.post("/security/visit", json=BAIT, headers=signed("site"))
    assert answer.json() == {"ok": True, "blocked": True, "accounts_blocked": 0}
    assert [await site.state(user) for user in users] == [(False, 0)] * len(users)
    assert "não bloqueadas, confira no Admin" in security_alerts.buffer.events[-1]["detail"]


async def test_endereco_de_administrador_nunca_e_bloqueado(site):
    admin, member = await site.add_user(admin=True, session_ip=BOT), await site.add_user(ip=BOT)
    answer = await site.post("/security/visit", json=BAIT, headers=signed("site"))
    assert answer.json() == {"ok": True, "blocked": False, "accounts_blocked": 0}
    assert BOT not in guard.blocked_ips and (await site.db.execute(text("SELECT COUNT(*) FROM blocked_ips"))).scalar() == 0
    assert await site.state(admin) == (False, 1) and (await site.state(member))[0] is False
    assert security_alerts.buffer.events[-1]["kind"] == "ip_admin"


async def test_admin_ve_as_contas_do_endereco_bloqueia_e_libera_a_conta(site):
    admin, other_admin, member = await site.add_user(admin=True), await site.add_user(admin=True), await site.add_user(ip=BOT, session_ip=BOT)
    await ip_blocks.block(site.db, BOT, "ip_blocked_manual", "na mão")
    item = (await site.get("/security/ip-blocks", headers=signed(admin))).json()["items"][0]
    assert [(a["user_id"], a["blocked"], a["admin"]) for a in item["accounts"]] == [(member, False, False)]
    assert item["accounts"][0]["email"].endswith("@clipgringa.test") and item["accounts"][0]["last_at"]

    assert (await site.post(f"/security/block/{member}", headers=signed(member))).status_code == 403
    assert (await site.post(f"/security/block/{other_admin}", headers=signed(admin))).status_code == 400
    assert (await site.post("/security/block/nao-existe", headers=signed(admin))).status_code == 404
    assert (await site.post(f"/security/block/{member}", headers=signed(admin))).status_code == 200
    assert await site.state(member) == (True, 0)
    assert (await site.get("/security/ip-blocks", headers=signed(admin))).json()["items"][0]["accounts"][0]["blocked"] is True
    assert (await site.delete(f"/security/block/{member}", headers=signed(admin))).status_code == 200
    assert (await site.state(member))[0] is False


async def test_bloqueio_sem_prazo_pedido_pelo_dono_continua_sem_prazo(site):
    # A migração de 03/12 (10h47) deixa os dois endereços do dono sem prazo, mesmo que já estivessem com 30 dias.
    await ip_blocks.block(site.db, "57.141.20.7", "ai_probe_visit", "já estava bloqueado")
    await site.db.execute(text(open("src/migrations/sql/20261203_0003_blocked_ips_permanentes.sql").read()))
    await site.db.commit()
    rows = dict((await site.db.execute(text("SELECT ip, expires_at FROM blocked_ips ORDER BY ip"))).all())
    assert rows == {"209.101.217.112": None, "57.141.20.7": None}
    detail = (await site.db.execute(text("SELECT detail FROM blocked_ips WHERE ip = '57.141.20.7'"))).scalar()
    assert detail == "já estava bloqueado"  # o que já se sabia do endereço não é apagado

    # Nova tentativa do mesmo endereço não devolve o prazo de 30 dias, e o bloqueio não some na limpeza.
    await site.post("/security/visit", json={"kind": "ai_probe_visit", "ip": "57.141.20.7", "page": "/llms.txt"}, headers=signed("site"))
    row = (await site.db.execute(text("SELECT hits, expires_at FROM blocked_ips WHERE ip = '57.141.20.7'"))).first()
    assert row[0] == 2 and row[1] is None
    assert await ip_blocks.refresh(site.db) == 2 and guard.blocked_ips == {"209.101.217.112", "57.141.20.7"}
    refused = await site.get("/radar/status", headers={"x-forwarded-for": "57.141.20.7", "user-agent": "Mozilla/5.0"})
    assert refused.status_code == 403 and refused.json()["code"] == "ip_blocked"


# Pedido do dono em 18/12: além da isca, bloquear quem pede arquivo de invasor ou caça o código, e avisar no Telegram.
@pytest.fixture()
def telegram(monkeypatch):
    """Liga o aviso do dono com envio de mentira e devolve o que seria mandado para o Telegram."""
    from src import owner_alerts

    sent: list[tuple[str, str]] = []

    async def fake_send(key, text, dedupe, **_):
        sent.append((text, dedupe))
        return True

    monkeypatch.setenv("OWNER_ALERT_URL", "https://base.exemplo/functions/v1/clipgringa-alerta")
    monkeypatch.setattr(owner_alerts, "send", fake_send)

    async def read():
        await owner_alerts.drain()
        return list(sent)

    return read


@pytest.mark.parametrize("kind,alert,reason", [
    ("probe_visit", "ip_blocked_probe", "pediu um arquivo que só invasor procura (/.env)"),
    ("source_probe_visit", "ip_blocked_source", "pediu vários arquivos de código do site em menos de 1 minuto (/_next/static/chunks/4.js.map)"),
])
async def test_arquivo_de_invasor_e_caca_ao_codigo_bloqueiam_o_endereco_e_avisam_no_telegram(site, telegram, kind, alert, reason):
    page = "/.env" if kind == "probe_visit" else "/_next/static/chunks/4.js.map"
    answer = await site.post("/security/visit", json={"kind": kind, "ip": BOT, "page": page, "detail": "Chrome/134 Kestrel/1.0"}, headers=signed("site"))
    assert answer.json() == {"ok": True, "blocked": True, "accounts_blocked": 0}
    assert BOT in guard.blocked_ips
    assert (await site.db.execute(text("SELECT reason FROM blocked_ips WHERE ip = :ip"), {"ip": BOT})).scalar() == kind
    assert security_alerts.buffer.events[-1]["kind"] == alert and alert in security_alerts.KINDS

    ((message, dedupe),) = await telegram()
    assert message.splitlines()[0] == "🚫 ClipGringa: endereço bloqueado"
    assert f"Endereço: {BOT}" in message and f"Motivo: {reason}" in message and "Navegador: Chrome/134 Kestrel/1.0" in message
    assert "Nenhuma conta entrou por este endereço" in message
    assert dedupe.startswith(f"cg-ip:{BOT}:")


async def test_arquivo_de_invasor_bloqueia_junto_a_conta_do_endereco_e_o_aviso_diz_o_email(site, telegram):
    member = await site.add_user(ip=BOT, session_ip=BOT)
    answer = await site.post("/security/visit", json={"kind": "probe_visit", "ip": BOT, "page": "/.git/config"}, headers=signed("site"))
    assert answer.json() == {"ok": True, "blocked": True, "accounts_blocked": 1}
    assert await site.state(member) == (True, 0)  # conta bloqueada e sessão encerrada
    ((message, _),) = await telegram()
    assert "Contas que entraram por este endereço:" in message and "@clipgringa.test (conta bloqueada)" in message


async def test_endereco_de_muita_gente_o_aviso_traz_os_emails_e_diz_que_nao_bloqueou_as_contas(site, telegram):
    users = [await site.add_user(ip=BOT) for _ in range(ip_blocks.MAX_AUTO_ACCOUNTS + 1)]
    await site.post("/security/visit", json={"kind": "probe_visit", "ip": BOT, "page": "/.env"}, headers=signed("site"))
    assert [await site.state(user) for user in users] == [(False, 0)] * len(users)
    ((message, _),) = await telegram()
    assert message.count("(conta não bloqueada)") == len(users) and "Para bloquear: Admin, Atividade." in message


async def test_isca_com_conta_ligada_avisa_no_telegram_com_o_email_e_a_conta_bloqueada(site, telegram):
    await site.add_user(ip=BOT)
    await site.post("/security/visit", json=BAIT, headers=signed("site"))
    ((message, _),) = await telegram()
    assert "pediu o arquivo-isca que só robô de IA procura" in message
    assert "@clipgringa.test (conta bloqueada)" in message and "Para bloquear" not in message


async def test_endereco_de_administrador_e_robo_declarado_nao_avisam_bloqueio(site, telegram):
    await site.add_user(admin=True, session_ip=BOT)
    assert (await site.post("/security/visit", json={"kind": "probe_visit", "ip": BOT, "page": "/.env"}, headers=signed("site"))).json()["blocked"] is False
    assert security_alerts.buffer.events[-1]["kind"] == "ip_admin"
    await site.post("/security/visit", json={"kind": "ai_visit", "ip": OTHER, "page": "/sign-in"}, headers=signed("site"))
    assert (await site.post("/security/visit", json={"kind": "outro", "ip": OTHER}, headers=signed("site"))).status_code == 400
    assert await telegram() == []
