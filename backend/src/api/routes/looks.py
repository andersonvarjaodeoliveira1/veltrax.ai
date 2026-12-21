"""Looks com IA (teste, 20/12): vitrine de produtos, envios ao Flow e galeria dos resultados.

Pedido do dono a partir de um aplicativo de afiliado de TikTok Shop: guardar os produtos (foto e ID) uma vez, escolher a
influencer e as poses, mandar ao Google Flow pela extensão e acompanhar o que já foi postado. Começa só com o
administrador, que libera para os membros na própria tela depois de testar (`looks_state.audience`). As imagens e os
vídeos continuam sendo criados na conta do Flow da própria pessoa, pela extensão: este servidor só guarda a vitrine
de cada conta, registra cada envio e a situação de cada resultado.
"""
from __future__ import annotations

import asyncio
import json
import logging
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ...config import get_config
from ...database import get_db
from .flow_videos import _clean, _image_ext
from .multiplier import _user_id

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/looks", tags=["looks"])

MAX_PRODUCTS = 400
MEMBER_MAX_PRODUCTS = 100  # a vitrine do membro é menor: cada foto ocupa espaço no servidor
AUDIENCES = ("admin", "members")
CLOSED = "Esta tela está em teste: por enquanto só o administrador usa."
MAX_PHOTO_BYTES = 8 * 1024 * 1024
MAX_POSES = 6
REVIEWS = ("", "approved", "rejected")


async def _viewer(request: Request, db: AsyncSession) -> tuple[str, bool, str]:
    """Quem está pedindo, se é administrador e para quem a tela está liberada."""
    user_id = await _user_id(request, db)
    row = (await db.execute(text("SELECT is_admin FROM users WHERE id = :u"), {"u": user_id})).first()
    state = (await db.execute(text("SELECT audience FROM looks_state WHERE id = 1"))).first()
    audience = state[0] if state and state[0] in AUDIENCES else "admin"
    return user_id, bool(row and row[0]), audience


async def _allowed(request: Request, db: AsyncSession) -> tuple[str, bool]:
    """A conta que pode usar a tela: o administrador sempre, o membro só depois da liberação."""
    user_id, admin, audience = await _viewer(request, db)
    if not admin and audience != "members":
        raise HTTPException(status_code=403, detail=CLOSED)
    return user_id, admin


async def _user(request: Request, db: AsyncSession) -> str:
    return (await _allowed(request, db))[0]


def _limit(admin: bool) -> int:
    return MAX_PRODUCTS if admin else min(MAX_PRODUCTS, MEMBER_MAX_PRODUCTS)


def _root() -> Path:
    return Path(get_config().temp_dir) / "looks"


def _line(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit].strip()


def _uuid(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except ValueError:
        raise HTTPException(status_code=404, detail="Não encontrei esse item.")


def _product(row: Any) -> dict[str, Any]:
    return {"id": row.id, "name": row.name, "code": row.code, "link": row.link, "influencer": row.influencer, "look": row.look,
            "created_at": row.created_at.isoformat() if row.created_at else None}


PRODUCT_COLUMNS = "id, name, code, link, influencer, look, path, created_at"


async def _own_product(product_id: str, user_id: str, db: AsyncSession):
    row = (await db.execute(text(f"SELECT {PRODUCT_COLUMNS} FROM look_products WHERE id = :id AND user_id = :u AND deleted_at IS NULL"),
                            {"id": _uuid(product_id), "u": user_id})).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Não encontrei esse produto na vitrine.")
    return row


@router.get("/status")
async def status(request: Request, db: AsyncSession = Depends(get_db)):
    """Se esta conta pode usar a tela. O administrador também vê para quem ela está liberada."""
    _, admin, audience = await _viewer(request, db)
    out: dict[str, Any] = {"can_view": admin or audience == "members", "admin": admin, "open": audience == "members"}
    if admin:
        out["audience"] = audience
    return out


class AudienceBody(BaseModel):
    audience: str = Field(max_length=12)


@router.post("/audience")
async def set_audience(body: AudienceBody, request: Request, db: AsyncSession = Depends(get_db)):
    """Quem usa a tela: só o administrador (teste) ou todos os membros. Só o administrador muda."""
    _, admin, _ = await _viewer(request, db)
    if not admin:
        raise HTTPException(status_code=403, detail="Só o administrador escolhe quem usa esta tela.")
    if body.audience not in AUDIENCES:
        raise HTTPException(status_code=400, detail="Escolha quem usa a tela: só o administrador ou todos os membros.")
    await db.execute(text("UPDATE looks_state SET audience = :a, updated_at = CURRENT_TIMESTAMP WHERE id = 1"), {"a": body.audience})
    await db.commit()
    logger.info("Looks: tela liberada para %s", body.audience)
    return {"ok": True, "audience": body.audience}


@router.get("/products")
async def list_products(request: Request, db: AsyncSession = Depends(get_db)):
    user_id, admin = await _allowed(request, db)
    rows = (await db.execute(text(f"SELECT {PRODUCT_COLUMNS} FROM look_products WHERE user_id = :u AND deleted_at IS NULL ORDER BY created_at DESC LIMIT :n"),
                             {"u": user_id, "n": MAX_PRODUCTS})).fetchall()
    return {"products": [_product(row) for row in rows], "limit": _limit(admin)}


@router.post("/products")
async def add_product(request: Request, db: AsyncSession = Depends(get_db)):
    """Guarda um produto na vitrine: a foto (PNG, JPG ou WebP, regravada como JPEG limpo) e os dados para reusar em qualquer fluxo."""
    user_id, admin = await _allowed(request, db)
    form = await request.form()
    photo = form.get("image")
    if not hasattr(photo, "read"):
        raise HTTPException(status_code=400, detail="Envie a foto do produto.")
    data = await photo.read()  # type: ignore[union-attr]
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(status_code=413, detail="A foto pode ter até 8 MB.")
    from .clone_plan import _normalize_photo

    fixed = await asyncio.to_thread(_normalize_photo, data)
    if not fixed:
        raise HTTPException(status_code=400, detail="Não consegui ler a foto. Envie PNG, JPG ou WebP.")
    count = (await db.execute(text("SELECT COUNT(*) FROM look_products WHERE user_id = :u AND deleted_at IS NULL"), {"u": user_id})).scalar() or 0
    if count >= _limit(admin):
        raise HTTPException(status_code=413, detail=f"A vitrine chegou ao limite de {_limit(admin)} produtos. Apague os que não usa mais.")
    # O nome é opcional: quem solta a foto direto no fluxo não precisa preencher nada, e renomeia depois na Vitrine.
    name = _line(form.get("name"), 120) or f"Produto {count + 1}"
    product_id = str(uuid.uuid4())
    folder = _root() / user_id
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{product_id}.jpg"
    path.write_bytes(fixed[0])
    link = _line(form.get("link"), 500)
    await db.execute(text(
        "INSERT INTO look_products (id, user_id, name, code, link, influencer, look, path, size) VALUES (:id, :u, :n, :c, :l, :i, :k, :p, :s)"),
        {"id": product_id, "u": user_id, "n": name, "c": _line(form.get("code"), 60), "l": link if link.startswith(("http://", "https://")) else "",
         "i": _line(form.get("influencer"), 60), "k": _line(form.get("look"), 500), "p": str(path), "s": len(fixed[0])})
    await db.commit()
    return {"product": _product(await _own_product(product_id, user_id, db))}


class ProductPatch(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    code: str | None = Field(default=None, max_length=200)
    link: str | None = Field(default=None, max_length=1000)
    influencer: str | None = Field(default=None, max_length=200)
    look: str | None = Field(default=None, max_length=2000)


@router.put("/products/{product_id}")
async def update_product(product_id: str, body: ProductPatch, request: Request, db: AsyncSession = Depends(get_db)):
    user_id = await _user(request, db)
    row = await _own_product(product_id, user_id, db)
    name = _line(body.name, 120) if body.name is not None else row.name
    if not name:
        raise HTTPException(status_code=400, detail="Dê um nome ao produto.")
    link = _line(body.link, 500) if body.link is not None else row.link
    await db.execute(text("UPDATE look_products SET name = :n, code = :c, link = :l, influencer = :i, look = :k WHERE id = :id"), {
        "id": row.id, "n": name, "c": _line(body.code, 60) if body.code is not None else row.code,
        "l": link if link.startswith(("http://", "https://")) else "",
        "i": _line(body.influencer, 60) if body.influencer is not None else row.influencer,
        "k": _line(body.look, 500) if body.look is not None else row.look})
    await db.commit()
    return {"product": _product(await _own_product(product_id, user_id, db))}


@router.get("/products/{product_id}/image")
async def product_image(product_id: str, request: Request, db: AsyncSession = Depends(get_db)):
    user_id = await _user(request, db)
    row = await _own_product(product_id, user_id, db)
    path = Path(row.path)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="A foto deste produto não está mais guardada.")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@router.delete("/products/{product_id}")
async def delete_product(product_id: str, request: Request, db: AsyncSession = Depends(get_db)):
    user_id = await _user(request, db)
    row = await _own_product(product_id, user_id, db)
    await db.execute(text("UPDATE look_products SET deleted_at = CURRENT_TIMESTAMP WHERE id = :id"), {"id": row.id})
    await db.commit()
    try:
        Path(row.path).unlink(missing_ok=True)
    except OSError:
        logger.warning("Could not remove %s", row.path)
    return {"ok": True}


class RunBody(BaseModel):
    product_id: str = Field(max_length=40)
    influencer: str = Field(default="", max_length=200)
    poses: list[str] = Field(default_factory=list, max_length=MAX_POSES)


@router.post("/runs")
async def start_run(body: RunBody, request: Request, db: AsyncSession = Depends(get_db)):
    """Registra um envio ao Flow e devolve o nome do pacote. É por esse nome que os resultados voltam ligados ao produto."""
    user_id = await _user(request, db)
    product = await _own_product(body.product_id, user_id, db)
    poses = [_line(pose, 60) for pose in body.poses if _line(pose, 60)]
    if not poses:
        raise HTTPException(status_code=400, detail="Escolha pelo menos uma pose.")
    run_id = str(uuid.uuid4())
    influencer = _line(body.influencer, 60)
    package = _clean(f"Look {run_id[:8]} {product.name[:60]}" + (f" com {influencer[:30]}" if influencer else ""), 120)
    await db.execute(text("INSERT INTO look_runs (id, user_id, product_id, influencer, package, poses) VALUES (:id, :u, :p, :i, :k, :s)"),
                     {"id": run_id, "u": user_id, "p": product.id, "i": influencer, "k": package, "s": json.dumps(poses, ensure_ascii=False)})
    await db.commit()
    return {"id": run_id, "package": package}


@router.get("/gallery")
async def gallery(request: Request, db: AsyncSession = Depends(get_db)):
    """Tudo o que o Flow devolveu dos envios desta tela, com o produto, a influencer e a situação (postado, aprovado)."""
    user_id = await _user(request, db)
    rows = (await db.execute(text("""
        SELECT v.id, v.file, v.size, v.created_at, v.posted_at, v.review, r.id AS run_id, r.influencer, r.product_id,
               p.name AS product_name, p.code AS product_code, (p.deleted_at IS NULL) AS product_alive
        FROM flow_videos v
        JOIN look_runs r ON r.user_id = v.user_id AND r.package = v.package
        LEFT JOIN look_products p ON p.id = r.product_id
        WHERE v.user_id = :u AND v.deleted_at IS NULL
        ORDER BY v.created_at DESC LIMIT 600"""), {"u": user_id})).fetchall()
    return {"items": [{
        "id": row.id, "file": row.file, "kind": "image" if _image_ext(row.file or "") else "video", "size": int(row.size),
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "posted": row.posted_at is not None, "review": row.review or "",
        "run_id": row.run_id, "influencer": row.influencer,
        "product": {"id": row.product_id, "name": row.product_name or "Produto apagado", "code": row.product_code or "", "has_image": bool(row.product_alive)},
    } for row in rows]}


class ItemPatch(BaseModel):
    posted: bool | None = None
    review: str | None = Field(default=None, max_length=12)


@router.post("/gallery/{video_id}")
async def mark_item(video_id: str, body: ItemPatch, request: Request, db: AsyncSession = Depends(get_db)):
    user_id = await _user(request, db)
    if body.review is not None and body.review not in REVIEWS:
        raise HTTPException(status_code=400, detail="Situação desconhecida.")
    row = (await db.execute(text("""
        SELECT v.id FROM flow_videos v JOIN look_runs r ON r.user_id = v.user_id AND r.package = v.package
        WHERE v.id = :id AND v.user_id = :u AND v.deleted_at IS NULL LIMIT 1"""), {"id": _uuid(video_id), "u": user_id})).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Não encontrei esse resultado.")
    if body.posted is not None:
        await db.execute(text("UPDATE flow_videos SET posted_at = CASE WHEN CAST(:p AS BOOLEAN) THEN COALESCE(posted_at, CURRENT_TIMESTAMP) ELSE NULL END WHERE id = :id"),
                         {"id": row.id, "p": body.posted})
    if body.review is not None:
        await db.execute(text("UPDATE flow_videos SET review = :r WHERE id = :id"), {"id": row.id, "r": body.review})
    await db.commit()
    return {"ok": True}
