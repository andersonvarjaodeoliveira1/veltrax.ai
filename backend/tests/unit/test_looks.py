"""Looks com IA (teste, 20/12): vitrine de produtos, envios ao Flow e galeria. Só o administrador até ele liberar aos membros."""
import io
import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from src.api.routes import looks
from src.database import get_db
from tests.unit.test_ip_blocks import signed


def photo(color=(200, 30, 60), size=(900, 1600)) -> bytes:
    import cv2
    import numpy as np

    image = np.zeros((size[1], size[0], 3), dtype=np.uint8)
    image[:] = color
    ok, buffer = cv2.imencode(".png", image)
    assert ok
    return buffer.tobytes()


@pytest.fixture()
async def site(app, db_session, monkeypatch, tmp_path):
    monkeypatch.setattr(looks, "_root", lambda: tmp_path / "looks")
    created: list[str] = []

    async def add_user(admin: bool) -> str:
        user_id = str(uuid.uuid4())
        await db_session.execute(text('INSERT INTO users (id, name, email, "emailVerified", is_admin) VALUES (:i, \'Pessoa\', :e, TRUE, :a)'),
                                 {"i": user_id, "e": f"look-{user_id[:8]}@clipgringa.test", "a": admin})
        await db_session.commit()
        created.append(user_id)
        return user_id

    async def add_result(user_id: str, package: str, file: str) -> str:
        video_id = str(uuid.uuid4())
        await db_session.execute(text("INSERT INTO flow_videos (id, user_id, package, file, path, size) VALUES (:i, :u, :p, :f, '/tmp/nada', 2048)"),
                                 {"i": video_id, "u": user_id, "p": package, "f": file})
        await db_session.commit()
        return video_id

    async def same_session():
        yield db_session

    app.dependency_overrides[get_db] = same_session
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as http:
            http.add_user, http.add_result, http.root = add_user, add_result, tmp_path / "looks"  # type: ignore[attr-defined]
            yield http
    finally:
        app.dependency_overrides.pop(get_db, None)
        await db_session.rollback()
        await db_session.execute(text("UPDATE looks_state SET audience = 'admin' WHERE id = 1"))
        for user_id in created:
            for table in ("flow_videos", "look_runs", "look_products", "look_post_flows"):
                await db_session.execute(text(f"DELETE FROM {table} WHERE user_id = :u"), {"u": user_id})
            await db_session.execute(text("DELETE FROM users WHERE id = :u"), {"u": user_id})
        await db_session.commit()


async def add(site, user_id, **fields):
    data = {"name": "Conjunto rosa", "code": "1729384756", "link": "https://shop.tiktok.com/p/1", "influencer": "Camila", "look": "pink two-piece set", **fields}
    return await site.post("/looks/products", headers=signed(user_id), data=data, files={"image": ("foto.png", io.BytesIO(photo()), "image/png")})


async def test_em_teste_so_o_administrador_usa(site):
    member = await site.add_user(admin=False)
    for call in (site.get("/looks/products", headers=signed(member)), add(site, member), site.get("/looks/gallery", headers=signed(member)),
                 site.post("/looks/runs", headers=signed(member), json={"product_id": str(uuid.uuid4()), "poses": ["Giro"]})):
        response = await call
        assert response.status_code == 403 and "só o administrador" in response.json()["detail"]
    assert (await site.get("/looks/products")).status_code == 401
    # O membro pergunta se pode ver e recebe só o sim ou não, sem saber para quem está liberado.
    assert (await site.get("/looks/status", headers=signed(member))).json() == {"can_view": False, "admin": False, "open": False}
    assert (await site.get("/looks/status")).status_code == 401


async def test_o_administrador_libera_para_os_membros_e_fecha_de_novo(site, monkeypatch):
    admin, member = await site.add_user(admin=True), await site.add_user(admin=False)
    assert (await site.get("/looks/status", headers=signed(admin))).json() == {"can_view": True, "admin": True, "open": False, "audience": "admin"}
    refused = await site.post("/looks/audience", headers=signed(member), json={"audience": "members"})
    assert refused.status_code == 403 and "Só o administrador" in refused.json()["detail"]
    assert (await site.post("/looks/audience", headers=signed(admin), json={"audience": "todos"})).status_code == 400
    assert (await site.post("/looks/audience", headers=signed(admin), json={"audience": "members"})).json() == {"ok": True, "audience": "members"}

    assert (await site.get("/looks/status", headers=signed(member))).json() == {"can_view": True, "admin": False, "open": True}
    monkeypatch.setattr(looks, "MEMBER_MAX_PRODUCTS", 1)
    product = (await add(site, member)).json()["product"]
    listed = (await site.get("/looks/products", headers=signed(member))).json()
    assert [item["id"] for item in listed["products"]] == [product["id"]] and listed["limit"] == 1
    full = await add(site, member)
    assert full.status_code == 413 and "limite de 1 produtos" in full.json()["detail"]  # a vitrine do membro é menor
    assert (await site.get("/looks/products", headers=signed(admin))).json() == {"products": [], "limit": looks.MAX_PRODUCTS}  # cada conta vê só a sua
    run = await site.post("/looks/runs", headers=signed(member), json={"product_id": product["id"], "poses": ["Giro"]})
    assert run.status_code == 200

    # Fechar de novo tira o acesso do membro na hora, sem apagar o que ele guardou.
    assert (await site.post("/looks/audience", headers=signed(admin), json={"audience": "admin"})).json()["audience"] == "admin"
    assert (await site.get("/looks/products", headers=signed(member))).status_code == 403
    assert (await site.get(f"/looks/products/{product['id']}/image", headers=signed(member))).status_code == 403


async def test_vitrine_guarda_a_foto_regravada_e_os_dados_do_produto(site):
    admin = await site.add_user(admin=True)
    created = await add(site, admin)
    assert created.status_code == 200
    product = created.json()["product"]
    assert product["name"] == "Conjunto rosa" and product["code"] == "1729384756" and product["influencer"] == "Camila"

    image = await site.get(f"/looks/products/{product['id']}/image", headers=signed(admin))
    assert image.status_code == 200 and image.headers["content-type"] == "image/jpeg"
    assert image.content[:3] == b"\xff\xd8\xff"  # o PNG enviado foi regravado como JPEG
    import cv2
    import numpy as np

    height, width = cv2.imdecode(np.frombuffer(image.content, np.uint8), cv2.IMREAD_COLOR).shape[:2]
    assert max(height, width) == 1280  # reduzido para caber como referência

    listed = (await site.get("/looks/products", headers=signed(admin))).json()
    assert [item["id"] for item in listed["products"]] == [product["id"]] and listed["limit"] == looks.MAX_PRODUCTS

    changed = await site.put(f"/looks/products/{product['id']}", headers=signed(admin), json={"name": "  Conjunto   rosa floral ", "link": "javascript:alert(1)"})
    assert changed.json()["product"]["name"] == "Conjunto rosa floral" and changed.json()["product"]["link"] == ""
    assert changed.json()["product"]["code"] == "1729384756"  # o que não veio continua igual

    assert (await site.delete(f"/looks/products/{product['id']}", headers=signed(admin))).json() == {"ok": True}
    assert (await site.get("/looks/products", headers=signed(admin))).json()["products"] == []
    assert (await site.get(f"/looks/products/{product['id']}/image", headers=signed(admin))).status_code == 404
    assert not list((site.root / admin).glob("*.jpg"))


async def test_vitrine_recusa_sem_foto_arquivo_que_nao_e_foto_e_acima_do_limite(site, monkeypatch):
    admin = await site.add_user(admin=True)
    assert (await site.post("/looks/products", headers=signed(admin), data={"name": "Sem foto"})).status_code == 400
    broken = await site.post("/looks/products", headers=signed(admin), data={"name": "Texto"}, files={"image": ("a.jpg", io.BytesIO(b"isto nao e foto"), "image/jpeg")})
    assert broken.status_code == 400 and "PNG, JPG ou WebP" in broken.json()["detail"]
    monkeypatch.setattr(looks, "MAX_PRODUCTS", 1)
    assert (await add(site, admin)).status_code == 200
    full = await add(site, admin)
    assert full.status_code == 413 and "limite de 1 produtos" in full.json()["detail"]


async def test_foto_solta_no_fluxo_entra_sem_nome_e_o_servidor_numera(site):
    admin = await site.add_user(admin=True)
    first = await add(site, admin, name="", code="", link="", influencer="", look="")
    assert first.status_code == 200 and first.json()["product"]["name"] == "Produto 1"
    assert (await add(site, admin, name="   ")).json()["product"]["name"] == "Produto 2"
    assert (await add(site, admin, name="Vestido vermelho")).json()["product"]["name"] == "Vestido vermelho"
    # A descrição lida pela IA chega depois, sem mexer no resto.
    product = first.json()["product"]
    updated = await site.put(f"/looks/products/{product['id']}", headers=signed(admin), json={"look": "red crop top and white shorts"})
    assert updated.status_code == 200 and updated.json()["product"]["look"] == "red crop top and white shorts" and updated.json()["product"]["name"] == "Produto 1"


async def test_cada_administrador_so_ve_a_propria_vitrine(site):
    first, second = await site.add_user(admin=True), await site.add_user(admin=True)
    product = (await add(site, first)).json()["product"]
    assert (await site.get("/looks/products", headers=signed(second))).json()["products"] == []
    for call in (site.get(f"/looks/products/{product['id']}/image", headers=signed(second)), site.delete(f"/looks/products/{product['id']}", headers=signed(second)),
                 site.post("/looks/runs", headers=signed(second), json={"product_id": product["id"], "poses": ["Giro"]})):
        assert (await call).status_code == 404
    assert (await site.get("/looks/products/nao-e-um-id/image", headers=signed(first))).status_code == 404


async def test_envio_ao_flow_liga_os_resultados_ao_produto_e_a_galeria_marca_postado_e_aprovado(site):
    admin = await site.add_user(admin=True)
    product = (await add(site, admin, name="Vestido/vermelho\\curto")).json()["product"]
    assert (await site.post("/looks/runs", headers=signed(admin), json={"product_id": product["id"], "poses": []})).status_code == 400
    run = (await site.post("/looks/runs", headers=signed(admin), json={"product_id": product["id"], "influencer": "Camila", "poses": ["Giro completo", "Selfie no espelho"]})).json()
    # O nome do pacote já sai do jeito que o envio do Flow grava (sem barra), senão o resultado não voltaria ligado ao produto.
    assert run["package"] == f"Look {run['id'][:8]} Vestidovermelhocurto com Camila"

    video = await site.add_result(admin, run["package"], "Video01_Cena01.mp4")
    still = await site.add_result(admin, run["package"], "Video01_Cena01.jpg")
    await site.add_result(admin, "Outro pacote do multiplicador", "Video01_Cena01.mp4")  # não é desta tela

    items = (await site.get("/looks/gallery", headers=signed(admin))).json()["items"]
    assert {item["id"] for item in items} == {video, still}
    by_id = {item["id"]: item for item in items}
    assert by_id[video]["kind"] == "video" and by_id[still]["kind"] == "image"
    assert by_id[video]["posted"] is False and by_id[video]["review"] == "" and by_id[video]["influencer"] == "Camila"
    assert by_id[video]["product"] == {"id": product["id"], "name": "Vestido/vermelho\\curto", "code": "1729384756", "has_image": True}

    assert (await site.post(f"/looks/gallery/{video}", headers=signed(admin), json={"posted": True, "review": "approved"})).json() == {"ok": True}
    assert (await site.post(f"/looks/gallery/{still}", headers=signed(admin), json={"review": "rejected"})).json() == {"ok": True}
    assert (await site.post(f"/looks/gallery/{video}", headers=signed(admin), json={"review": "talvez"})).status_code == 400
    by_id = {item["id"]: item for item in (await site.get("/looks/gallery", headers=signed(admin))).json()["items"]}
    assert (by_id[video]["posted"], by_id[video]["review"]) == (True, "approved")
    assert (by_id[still]["posted"], by_id[still]["review"]) == (False, "rejected")
    await site.post(f"/looks/gallery/{video}", headers=signed(admin), json={"posted": False})
    by_id = {item["id"]: item for item in (await site.get("/looks/gallery", headers=signed(admin))).json()["items"]}
    assert (by_id[video]["posted"], by_id[video]["review"]) == (False, "approved")

    # Produto apagado: o resultado continua na galeria, sem a foto do produto.
    await site.delete(f"/looks/products/{product['id']}", headers=signed(admin))
    gone = (await site.get("/looks/gallery", headers=signed(admin))).json()["items"][0]["product"]
    assert gone["has_image"] is False and gone["name"] == "Vestido/vermelho\\curto"


async def test_resultado_de_outra_conta_ou_de_outra_tela_nao_pode_ser_marcado(site):
    admin, other = await site.add_user(admin=True), await site.add_user(admin=True)
    product = (await add(site, admin)).json()["product"]
    run = (await site.post("/looks/runs", headers=signed(admin), json={"product_id": product["id"], "poses": ["Giro"]})).json()
    mine = await site.add_result(admin, run["package"], "a.mp4")
    loose = await site.add_result(admin, "Pacote do multiplicador", "b.mp4")
    assert (await site.post(f"/looks/gallery/{mine}", headers=signed(other), json={"posted": True})).status_code == 404
    assert (await site.post(f"/looks/gallery/{loose}", headers=signed(admin), json={"posted": True})).status_code == 404
    assert (await site.post("/looks/gallery/nao-e-id", headers=signed(admin), json={"posted": True})).status_code == 404


def tiny_video(path, seconds=4):
    """Um vídeo de verdade, curto, com som, para o corte."""
    import subprocess

    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=duration={seconds}:size=180x320:rate=24", "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
                    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(path)], check=True)
    return path


async def look_result(site, admin, db_session, tmp_path, monkeypatch, file="Look_abc_V1.mp4"):
    """Um produto, um envio e um vídeo de verdade guardado como resultado desse envio."""
    monkeypatch.setattr(looks, "_videos_root", lambda: tmp_path / "flow_videos")
    product = (await add(site, admin)).json()["product"]
    run = (await site.post("/looks/runs", headers=signed(admin), json={"product_id": product["id"], "influencer": "Lari", "poses": ["giro"]})).json()
    video_id = await site.add_result(admin, run["package"], file)
    path = tiny_video(tmp_path / f"{video_id}.mp4")
    await db_session.execute(text("UPDATE flow_videos SET path = :p, size = :s WHERE id = :i"), {"p": str(path), "s": path.stat().st_size, "i": video_id})
    await db_session.commit()
    return product, run, video_id, path


async def test_corte_grava_so_os_pedacos_que_ficaram_como_um_resultado_novo(site, db_session, tmp_path, monkeypatch):
    from src.media.ffmpeg import ffprobe_duration

    admin = await site.add_user(admin=True)
    _, _, video_id, path = await look_result(site, admin, db_session, tmp_path, monkeypatch)

    cut = await site.post(f"/looks/gallery/{video_id}/cut", headers=signed(admin), json={"keep": [[0, 1.0], [2.5, 4.0]]})
    assert cut.status_code == 200, cut.text
    assert cut.json()["file"] == "Look_abc_V1_corte.mp4" and cut.json()["replaced"] is False
    assert abs(cut.json()["seconds"] - 2.5) < 0.05

    items = {item["id"]: item for item in (await site.get("/looks/gallery", headers=signed(admin))).json()["items"]}
    assert set(items) == {video_id, cut.json()["id"]}, "o original continua na galeria, ao lado do corte"
    assert items[cut.json()["id"]]["cut"] is True and items[video_id]["cut"] is False
    assert items[cut.json()["id"]]["product"]["name"] == "Conjunto rosa", "o corte continua ligado ao produto"
    new_path = (await db_session.execute(text("SELECT path FROM flow_videos WHERE id = :i"), {"i": cut.json()["id"]})).scalar()
    assert abs(ffprobe_duration(new_path) - 2.5) < 0.35
    assert path.is_file()


async def test_corte_que_troca_o_original_apaga_o_antigo_e_atualiza_os_lotes(site, db_session, tmp_path, monkeypatch):
    admin = await site.add_user(admin=True)
    _, _, video_id, path = await look_result(site, admin, db_session, tmp_path, monkeypatch)
    flow = (await site.post("/looks/posts", headers=signed(admin), json={"video_ids": [video_id]})).json()["flow"]

    cut = await site.post(f"/looks/gallery/{video_id}/cut", headers=signed(admin), json={"keep": [[1.0, 4.0]], "replace": True})
    assert cut.status_code == 200, cut.text
    assert not path.exists(), "o arquivo antigo sai do servidor"
    assert [item["id"] for item in (await site.get("/looks/gallery", headers=signed(admin))).json()["items"]] == [cut.json()["id"]]
    again = (await site.get(f"/looks/posts/{flow['id']}", headers=signed(admin))).json()["flow"]
    assert [item["id"] for item in again["items"]] == [cut.json()["id"]], "o lote passa a apontar para o vídeo cortado"


async def test_corte_recusa_pedido_sem_sentido_e_video_de_outra_conta(site, db_session, tmp_path, monkeypatch):
    admin, other = await site.add_user(admin=True), await site.add_user(admin=True)
    _, run, video_id, _ = await look_result(site, admin, db_session, tmp_path, monkeypatch)

    for keep, reason in ([[[0, 4.0]], "Nada foi cortado"], [[[0, 0.1], [1, 4]], "curto demais"], [[[2, 4], [0, 1]], "fora de ordem"], [[[3.5, 4.0]], "menos de 1 segundo"]):
        answer = await site.post(f"/looks/gallery/{video_id}/cut", headers=signed(admin), json={"keep": keep})
        assert answer.status_code == 400 and reason in answer.json()["detail"], answer.text
    assert (await site.post(f"/looks/gallery/{video_id}/cut", headers=signed(other), json={"keep": [[0, 2]]})).status_code == 404
    image_id = await site.add_result(admin, run["package"], "Look_abc_foto.jpg")
    assert (await site.post(f"/looks/gallery/{image_id}/cut", headers=signed(admin), json={"keep": [[0, 2]]})).status_code == 404
    loose = await site.add_result(admin, "Outro pacote", "solto.mp4")
    assert (await site.post(f"/looks/gallery/{loose}/cut", headers=signed(admin), json={"keep": [[0, 2]]})).status_code == 404
    assert len((await site.get("/looks/gallery", headers=signed(admin))).json()["items"]) == 2, "nenhum corte foi gravado"


async def test_fluxo_de_postagem_guarda_o_lote_e_acompanha_o_que_foi_postado(site):
    admin, other = await site.add_user(admin=True), await site.add_user(admin=True)
    product = (await add(site, admin)).json()["product"]
    run = (await site.post("/looks/runs", headers=signed(admin), json={"product_id": product["id"], "influencer": "Lari", "poses": ["giro"]})).json()
    first, second = await site.add_result(admin, run["package"], "Look_a_V1.mp4"), await site.add_result(admin, run["package"], "Look_a_V2.mp4")
    image = await site.add_result(admin, run["package"], "Look_a_foto.jpg")
    loose = await site.add_result(admin, "Outro pacote", "solto.mp4")
    foreign = await site.add_result(other, run["package"], "de_outra_conta.mp4")

    made = await site.post("/looks/posts", headers=signed(admin), json={"influencer": "Lari", "caption": "  Achado do dia #tiktokshop  ", "video_ids": [second, first, second, image, loose, foreign, "nada"]})
    assert made.status_code == 200, made.text
    flow = made.json()["flow"]
    assert flow["name"] == "Fluxo de postagem 01" and flow["caption"] == "Achado do dia #tiktokshop" and flow["state"] == "pronto"
    assert [item["id"] for item in flow["items"]] == [second, first], "só vídeos da galeria desta conta, sem repetir e na ordem pedida"
    assert flow["items"][0]["product"] == {"name": "Conjunto rosa", "code": "1729384756", "link": "https://shop.tiktok.com/p/1"}

    await site.post(f"/looks/gallery/{second}", headers=signed(admin), json={"posted": True})
    listed = (await site.get("/looks/posts", headers=signed(admin))).json()["flows"]
    assert [(item["total"], item["posted"], item["state"]) for item in listed] == [(2, 1, "andamento")] and "items" not in listed[0]
    await site.post(f"/looks/gallery/{first}", headers=signed(admin), json={"posted": True})
    assert (await site.get(f"/looks/posts/{flow['id']}", headers=signed(admin))).json()["flow"]["state"] == "concluido"

    renamed = await site.put(f"/looks/posts/{flow['id']}", headers=signed(admin), json={"name": "Lote da Lari", "video_ids": [first]})
    assert renamed.json()["flow"]["name"] == "Lote da Lari" and renamed.json()["flow"]["total"] == 1 and renamed.json()["flow"]["caption"] == "Achado do dia #tiktokshop"

    copy = await site.post(f"/looks/posts/{flow['id']}/duplicate", headers=signed(admin))
    assert copy.status_code == 200
    assert sorted(item["name"] for item in (await site.get("/looks/posts", headers=signed(admin))).json()["flows"]) == ["Lote da Lari", "Lote da Lari (cópia)"]

    assert (await site.get(f"/looks/posts/{flow['id']}", headers=signed(other))).status_code == 404
    assert (await site.put(f"/looks/posts/{flow['id']}", headers=signed(other), json={"name": "x"})).status_code == 404
    assert (await site.delete(f"/looks/posts/{flow['id']}", headers=signed(other))).status_code == 404
    assert (await site.delete(f"/looks/posts/{flow['id']}", headers=signed(admin))).status_code == 200
    assert len((await site.get("/looks/posts", headers=signed(admin))).json()["flows"]) == 1


async def test_fluxo_de_postagem_vazio_e_fechado_para_membro_em_teste(site):
    admin, member = await site.add_user(admin=True), await site.add_user(admin=False)
    empty = (await site.post("/looks/posts", headers=signed(admin), json={})).json()["flow"]
    assert empty["state"] == "vazio" and empty["items"] == []
    assert (await site.get("/looks/posts", headers=signed(member))).status_code == 403
    assert (await site.post("/looks/posts", headers=signed(member), json={})).status_code == 403
