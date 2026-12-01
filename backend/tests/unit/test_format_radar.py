"""Radar de formatos: a nota de destaque, a leitura da API do YouTube (simulada), a varredura e quem pode ver."""
import hashlib
import hmac
import time
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from src import format_radar as radar
from src.database import get_db

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)


def signed(user_id: str) -> dict[str, str]:
    stamp = str(int(time.time()))
    signature = hmac.new(b"test-backend-auth-secret", f"{user_id}:{stamp}".encode(), hashlib.sha256).hexdigest()
    return {"x-clipgringa-user-id": user_id, "x-clipgringa-ts": stamp, "x-clipgringa-signature": signature}


def video(video_id, channel, views, duration="PT45S", title="Vídeo"):
    return {"id": video_id, "snippet": {"title": title, "channelId": channel, "channelTitle": f"Canal {channel}", "publishedAt": "2026-11-28T10:00:00Z",
                                         "thumbnails": {"high": {"url": f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"}}},
            "statistics": {"viewCount": str(views), "likeCount": "100", "commentCount": "7"}, "contentDetails": {"duration": duration}}


def youtube(videos, channels, calls=None, fail=None):
    """API do YouTube de mentira: search devolve os ids, videos e channels devolvem os números."""
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path.rsplit("/", 1)[-1]
        if calls is not None:
            calls.append((path, dict(request.url.params)))
        if fail:
            return httpx.Response(403, json={"error": {"code": 403, "errors": [{"reason": fail}]}})
        if path == "search":
            return httpx.Response(200, json={"items": [{"id": {"videoId": v["id"]}} for v in videos]})
        if path == "videos":
            return httpx.Response(200, json={"items": videos})
        return httpx.Response(200, json={"items": channels})
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def channel(channel_id, subscribers, hidden=False):
    return {"id": channel_id, "statistics": {"subscriberCount": str(subscribers), "hiddenSubscriberCount": hidden}}


def test_duracao_iso_em_segundos():
    assert radar.parse_duration("PT45S") == 45
    assert radar.parse_duration("PT1M5S") == 65
    assert radar.parse_duration("PT1H2M3S") == 3723
    assert radar.parse_duration("P0D") == 0
    assert radar.parse_duration("lixo") == 0


def test_nota_de_destaque_pede_canal_pequeno_e_video_grande():
    assert radar.ratio(120_000, 4_000) == 30.0
    assert radar.is_find(120_000, 4_000, 45)
    assert not radar.is_find(120_000, 900_000, 45)  # canal grande
    assert not radar.is_find(3_000, 400, 45)  # poucas visualizações
    assert not radar.is_find(12_000, 9_000, 45)  # passou pouco do tamanho do canal
    assert not radar.is_find(120_000, 4_000, 600)  # não é vídeo curto
    assert not radar.is_find(120_000, 0, 45)  # sem inscritos conhecidos


async def test_busca_filtra_e_calcula_a_nota():
    calls = []
    client = youtube(
        [video("aaa", "c1", 150_000), video("bbb", "c2", 150_000), video("ccc", "c3", 500_000), video("ddd", "c1", 90_000, "PT10M")],
        [channel("c1", 5_000), channel("c2", 800_000), channel("c3", 1_000, hidden=True)], calls)
    finds = await radar.search_niche(client, "chave-secreta", {"query": "gta 6", "language": "pt", "region": "BR"}, NOW)
    assert [f["video_id"] for f in finds] == ["aaa"]
    assert finds[0]["ratio"] == 30.0 and finds[0]["subscribers"] == 5_000 and finds[0]["duration_seconds"] == 45
    search = calls[0][1]
    assert calls[0][0] == "search" and search["videoDuration"] == "short" and search["order"] == "viewCount"
    assert search["publishedAfter"] == "2026-11-24T12:00:00Z" and search["regionCode"] == "BR"
    assert [c[0] for c in calls] == ["search", "videos", "channels"]


async def test_erro_da_api_vira_mensagem_sem_a_chave():
    with pytest.raises(radar.RadarError) as error:
        await radar.search_niche(youtube([], [], fail="quotaExceeded"), "chave-secreta", {"query": "gta 6"}, NOW)
    assert "cota" in str(error.value) and "chave-secreta" not in str(error.value)
    with pytest.raises(radar.RadarError) as error:
        await radar.search_niche(youtube([], [], fail="accessNotConfigured"), "chave-secreta", {"query": "gta 6"}, NOW)
    assert "YouTube Data API v3" in str(error.value)
    with pytest.raises(radar.RadarError) as error:
        await radar.search_niche(youtube([], [], fail="CREDENTIALS_MISSING"), "chave-secreta", {"query": "gta 6"}, NOW)
    assert "Chave da API de dados do YouTube" in str(error.value)

    assert "YouTube Data API v3" in str(error.value)


@pytest.fixture()
async def site(app, db_session, monkeypatch):
    await db_session.execute(text("DELETE FROM radar_finds"))
    await db_session.execute(text("DELETE FROM radar_niches"))
    await db_session.execute(text("UPDATE radar_state SET audience = 'admin', last_sweep_at = NULL, last_error = NULL, last_found = 0"))
    await db_session.commit()
    monkeypatch.setattr(radar, "api_key", lambda: "chave-secreta")

    async def add_user(admin=False):
        user_id = str(uuid.uuid4())
        await db_session.execute(text('INSERT INTO users (id, name, email, is_admin, "emailVerified") VALUES (:i, \'Pessoa\', :e, :a, TRUE)'),
                                 {"i": user_id, "e": f"radar-{user_id[:8]}@clipgringa.test", "a": admin})
        await db_session.commit()
        return user_id

    async def override_db():
        yield db_session

    app.dependency_overrides[get_db] = override_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        yield {"http": http, "db": db_session, "add_user": add_user}
    await db_session.execute(text("DELETE FROM radar_finds"))
    await db_session.execute(text("DELETE FROM radar_niches"))
    await db_session.commit()


async def test_varredura_guarda_atualiza_e_apaga_os_antigos(site):
    db = site["db"]
    niche = await radar.add_niche(db, "GTA 6", "gta 6", "pt", "BR")
    await db.execute(text("INSERT INTO radar_finds (video_id, niche_id, views, refreshed_at) VALUES ('velho', :n, 1, :t)"),
                     {"n": niche["id"], "t": NOW - timedelta(days=radar.KEEP_DAYS + 1)})
    await db.commit()
    done = await radar.sweep(db, client=youtube([video("aaa", "c1", 150_000)], [channel("c1", 5_000)]), now=NOW)
    assert done == {"niches": 1, "found": 1, "error": None}
    again = await radar.sweep(db, client=youtube([video("aaa", "c1", 300_000)], [channel("c1", 6_000)]), now=NOW + timedelta(hours=20))
    assert again["found"] == 1
    rows = (await db.execute(text("SELECT video_id, views, ratio FROM radar_finds ORDER BY video_id"))).all()
    assert [(r[0], r[1], r[2]) for r in rows] == [("aaa", 300_000, 50.0)]
    assert not await radar.due(db, NOW + timedelta(hours=21)) and await radar.due(db, NOW + timedelta(hours=41))


async def test_cota_estourada_fica_anotada_para_o_administrador(site):
    db = site["db"]
    await radar.add_niche(db, "GTA 6", "gta 6", "pt", "BR")
    done = await radar.sweep(db, client=youtube([], [], fail="quotaExceeded"), now=NOW)
    assert done["found"] == 0 and "cota" in done["error"]
    assert "cota" in (await radar.state(db))["last_error"]


async def test_nicho_valida_nome_idioma_e_repetido(site):
    db = site["db"]
    await radar.add_niche(db, "  Renda   extra ", "renda extra", "PT", "br")
    with pytest.raises(ValueError, match="Já existe"):
        await radar.add_niche(db, "renda extra", "outra busca", "pt", "BR")
    with pytest.raises(ValueError, match="duas letras"):
        await radar.add_niche(db, "Outro", "busca", "portugues", "BR")
    with pytest.raises(ValueError, match="nome do nicho"):
        await radar.add_niche(db, "", "busca", "pt", "BR")


async def test_membro_so_ve_depois_que_o_administrador_libera(site):
    http, db = site["http"], site["db"]
    admin, member = await site["add_user"](admin=True), await site["add_user"]()
    niche = await radar.add_niche(db, "GTA 6", "gta 6", "pt", "BR")
    await radar.sweep(db, client=youtube([video("aaa", "c1", 150_000, title="Missão secreta")], [channel("c1", 5_000)]), now=NOW)

    status = (await http.get("/radar/status", headers=signed(member))).json()
    assert status["can_view"] is False and "last_error" not in status and "audience" not in status
    assert (await http.get("/radar/finds", headers=signed(member))).status_code == 403
    for call in (http.post("/radar/sweep", headers=signed(member)), http.post("/radar/audience", headers=signed(member), json={"audience": "members"}),
                 http.post("/radar/niches", headers=signed(member), json={"name": "X", "query": "xx"}), http.delete(f"/radar/niches/{niche['id']}", headers=signed(member))):
        assert (await call).status_code == 403

    seen = (await http.get("/radar/finds", headers=signed(admin))).json()
    assert seen["items"][0]["title"] == "Missão secreta" and seen["items"][0]["url"] == "https://www.youtube.com/shorts/aaa"
    assert seen["niches"][0]["finds"] == 1
    assert "chave-secreta" not in (await http.get("/radar/status", headers=signed(admin))).text

    assert (await http.post("/radar/audience", headers=signed(admin), json={"audience": "todo mundo"})).status_code == 400
    assert (await http.post("/radar/audience", headers=signed(admin), json={"audience": "members"})).status_code == 200
    assert (await http.get("/radar/status", headers=signed(member))).json()["can_view"] is True
    assert len((await http.get("/radar/finds", headers=signed(member))).json()["items"]) == 1
    assert (await http.get("/radar/finds", params={"niche": "outro"}, headers=signed(member))).json()["items"] == []


async def test_administrador_mexe_nos_nichos_e_atualizar_respeita_o_intervalo(site):
    http, db = site["http"], site["db"]
    admin = await site["add_user"](admin=True)
    created = await http.post("/radar/niches", headers=signed(admin), json={"name": "Skincare", "query": "skincare routine", "language": "en", "region": "US"})
    assert created.status_code == 200 and created.json()["region"] == "US"
    assert (await http.post("/radar/niches", headers=signed(admin), json={"name": "Skincare", "query": "x y"})).status_code == 400
    await db.execute(text("UPDATE radar_state SET last_sweep_at = NOW(), last_error = NULL"))
    await db.commit()
    assert (await http.post("/radar/sweep", headers=signed(admin))).status_code == 429
    assert (await http.delete(f"/radar/niches/{created.json()['id']}", headers=signed(admin))).status_code == 200
    assert (await http.delete(f"/radar/niches/{created.json()['id']}", headers=signed(admin))).status_code == 404


async def test_sem_chave_o_radar_avisa(site, monkeypatch):
    monkeypatch.setattr(radar, "api_key", lambda: None)
    admin = await site["add_user"](admin=True)
    assert (await site["http"].get("/radar/status", headers=signed(admin))).json()["configured"] is False
    answer = await site["http"].post("/radar/sweep", headers=signed(admin))
    assert answer.status_code == 400 and "Admin, Configurações" in answer.json()["detail"]
