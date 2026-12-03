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
    await db_session.commit()
    guard.blocked_ips = set()

    async def add_user(admin=False):
        user_id = str(uuid.uuid4())
        await db_session.execute(text('INSERT INTO users (id, name, email, is_admin, "emailVerified") VALUES (:i, \'Pessoa\', :e, :a, TRUE)'),
                                 {"i": user_id, "e": f"ip-{user_id[:8]}@clipgringa.test", "a": admin})
        await db_session.commit()
        return user_id

    async def same_session():
        yield db_session

    app.dependency_overrides[get_db] = same_session
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as http:
            http.add_user, http.db = add_user, db_session  # type: ignore[attr-defined]
            yield http
    finally:
        app.dependency_overrides.pop(get_db, None)
        guard.blocked_ips = set()
        await db_session.rollback()
        await db_session.execute(text("DELETE FROM blocked_ips"))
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
    assert first.json() == {"ok": True, "blocked": True}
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
