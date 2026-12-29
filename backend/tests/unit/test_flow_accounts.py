"""Contas do Flow e do Google: várias por membro e troca quando os créditos zeram."""

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool

from src.services.flow_accounts_service import FlowAccountsService


class _Rows:
    def __init__(self, rows, keys):
        self._rows = rows
        self._keys = keys

    def all(self):
        return [dict(zip(self._keys, row)) for row in self._rows]

    def first(self):
        rows = self.all()
        return rows[0] if rows else None


class _Result:
    def __init__(self, result):
        self._rows = _Rows(result.fetchall() if result.returns_rows else [], list(result.keys()) if result.returns_rows else [])

    def mappings(self):
        return self._rows

    def first(self):
        rows = self._rows.all()
        return rows[0] if rows else None


class _SqlSession:
    def __init__(self, connection):
        self.connection = connection

    async def execute(self, statement, parameters=None):
        return _Result(self.connection.execute(statement, parameters or {}))

    async def commit(self):
        self.connection.commit()


@pytest.fixture
def db():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    connection = engine.connect()
    connection.execute(
        text(
            """
            CREATE TABLE flow_accounts (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                label TEXT NOT NULL DEFAULT '',
                email TEXT NOT NULL DEFAULT '',
                plan TEXT,
                credits INTEGER,
                authuser INTEGER,
                active BOOLEAN NOT NULL DEFAULT 0,
                created_at TEXT,
                checked_at TEXT
            )
            """
        )
    )
    yield _SqlSession(connection)
    connection.close()


@pytest.mark.asyncio
async def test_first_account_becomes_active_and_second_does_not(db):
    service = FlowAccountsService(db)
    first = await service.add_account("u1", "Conta do trabalho", "Trabalho@Exemplo.com")
    second = await service.add_account("u1", "", "")
    assert first["active"] is True and first["email"] == "trabalho@exemplo.com"
    assert second["active"] is False and second["label"] == "Conta do Flow"

    summary = await service.list_accounts("u1")
    assert summary["active_id"] == first["id"]
    assert [row["label"] for row in summary["accounts"]] == ["Conta do trabalho", "Conta do Flow"]
    assert summary["needs_switch"] is False


@pytest.mark.asyncio
async def test_bad_email_is_refused(db):
    with pytest.raises(ValueError):
        await FlowAccountsService(db).add_account("u1", "x", "sem-arroba")


@pytest.mark.asyncio
async def test_status_creates_first_account_for_existing_member(db):
    status = await FlowAccountsService(db).report_status("u2", connected=True, plan="Pro", credits=120)
    assert status["switched"] is False
    summary = await FlowAccountsService(db).list_accounts("u2")
    assert len(summary["accounts"]) == 1
    account = summary["accounts"][0]
    assert account["active"] is True
    assert account["plan"] == "Pro" and account["credits"] == 120
    assert account["checked_at"] is not None


@pytest.mark.asyncio
async def test_zero_credits_switches_to_next_account_with_credits(db):
    service = FlowAccountsService(db)
    a = await service.add_account("u1", "A", "")
    b = await service.add_account("u1", "B", "")
    c = await service.add_account("u1", "C", "")
    # B tem crédito lido e C ainda não foi lida: B passa na frente.
    await service.report_status("u1", connected=True, credits=500, account_id=b["id"])
    await service.set_active("u1", a["id"])
    await service.report_status("u1", connected=True, plan="Plus", credits=40)

    status = await service.report_status("u1", connected=True, credits=0)
    assert status == {"ok": True, "active_id": b["id"], "switched": True}
    summary = await service.list_accounts("u1")
    active = next(row for row in summary["accounts"] if row["active"])
    assert active["id"] == b["id"] and active["credits"] == 500
    assert summary["needs_switch"] is False
    assert c["id"] != summary["active_id"]


@pytest.mark.asyncio
async def test_no_other_account_keeps_active_and_flags_switch(db):
    service = FlowAccountsService(db)
    a = await service.add_account("u1", "A", "")
    await service.report_status("u1", connected=True, credits=0)
    summary = await service.list_accounts("u1")
    assert summary["active_id"] == a["id"]
    assert summary["needs_switch"] is False


@pytest.mark.asyncio
async def test_all_exhausted_keeps_current(db):
    service = FlowAccountsService(db)
    a = await service.add_account("u1", "A", "")
    b = await service.add_account("u1", "B", "")
    await service.report_status("u1", connected=True, credits=0, account_id=b["id"])
    await service.report_status("u1", connected=True, credits=0, account_id=a["id"])
    # a zerou; b também está zerada -> ninguém para quem passar.
    status = await service.report_status("u1", connected=True, credits=0)
    assert status["active_id"] == a["id"] and status["switched"] is False
    assert (await service.list_accounts("u1"))["needs_switch"] is True


@pytest.mark.asyncio
async def test_activate_and_remove_accounts(db):
    service = FlowAccountsService(db)
    a = await service.add_account("u1", "A", "")
    b = await service.add_account("u1", "B", "")
    assert await service.set_active("u1", b["id"]) is True
    assert (await service.list_accounts("u1"))["active_id"] == b["id"]
    assert await service.set_active("u1", "nao-existe") is False

    # Remover a ativa promove a outra.
    assert await service.remove_account("u1", b["id"]) is True
    summary = await service.list_accounts("u1")
    assert summary["active_id"] == a["id"]
    assert [row["id"] for row in summary["accounts"]] == [a["id"]]
    assert await service.remove_account("u1", b["id"]) is False


@pytest.mark.asyncio
async def test_status_for_specific_account_does_not_touch_active(db):
    service = FlowAccountsService(db)
    a = await service.add_account("u1", "A", "")
    b = await service.add_account("u1", "B", "")
    status = await service.report_status("u1", connected=True, credits=77, account_id=b["id"])
    # Ao escolher B, B vira a ativa e recebe a leitura.
    assert status["active_id"] == b["id"]
    summary = await service.list_accounts("u1")
    by_id = {row["id"]: row for row in summary["accounts"]}
    assert by_id[b["id"]]["credits"] == 77
    assert by_id[a["id"]]["credits"] is None


# ---------------------------------------------------------------------------
# Teste pela rota de verdade (HTTP): /flow/status troca a conta e /flow/accounts reflete
# ---------------------------------------------------------------------------

from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.api.routes import integrations as integrations_routes
from src.database import get_db


@pytest.fixture
def client(db, monkeypatch):
    # O SQL da rota legada usa now() e ON CONFLICT, que o Postgres tem e o SQLite não.
    db.connection.connection.driver_connection.create_function(
        "now", 0, lambda: datetime.now(timezone.utc).isoformat(sep=" ")
    )
    db.connection.execute(
        text(
            """
            CREATE TABLE flow_connection (
                user_id TEXT PRIMARY KEY,
                connected BOOLEAN NOT NULL DEFAULT 0,
                plan TEXT,
                credits INTEGER,
                connected_since TEXT,
                disconnected_at TEXT,
                checked_at TEXT
            )
            """
        )
    )
    app = FastAPI()
    app.include_router(integrations_routes.flow_router)

    async def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    monkeypatch.setattr(integrations_routes, "get_authenticated_user_id", lambda request, _cfg: request.headers["x-user"])
    monkeypatch.setattr(integrations_routes, "get_config", lambda: None)
    return TestClient(app)


def test_http_status_switches_account_when_credits_hit_zero(client):
    headers = {"x-user": "u-http"}
    assert client.post("/flow/status", json={"connected": True, "plan": "Pro", "credits": 50}, headers=headers).json() == {
        "ok": True,
        "active_id": client.get("/flow/accounts", headers=headers).json()["active_id"],
        "switched": False,
    }
    first = client.get("/flow/accounts", headers=headers).json()
    assert len(first["accounts"]) == 1
    assert first["accounts"][0]["plan"] == "Pro" and first["accounts"][0]["credits"] == 50

    created = client.post("/flow/accounts", json={"label": "Conta B", "email": "b@gmail.com"}, headers=headers)
    assert created.status_code == 200
    second_id = created.json()["id"]
    # A conta B ainda não foi lida; a ativa continua sendo a primeira.
    assert client.get("/flow/accounts", headers=headers).json()["active_id"] == first["active_id"]

    switched = client.post("/flow/status", json={"connected": True, "credits": 0}, headers=headers).json()
    assert switched == {"ok": True, "active_id": second_id, "switched": True}
    after = client.get("/flow/accounts", headers=headers).json()
    assert after["active_id"] == second_id
    assert after["needs_switch"] is False

    # O próximo aviso já cai na conta B.
    assert client.post("/flow/status", json={"connected": True, "plan": "Ultra", "credits": 900}, headers=headers).json() == {
        "ok": True,
        "active_id": second_id,
        "switched": False,
    }
    listed = {row["id"]: row for row in client.get("/flow/accounts", headers=headers).json()["accounts"]}
    assert listed[second_id]["plan"] == "Ultra" and listed[second_id]["credits"] == 900
    assert listed[first["active_id"]]["credits"] == 0

    # Voltar para a primeira e remover a ativa promove a outra.
    assert client.patch(f"/flow/accounts/{first['active_id']}", json={"active": True}, headers=headers).status_code == 200
    removed = client.delete(f"/flow/accounts/{first['active_id']}", headers=headers)
    assert removed.status_code == 200 and removed.json()["active_id"] == second_id
    assert client.delete(f"/flow/accounts/{first['active_id']}", headers=headers).status_code == 404


def test_http_add_account_with_bad_email_is_400(client):
    response = client.post("/flow/accounts", json={"label": "X", "email": "sem-arroba"}, headers={"x-user": "u-http2"})
    assert response.status_code == 400
    assert response.json()["detail"] == "E-mail inválido"


@pytest.mark.asyncio
async def test_authuser_is_saved_checked_and_cleared(db):
    service = FlowAccountsService(db)
    a = await service.add_account("u1", "Pessoal", "a@gmail.com", 0)
    assert a["authuser"] == 0
    b = await service.add_account("u1", "Trabalho", "b@gmail.com", "2")
    assert b["authuser"] == 2
    listed = {row["id"]: row for row in (await service.list_accounts("u1"))["accounts"]}
    assert listed[a["id"]]["authuser"] == 0 and listed[b["id"]]["authuser"] == 2

    assert await service.set_authuser("u1", a["id"], "1") is True
    assert await service.set_authuser("u1", a["id"], None) is True
    listed = {row["id"]: row for row in (await service.list_accounts("u1"))["accounts"]}
    assert listed[a["id"]]["authuser"] is None
    assert await service.set_authuser("u1", "nao-existe", 1) is False
    with pytest.raises(ValueError):
        await service.set_authuser("u1", a["id"], 10)
    with pytest.raises(ValueError):
        await service.add_account("u1", "X", "", "abc")


def test_http_authuser_can_be_added_and_patched(client):
    headers = {"x-user": "u-auth"}
    created = client.post("/flow/accounts", json={"label": "Trabalho", "authuser": 1}, headers=headers)
    assert created.status_code == 200 and created.json()["authuser"] == 1
    account_id = created.json()["id"]

    patched = client.patch(f"/flow/accounts/{account_id}", json={"authuser": 3}, headers=headers)
    assert patched.status_code == 200
    assert patched.json()["accounts"][0]["authuser"] == 3

    cleared = client.patch(f"/flow/accounts/{account_id}", json={"authuser": None}, headers=headers)
    assert cleared.status_code == 200 and cleared.json()["accounts"][0]["authuser"] is None

    assert client.patch(f"/flow/accounts/{account_id}", json={"authuser": 12}, headers=headers).status_code == 422
    assert client.patch(f"/flow/accounts/{account_id}", json={}, headers=headers).status_code == 400

@pytest.mark.asyncio
async def test_email_from_flow_puts_reading_on_the_right_account_and_stops_the_cascade(db):
    service = FlowAccountsService(db)
    a = await service.add_account("u1", "A", "conta.a@exemplo.com")
    b = await service.add_account("u1", "B", "conta.b@exemplo.com")
    c = await service.add_account("u1", "C", "conta.c@exemplo.com")

    # Flow aberto na conta A, que acabou: a leitura zera A e passa a vez para B.
    status = await service.report_status("u1", connected=True, credits=0, account_email="Conta.A@Exemplo.com")
    assert status == {"ok": True, "active_id": b["id"], "switched": True}

    # O navegador ainda está na conta A: nova leitura zerada não pode zerar B nem girar de novo.
    status = await service.report_status("u1", connected=True, credits=0, account_email="conta.a@exemplo.com")
    assert status == {"ok": True, "active_id": b["id"], "switched": False}
    rows = {row["label"]: row for row in (await service.list_accounts("u1"))["accounts"]}
    assert rows["A"]["credits"] == 0 and rows["B"]["credits"] is None and rows["C"]["credits"] is None
    assert rows["B"]["active"] is True

    # O membro troca para a conta B no Flow: a leitura com créditos registra o saldo de B.
    status = await service.report_status("u1", connected=True, credits=120, account_email="conta.b@exemplo.com")
    assert status == {"ok": True, "active_id": b["id"], "switched": False}
    rows = {row["label"]: row for row in (await service.list_accounts("u1"))["accounts"]}
    assert rows["B"]["credits"] == 120

    # B zera com o Flow nela: passa para C.
    status = await service.report_status("u1", connected=True, credits=0, account_email="conta.b@exemplo.com")
    assert status == {"ok": True, "active_id": c["id"], "switched": True}


@pytest.mark.asyncio
async def test_email_de_conta_desconhecida_cai_na_ativa(db):
    service = FlowAccountsService(db)
    await service.add_account("u1", "A", "conta.a@exemplo.com")
    status = await service.report_status("u1", connected=True, credits=7, account_email="outra@gmail.com")
    assert status["switched"] is False
    summary = await service.list_accounts("u1")
    assert summary["accounts"][0]["credits"] == 7
