"""Webhook de saída: avisa o sistema do membro quando os cortes ficam prontos."""

import pytest
from sqlalchemy import create_engine, text

from src.services.webhook_service import (
    WebhookService,
    build_payload,
    normalize_url,
)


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
        if result.returns_rows:
            self._rows = _Rows(result.fetchall(), list(result.keys()))
        else:
            self._rows = _Rows([], [])

    def mappings(self):
        return self._rows

    def all(self):
        return [tuple(row.values()) for row in self._rows.all()]

    def first(self):
        return self.all()[0] if self._rows.all() else None


class _SqlSession:
    """Sessão de mentira em cima de uma conexão SQLite de verdade."""

    def __init__(self, connection):
        self.connection = connection

    async def execute(self, statement, parameters=None):
        return _Result(self.connection.execute(statement, parameters or {}))

    async def commit(self):
        self.connection.commit()


class _Response:
    def __init__(self, status_code=200):
        self.status_code = status_code


class _Client:
    def __init__(self, status_code=200, boom=False):
        self.calls = []
        self.status_code = status_code
        self.boom = boom

    async def post(self, url, json=None, headers=None):
        if self.boom:
            raise RuntimeError("rede fora")
        self.calls.append((url, json, headers))
        return _Response(self.status_code)


@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    connection = engine.connect()
    connection.execute(text("CREATE TABLE users (id TEXT PRIMARY KEY, webhook_url VARCHAR(500))"))
    connection.execute(text("CREATE TABLE tasks (id TEXT PRIMARY KEY, user_id TEXT)"))
    connection.execute(
        text(
            """
            CREATE TABLE generated_clips (
                id TEXT PRIMARY KEY, task_id TEXT, filename TEXT, start_time TEXT, end_time TEXT,
                duration REAL, text TEXT, virality_score INTEGER, clip_order INTEGER
            )
            """
        )
    )
    connection.execute(text("INSERT INTO users (id, webhook_url) VALUES ('u1', NULL), ('u2', 'https://hook.example/u2')"))
    connection.execute(text("INSERT INTO tasks (id, user_id) VALUES ('t1', 'u1'), ('t2', 'u2')"))
    connection.execute(
        text(
            """
            INSERT INTO generated_clips VALUES
                ('c2', 't2', 'b.mp4', '01:00', '01:30', 30.0, 'segundo trecho', 80, 2),
                ('c1', 't2', 'a.mp4', '00:00', '00:45', 45.0, 'primeiro trecho', 90, 1)
            """
        )
    )
    yield _SqlSession(connection)
    connection.close()


def test_normalize_url():
    assert normalize_url("https://hooks.zapier.com/abc") == "https://hooks.zapier.com/abc"
    assert normalize_url("  http://10.0.0.5:8080/aviso  ") == "http://10.0.0.5:8080/aviso"
    assert normalize_url("") is None
    assert normalize_url(None) is None
    with pytest.raises(ValueError):
        normalize_url("ftp://exemplo.com")
    with pytest.raises(ValueError):
        normalize_url("exemplo.com/sem-protocolo")
    with pytest.raises(ValueError):
        normalize_url("https://exemplo.com/" + "a" * 500)


def test_build_payload_counts_clips():
    payload = build_payload("t1", [{"id": "c1"}])
    assert payload["event"] == "task.completed"
    assert payload["task_id"] == "t1"
    assert payload["clip_count"] == 1


@pytest.mark.asyncio
async def test_set_and_get_url(db):
    service = WebhookService(db)
    assert await service.get_url("u1") is None
    await service.set_url("u1", "https://hook.example/u1")
    assert await service.get_url("u1") == "https://hook.example/u1"
    await service.set_url("u1", None)
    assert await service.get_url("u1") is None


@pytest.mark.asyncio
async def test_task_completed_posts_clips_in_order(db):
    client = _Client()
    service = WebhookService(db, client=client)
    assert await service.send_task_completed("t2") is True

    url, payload, headers = client.calls[0]
    assert url == "https://hook.example/u2"
    assert headers == {"X-ClipGringa-Event": "task.completed"}
    assert [clip["id"] for clip in payload["clips"]] == ["c1", "c2"]
    assert payload["clips"][0]["video_url"] == "/tasks/t2/clips/c1/file"
    assert payload["clips"][0]["text"] == "primeiro trecho"
    assert payload["clips"][0]["virality_score"] == 90
    assert payload["clip_count"] == 2


@pytest.mark.asyncio
async def test_task_without_webhook_does_not_call(db):
    client = _Client()
    assert await WebhookService(db, client=client).send_task_completed("t1") is False
    assert client.calls == []


@pytest.mark.asyncio
async def test_failures_never_raise(db):
    assert await WebhookService(db, client=_Client(status_code=500)).send_task_completed("t2") is False
    assert await WebhookService(db, client=_Client(boom=True)).send_task_completed("t2") is False
    assert await WebhookService(db, client=_Client()).send_task_completed("nao-existe") is False


@pytest.mark.asyncio
async def test_send_test_requires_saved_url(db):
    with pytest.raises(ValueError):
        await WebhookService(db, client=_Client()).send_test("u1")
    client = _Client()
    assert await WebhookService(db, client=client).send_test("u2") is True
    assert client.calls[0][1]["event"] == "webhook.test"
