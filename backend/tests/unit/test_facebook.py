import itertools
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest

from src import facebook
from src.api.routes import facebook as routes
from src.facebook import BR, caption_for, day_slots, plan_times, ramp_per_day, send_post


def test_routes_are_registered():
    paths = {(m, r.path) for r in routes.router.routes for m in r.methods}
    for item in [("GET", "/facebook/overview"), ("POST", "/facebook/accounts/sync"), ("PATCH", "/facebook/accounts/{account_id}"),
                 ("POST", "/facebook/pages"), ("POST", "/facebook/pages/{page_id}/meta"), ("POST", "/facebook/pages/{page_id}/clips"),
                 ("GET", "/facebook/clips"), ("DELETE", "/facebook/posts/{post_id}"), ("POST", "/facebook/publish")]:
        assert item in paths


def test_day_slots_are_stable_varied_and_never_round():
    a = day_slots("page-1", date(2026, 11, 12), 3)
    assert a == day_slots("page-1", date(2026, 11, 12), 3)
    assert a != day_slots("page-2", date(2026, 11, 12), 3)
    assert [s.hour < 12 for s in a] == [True, False, False]
    assert 12 <= a[1].hour < 17 and 18 <= a[2].hour < 22
    assert all(s.minute % 5 for s in a)


def test_plan_times_respects_per_day_gap_and_now():
    now = datetime(2026, 11, 11, 21, 0, tzinfo=BR)
    times = plan_times("p", 3, 7, [], now)
    assert len(times) == 7
    assert times[0] >= now + timedelta(minutes=30)
    per_day = {}
    for t in times:
        per_day[t.date()] = per_day.get(t.date(), 0) + 1
    assert max(per_day.values()) <= 3
    assert all(b - a >= timedelta(minutes=90) for a, b in itertools.pairwise(times))


def test_plan_times_skips_taken_slots():
    now = datetime(2026, 11, 11, 6, 0, tzinfo=BR)
    first = plan_times("p", 2, 2, [], now)
    again = plan_times("p", 2, 2, first, now)
    assert not set(first) & set(again)
    assert again[0].date() > first[-1].date()


def test_caption_uses_hook_and_trims_text():
    cap = caption_for("Why sleep matters", "word " * 100)
    assert cap.startswith("Why sleep matters\n\n")
    assert cap.endswith("…") and len(cap) < 260
    assert caption_for(None, None) == ""


def test_account_age():
    assert routes.account_age(date(2023, 1, 10), date(2026, 3, 9)) == "3 anos e 1 mês"
    assert routes.account_age(date(2026, 11, 1), date(2026, 11, 11)) == "10 dias"
    assert routes.account_age(None) == ""


def test_night_window_puts_the_single_post_late_and_keeps_the_gap():
    one = day_slots("p", date(2026, 11, 16), 1, "noite")
    assert len(one) == 1 and (one[0].hour, one[0].minute) >= (22, 10)
    three = day_slots("p", date(2026, 11, 16), 3, "noite")
    assert three == sorted(three) and three[-1].hour >= 22
    assert all((b - a).total_seconds() >= 90 * 60 for a, b in zip(three, three[1:]))


def test_ramp_starts_with_one_post_a_day_then_grows_to_the_page_rhythm():
    start = date(2026, 11, 16)
    assert [ramp_per_day(3, start + timedelta(days=d), start) for d in range(7)] == [1, 1, 2, 2, 2, 3, 3]
    assert ramp_per_day(1, start + timedelta(days=3), start) == 1  # nunca passa do ritmo da página
    assert ramp_per_day(3, start, None) == 3


def test_fast_ramp_goes_one_two_then_the_page_rhythm():
    start = date(2026, 11, 16)
    assert [ramp_per_day(3, start + timedelta(days=d), start, fast=True) for d in range(4)] == [1, 2, 3, 3]
    now = datetime(2026, 11, 16, 6, 0, tzinfo=BR)
    times = plan_times("p", 3, 9, [], now, ramp_start=start, ramp_fast=True)
    per_day = {}
    for t in times:
        per_day[t.date()] = per_day.get(t.date(), 0) + 1
    assert list(per_day.values()) == [1, 2, 3, 3]


def test_plan_times_follows_the_ramp_day_by_day():
    now = datetime(2026, 11, 16, 6, 0, tzinfo=BR)
    times = plan_times("p", 3, 9, [], now, ramp_start=date(2026, 11, 16))
    per_day = {}
    for t in times:
        per_day[t.date()] = per_day.get(t.date(), 0) + 1
    assert list(per_day.values())[:5] == [1, 1, 2, 2, 2]


def test_parse_date_accepts_brazilian_format():
    assert routes._date("05/02/2021") == date(2021, 2, 5)
    with pytest.raises(routes.HTTPException):
        routes._date("31/02/2021")


@pytest.mark.asyncio
async def test_send_post_schedules_video(tmp_path):
    clip = tmp_path / "c.mp4"
    clip.write_bytes(b"x")
    seen = {}

    def handler(request: httpx.Request):
        seen["url"] = str(request.url)
        seen["body"] = request.content
        return httpx.Response(200, json={"id": "vid1"})

    when = datetime(2026, 11, 12, 12, 0, tzinfo=UTC)
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        out = await send_post(client, page_id="55", token="tok", kind="video", file_path=str(clip), caption="hi", when=when)
    assert out == "vid1"
    assert seen["url"].startswith(facebook.GRAPH_VIDEO) and seen["url"].endswith("/55/videos")
    assert b"scheduled_publish_time" in seen["body"] and str(int(when.timestamp())).encode() in seen["body"]


@pytest.mark.asyncio
async def test_send_post_limits_the_audience_to_the_page_countries():
    seen = {}

    def handler(request):
        seen["body"] = request.content.decode()
        return httpx.Response(200, json={"id": "1_2"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        await send_post(client, page_id="55", token="tok", kind="texto", file_path=None, caption="hi", when=None, countries=["US", "GB"])
        assert "targeting=" in seen["body"] and "geo_locations" in seen["body"] and "GB" in seen["body"]
        await send_post(client, page_id="55", token="tok", kind="texto", file_path=None, caption="hi", when=None)
        assert "targeting" not in seen["body"]


@pytest.mark.asyncio
async def test_send_post_translates_meta_errors(tmp_path):
    def handler(request):
        return httpx.Response(400, json={"error": {"code": 190, "message": "expired"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ValueError, match="Token vencido"):
            await send_post(client, page_id="55", token="t", kind="texto", file_path=None, caption="x", when=None)


@pytest.mark.asyncio
async def test_send_post_missing_file():
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={}))) as client:
        with pytest.raises(ValueError, match="arquivo"):
            await send_post(client, page_id="1", token="t", kind="video", file_path="/nao/existe.mp4", caption="", when=None)


def test_protection_map():
    assert routes.protection_of("manual", "") == "navegador"
    assert routes.protection_of("manual", "br:8000") == "navegador"
    assert routes.protection_of("dolphin", "br:8000") == "antidetect_proxy"
    assert routes.protection_of("adspower", "  ") == "antidetect"
    assert routes.protection_of("multilogin", "") == "antidetect"


def test_meta_state_and_redirect(monkeypatch):
    from src import facebook_meta as meta

    monkeypatch.setenv("APP_SETTINGS_ENCRYPTION_KEY", "test-key-1234567890abcdef")
    st = meta.make_state("u1", now=1000)
    assert meta.check_state(st, "u1", now=1100)
    assert not meta.check_state(st, "u2", now=1100)
    assert not meta.check_state(st, "u1", now=1000 + meta.STATE_TTL + 1)
    assert not meta.check_state("lixo", "u1")
    assert meta.valid_redirect("https://clipgringa.gringatools.com/facebook/meta")
    assert meta.valid_redirect("http://localhost:3107/facebook/meta")
    assert not meta.valid_redirect("http://evil.com/facebook/meta")
    assert not meta.valid_redirect("https://evil.com/outra")
    assert not meta.valid_redirect("https://x.com/facebook/meta?next=1")


@pytest.mark.asyncio
async def test_meta_exchange_gets_long_token_and_pages(monkeypatch):
    from src import facebook_meta as meta

    monkeypatch.setattr(meta, "meta_app", lambda: ("APP", "SECRET"))
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.path + "?" + str(request.url.query, "utf-8") if isinstance(request.url.query, bytes) else request.url.path)
        q = dict(request.url.params)
        if request.url.path.endswith("oauth/access_token") and q.get("code"):
            return httpx.Response(200, json={"access_token": "SHORT"})
        if request.url.path.endswith("oauth/access_token"):
            assert q["fb_exchange_token"] == "SHORT" and q["client_secret"] == "SECRET"
            return httpx.Response(200, json={"access_token": "LONG"})
        if request.url.path.endswith("/me"):
            return httpx.Response(200, json={"id": "9", "name": "Jaah"})
        if request.url.path.endswith("me/accounts"):
            assert q["access_token"] == "LONG"
            if q.get("after"):
                return httpx.Response(200, json={"data": [{"id": "2", "name": "B", "access_token": "T2", "tasks": ["ANALYZE"]}]})
            return httpx.Response(200, json={"data": [{"id": "1", "name": "A", "access_token": "T1", "tasks": ["CREATE_CONTENT"]}],
                                             "paging": {"cursors": {"after": "x"}, "next": "https://graph/next"}})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        got = await meta.exchange("CODE", "https://x.com/facebook/meta", client)
    assert got["token"] == "LONG" and got["user"]["name"] == "Jaah"
    assert [(p["id"], p["can_post"]) for p in got["pages"]] == [("1", True), ("2", False)]

    def bad(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": {"code": 100, "message": "Invalid verification code"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(bad)) as client:
        with pytest.raises(ValueError, match="Invalid verification code"):
            await meta.exchange("CODE", "https://x.com/facebook/meta", client)


@pytest.mark.asyncio
async def test_meta_page_stats_counts_normal_and_video():
    from src import facebook_meta as meta

    def handler(request: httpx.Request) -> httpx.Response:
        path, q = request.url.path, dict(request.url.params)
        if path.endswith("/published_posts"):
            if q.get("after"):
                return httpx.Response(200, json={"data": [{"status_type": "added_video"}]})
            return httpx.Response(200, json={"data": [{"status_type": "added_photos"}, {"status_type": "mobile_status_update"}, {"status_type": "added_video"}, {}],
                                             "paging": {"cursors": {"after": "x"}, "next": "n"}})
        if path.endswith("/scheduled_posts"):
            return httpx.Response(200, json={"data": [{"id": "a"}, {"id": "b"}]})
        if path.endswith("/photos"):
            assert q["type"] == "profile"
            return httpx.Response(200, json={"data": [{"id": "ph"}]})
        return httpx.Response(200, json={"followers_count": 37, "id": "1", "category": "Health", "cover": {"id": "c"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        assert await meta.page_stats("1", "T", client) == {"followers": 37, "normal": 3, "video": 2, "scheduled": 2,
                                                           "has_photo": True, "has_cover": True, "category": "Health", "language": None}


def test_guess_language_from_posts():
    from src.facebook_meta import guess_language

    assert guess_language(["Você sabia que o coração não para? Hoje vamos falar como isso funciona para você."]) == "pt-BR"
    assert guess_language(["Why do you yawn? This is how your brain cools down, and what you can do about it."]) == "en"
    assert guess_language(["oi"]) is None
    assert guess_language([]) is None


def test_match_offer_finds_keyword_as_a_word():
    from src.facebook_meta import match_offer

    offers = [{"keyword": "SONO", "product": "Guia do Sono", "name": "x"}, {"keyword": "água", "product": "", "name": "Oferta água"}]
    assert match_offer("eu quero, sono!", offers) == ("SONO", "Guia do Sono")
    assert match_offer("AGUA por favor", offers) == ("água", "Oferta água")
    assert match_offer("sonolento demais", offers) == ("", "")
    assert match_offer("", offers) == ("", "")


def test_messaging_scope_only_when_enabled(monkeypatch):
    from src import facebook_meta as meta
    from src.config import Config

    monkeypatch.setattr(Config, "_get_runtime_setting", staticmethod(lambda key: ""))
    assert "pages_messaging" not in meta.scopes() and "pages_messaging" not in meta.login_url("1", "https://x.com/facebook/meta", "s")
    monkeypatch.setattr(Config, "_get_runtime_setting", staticmethod(lambda key: "1" if key == "META_MESSAGING" else ""))
    assert meta.scopes()[-1] == "pages_messaging" and "pages_messaging" in meta.login_url("1", "https://x.com/facebook/meta", "s")
    monkeypatch.setattr(Config, "_get_runtime_setting", staticmethod(lambda key: "1" if key == "META_INSIGHTS" else ""))
    assert meta.scopes()[-1] == "read_insights" and "pages_messaging" not in meta.scopes()


@pytest.mark.asyncio
async def test_get_page_profile_reads_the_category_ids():
    """A categoria vem como nome E como lista com ID: só o ID serve para escrever de volta."""
    def handler(request):
        assert "category_list" in str(request.url)
        return httpx.Response(200, json={
            "about": "bio",
            "description": "desc",
            "category": "Product/service",
            "category_list": [{"id": "2200", "name": "Product/service"}, {"id": "2201", "name": "Advertising/Marketing"}],
        })

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        out = await facebook.get_page_profile(client, page_id="55", token="t")
    assert out["category"] == "Product/service"
    assert out["categories"] == [
        {"id": "2200", "name": "Product/service"},
        {"id": "2201", "name": "Advertising/Marketing"},
    ]


@pytest.mark.asyncio
async def test_set_page_category_sends_the_id_list():
    seen = {}

    def handler(request):
        seen["body"] = request.content.decode()
        seen["url"] = str(request.url)
        return httpx.Response(200, json={"success": True})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        await facebook.set_page_category(client, page_id="55", token="tok", category_id="2200")
    assert seen["url"].endswith("/55")
    assert "category_list=" in seen["body"] and "2200" in seen["body"]


@pytest.mark.asyncio
async def test_set_page_category_refuses_a_name_instead_of_an_id():
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={}))) as client:
        with pytest.raises(ValueError, match="número"):
            await facebook.set_page_category(client, page_id="55", token="t", category_id="Product/service")


@pytest.mark.asyncio
async def test_set_page_category_translates_meta_errors():
    def handler(request):
        return httpx.Response(400, json={"error": {"code": 190, "message": "expired"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ValueError, match="Token vencido"):
            await facebook.set_page_category(client, page_id="55", token="t", category_id="2200")
