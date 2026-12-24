"""Relatório mensal, indicação e modo agência rodando sobre SQLite de verdade."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine, text

from src.config import Config
from src.services.agency_service import AgencyService
from src.services.monthly_report_service import MonthlyReportService, month_label
from src.services.referral_service import ReferralService, normalize_referral_code

NOV = datetime(2027, 1, 3, 12, 0, tzinfo=timezone.utc)


class _Rows:
    def __init__(self, rows, keys):
        self._rows = rows
        self._keys = keys

    def all(self):
        return [dict(zip(self._keys, row)) for row in self._rows]

    def first(self):
        rows = self.all()
        return rows[0] if rows else None

    def scalar(self):
        return self._rows[0][0] if self._rows else None


class _BufferedResult:
    """Cópia em memória do resultado, como o SQLAlchemy assíncrono faz em produção."""

    def __init__(self, result):
        if result.returns_rows:
            self._rows = _Rows(result.fetchall(), list(result.keys()))
        else:
            self._rows = _Rows([], [])

    def mappings(self):
        return self._rows

    def all(self):
        return self._rows.all()

    def first(self):
        return self._rows.first()

    def scalar(self):
        return self._rows.scalar()


class _SqlSession:
    def __init__(self, connection):
        self.connection = connection

    async def execute(self, statement, parameters=None):
        return _BufferedResult(self.connection.execute(statement, parameters or {}))

    async def commit(self):
        self.connection.commit()


class _FakeEmail:
    def __init__(self, fail_for=None):
        self.sent = []
        self.fail_for = fail_for

    async def send_email(self, recipient, content):
        if self.fail_for and recipient == self.fail_for:
            raise RuntimeError("smtp fora do ar")
        self.sent.append((recipient, content, None))
        return {"provider": "fake"}


@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    with engine.connect() as connection:
        connection.execute(text("PRAGMA foreign_keys = ON"))
        connection.execute(text(
            "CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, name TEXT, first_name TEXT, "
            "referral_code TEXT, bonus_tasks INTEGER DEFAULT 0, created_at TIMESTAMP)"
        ))
        connection.execute(text(
            "CREATE TABLE tasks (id TEXT PRIMARY KEY, user_id TEXT, status TEXT, created_at TIMESTAMP)"
        ))
        connection.execute(text(
            "CREATE TABLE generated_clips (id TEXT PRIMARY KEY, task_id TEXT, duration REAL, created_at TIMESTAMP)"
        ))
        connection.execute(text(
            "CREATE TABLE fb_posts (id TEXT PRIMARY KEY, user_id TEXT, status TEXT, updated_at TIMESTAMP)"
        ))
        connection.execute(text(
            "CREATE TABLE user_acquisition (user_id TEXT PRIMARY KEY, ref TEXT)"
        ))
        connection.execute(text(
            "CREATE TABLE monthly_reports (user_id TEXT, month TEXT, clips INTEGER, seconds REAL, "
            "posts INTEGER, sent_at TIMESTAMP, PRIMARY KEY (user_id, month))"
        ))
        connection.execute(text(
            "CREATE TABLE referrals (id TEXT PRIMARY KEY, referrer_id TEXT, referred_id TEXT UNIQUE, "
            "code TEXT, status TEXT, reward_tasks INTEGER, created_at TIMESTAMP, completed_at TIMESTAMP)"
        ))
        connection.execute(text(
            "CREATE TABLE agency_links (id TEXT PRIMARY KEY, agency_id TEXT, user_id TEXT, kind TEXT, "
            "role TEXT, label TEXT, created_at TIMESTAMP, UNIQUE (agency_id, user_id))"
        ))
        yield connection
    engine.dispose()


def _add_user(connection, user_id="u1", email="ana@exemplo.com", name="Ana Paula", created_at=None, bonus=0):
    connection.execute(
        text(
            "INSERT INTO users (id, email, name, first_name, referral_code, bonus_tasks, created_at) "
            "VALUES (:id, :email, :name, :first, NULL, :bonus, :created_at)"
        ),
        {
            "id": user_id,
            "email": email,
            "name": name,
            "first": name.split(" ")[0],
            "bonus": bonus,
            "created_at": created_at or datetime(2026, 1, 1, tzinfo=timezone.utc),
        },
    )


def _add_clip(connection, task_id, user_id, duration, created_at):
    connection.execute(
        text("INSERT INTO tasks (id, user_id, status, created_at) VALUES (:id, :u, 'completed', :at)"),
        {"id": task_id, "u": user_id, "at": created_at},
    )
    connection.execute(
        text(
            "INSERT INTO generated_clips (id, task_id, duration, created_at) VALUES (:id, :t, :d, :at)"
        ),
        {"id": f"c-{task_id}-{created_at.isoformat()}", "t": task_id, "d": duration, "at": created_at},
    )


def test_month_label_and_window():
    assert month_label("2026-12") == "dezembro de 2026"
    start, end, month = MonthlyReportService.previous_month_window(datetime(2027, 1, 15, tzinfo=timezone.utc))
    assert (start, end, month) == (
        datetime(2026, 12, 1, tzinfo=timezone.utc),
        datetime(2027, 1, 1, tzinfo=timezone.utc),
        "2026-12",
    )


@pytest.mark.asyncio
async def test_monthly_report_counts_clips_minutes_and_posts(db):
    _add_user(db, "u1", "ana@exemplo.com", "Ana Paula", bonus=0)
    _add_user(db, "u2", "bia@exemplo.com", "Bia Souza")
    _add_user(db, "u3", "caio@exemplo.com", "Caio Lima")
    _add_clip(db, "t1", "u1", 30.0, datetime(2026, 12, 5, tzinfo=timezone.utc))
    _add_clip(db, "t2", "u1", 30.0, datetime(2026, 12, 6, tzinfo=timezone.utc))
    _add_clip(db, "t3", "u2", 60.0, datetime(2026, 11, 30, tzinfo=timezone.utc))  # mês anterior: fora
    db.execute(
        text("INSERT INTO fb_posts (id, user_id, status, updated_at) VALUES ('p1', 'u1', 'publicado', :at)"),
        {"at": datetime(2026, 12, 7, tzinfo=timezone.utc)},
    )
    db.execute(
        text("INSERT INTO fb_posts (id, user_id, status, updated_at) VALUES ('p2', 'u1', 'falhou', :at)"),
        {"at": datetime(2026, 12, 8, tzinfo=timezone.utc)},
    )

    service = MonthlyReportService(_SqlSession(db), config=Config(), email_service=_FakeEmail())
    rows = await service.collect(*MonthlyReportService.previous_month_window(NOV)[:2])

    assert [(r["user_id"], r["clips"], r["minutes"], r["posts"]) for r in rows] == [("u1", 2, 1.0, 1)]

    per_user = await service.collect_for_user("u1", "2026-12")
    assert per_user["clips"] == 2 and per_user["minutes"] == 1.0 and per_user["posts"] == 1
    assert per_user["label"] == "dezembro de 2026"


@pytest.mark.asyncio
async def test_monthly_report_sends_once_and_retries_failures(db):
    _add_user(db, "u1", "ana@exemplo.com", "Ana Paula")
    _add_user(db, "u2", "bia@exemplo.com", "Bia Souza")
    _add_clip(db, "t1", "u1", 30.0, datetime(2026, 12, 5, tzinfo=timezone.utc))
    _add_clip(db, "t2", "u2", 30.0, datetime(2026, 12, 6, tzinfo=timezone.utc))

    email = _FakeEmail(fail_for="bia@exemplo.com")
    service = MonthlyReportService(_SqlSession(db), config=Config(), email_service=email)
    first = await service.send_reports(now=NOV)
    assert first == {"month": "2026-12", "sent": 1, "skipped": 0, "failed": 1}
    sent_to, content, _ = email.sent[0]
    assert sent_to == "ana@exemplo.com"
    assert "2" not in content.subject  # 1 corte no mês
    assert "Ana" in content.text and "dezembro de 2026" in content.text and "1 corte" in content.text

    # Segunda rodada: quem já recebeu não recebe de novo; quem falhou tenta outra vez.
    email.fail_for = None
    second = await service.send_reports(now=NOV)
    assert second["sent"] == 1 and second["skipped"] == 1 and second["failed"] == 0
    assert [to for to, _, _ in email.sent] == ["ana@exemplo.com", "bia@exemplo.com"]

    third = await service.send_reports(now=NOV)
    assert third == {"month": "2026-12", "sent": 0, "skipped": 2, "failed": 0}


@pytest.mark.asyncio
async def test_referral_code_is_stable_and_unique(db):
    _add_user(db, "u1", "ana@exemplo.com", "Ana Paula")
    _add_user(db, "u2", "ana.souza@exemplo.com", "Ana Souza")
    service = ReferralService(_SqlSession(db), config=Config())

    code1 = await service.ensure_code("u1")
    assert code1 == await service.ensure_code("u1")
    code2 = await service.ensure_code("u2")
    assert code1 != code2
    assert normalize_referral_code("  Ana_Paula!! ") == "ana-paula"
    assert normalize_referral_code(None) is None


@pytest.mark.asyncio
async def test_referral_pays_once_when_indicated_user_exports_clip(db):
    _add_user(db, "u1", "ana@exemplo.com", "Ana Paula", created_at=datetime(2026, 11, 1, tzinfo=timezone.utc))
    _add_user(db, "u2", "bia@exemplo.com", "Bia Souza", created_at=datetime(2026, 12, 1, tzinfo=timezone.utc))
    db.execute(text("UPDATE users SET referral_code = 'ana-123' WHERE id = 'u1'"))
    db.execute(text("INSERT INTO user_acquisition (user_id, ref) VALUES ('u2', 'ANA-123')"))

    config = Config()
    service = ReferralService(_SqlSession(db), config=config)
    first = await service.complete_for("u2")
    assert first["rewarded"] is True
    assert first["reward_tasks"] == config.referral_reward_tasks

    row = db.execute(text("SELECT bonus_tasks FROM users WHERE id = 'u1'")).scalar()
    assert row == config.referral_reward_tasks

    again = await service.complete_for("u2")
    assert again["rewarded"] is False and again["reason"] == "already_rewarded"
    assert db.execute(text("SELECT bonus_tasks FROM users WHERE id = 'u1'")).scalar() == config.referral_reward_tasks

    summary = await service.summary("u1")
    assert summary["referred_count"] == 1 and summary["bonus_tasks"] == config.referral_reward_tasks


@pytest.mark.asyncio
async def test_referral_does_not_pay_self_or_unknown_code(db):
    _add_user(db, "u1", "ana@exemplo.com", "Ana Paula")
    db.execute(text("UPDATE users SET referral_code = 'ana-123' WHERE id = 'u1'"))
    db.execute(text("INSERT INTO user_acquisition (user_id, ref) VALUES ('u1', 'ana-123')"))
    db.execute(text("INSERT INTO user_acquisition (user_id, ref) VALUES ('u2', 'nao-existe')"))
    _add_user(db, "u2", "bia@exemplo.com", "Bia Souza")

    service = ReferralService(_SqlSession(db), config=Config())
    assert (await service.complete_for("u1"))["reason"] == "referrer_not_found"
    assert (await service.complete_for("u2"))["reason"] == "referrer_not_found"
    assert (await service.complete_for("u9"))["reason"] == "user_not_found"


@pytest.mark.asyncio
async def test_agency_links_roles_and_month_overview(db):
    _add_user(db, "dono", "agencia@exemplo.com", "Bruno Dono")
    _add_user(db, "editor", "editor@exemplo.com", "Carla Editor")
    _add_user(db, "cliente", "cliente@exemplo.com", "Duda Cliente")
    _add_clip(db, "t1", "cliente", 45.0, datetime(2026, 12, 4, tzinfo=timezone.utc))

    service = AgencyService(_SqlSession(db))
    created = await service.add_link("dono", "cliente@exemplo.com", kind="conta", role="leitor", label="Loja X")
    assert created["kind"] == "conta" and created["role"] == "leitor"
    await service.add_link("dono", "editor@exemplo.com", kind="equipe", role="editor")

    with pytest.raises(ValueError):
        await service.add_link("dono", "ninguem@exemplo.com")
    with pytest.raises(ValueError):
        await service.add_link("dono", "agencia@exemplo.com")
    with pytest.raises(ValueError):
        await service.add_link("dono", "editor@exemplo.com", role="chefe")

    links = await service.links("dono")
    assert {l["user_id"] for l in links} == {"editor", "cliente"}
    assert await service.role_for("dono", "dono") == "dono"
    assert await service.role_for("dono", "editor") == "editor"
    assert await service.role_for("dono", "cliente") == "leitor"
    assert await service.role_for("dono", "ninguem") is None

    overview = await service.overview("dono", now=NOV)
    by_id = {a["user_id"]: a for a in overview["accounts"]}
    assert by_id["cliente"]["clips"] == 1 and by_id["cliente"]["minutes"] == 0.8
    assert overview["totals"]["clips"] == 1

    link = next(l for l in links if l["user_id"] == "editor")
    assert await service.update_link("dono", link["id"], role="leitor") is True
    assert await service.role_for("dono", "editor") == "leitor"
    assert await service.remove_link("dono", link["id"]) is True
    assert await service.remove_link("dono", link["id"]) is False


@pytest.mark.asyncio
async def test_billing_adds_bonus_tasks_from_referrals(db):
    from src.services.billing_service import BillingService

    class _FakeSession:
        async def execute(self, *_args, **_kwargs):
            raise AssertionError("a contagem é trocada no teste")

    _add_user(db, "u1", "ana@exemplo.com", "Ana Paula", bonus=3)
    service = BillingService(_FakeSession(), config=Config())
    service.config.monetization_enabled = True

    async def billing_row(_user_id):
        return {
            "plan": "pro",
            "subscription_status": "active",
            "subscription_provider": "stripe",
            "billing_period_start": datetime(2026, 12, 1, tzinfo=timezone.utc),
            "billing_period_end": datetime(2027, 1, 1, tzinfo=timezone.utc),
            "trial_ends_at": None,
            "cancel_at": None,
            "bonus_tasks": 3,
        }

    async def count_tasks(_user_id, _start, _end):
        return service.config.pro_plan_task_limit

    service._load_user_billing_row = billing_row
    service._count_tasks = count_tasks
    summary = await service.get_usage_summary("u1")
    assert summary["usage_limit"] == service.config.pro_plan_task_limit + 3
    assert summary["bonus_tasks"] == 3
    assert summary["can_create_task"] is True and summary["remaining"] == 3
