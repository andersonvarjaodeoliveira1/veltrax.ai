"""
ClipGringa FastAPI application.

This is the new main entry point with:
- Separated concerns (routes, services, repositories, workers)
- Async job queue with arq
- Real-time progress updates via SSE
- Thread pool for blocking operations
"""

import asyncio
import os
from contextlib import asynccontextmanager
import logging
import time

from fastapi import FastAPI, Depends, HTTPException, Request
from .security_guard import security_middleware
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.encoders import jsonable_encoder
from sqlalchemy.ext.asyncio import AsyncSession

from .config import Config, get_config, set_config_override
from .database import AsyncSessionLocal, close_db, configure_database, get_db, init_db
from .runtime_settings import load_runtime_settings_cache
from .workers.job_queue import JobQueue
from .api.routes import tasks
from .api.routes.admin import router as admin_router
from .observability import (
    TRACE_HEADER,
    clear_trace_id,
    configure_logging,
    generate_trace_id,
    get_trace_id,
    set_trace_id,
)

configure_logging()

logger = logging.getLogger(__name__)

_TRACKED_PREFIXES = ("/multiplier/", "/tasks", "/start-with-progress", "/upload")
_TRACKED_CLIENT_ERRORS = {400, 402, 413, 422, 429}


def _note_failure(request, status: int) -> None:
    """Anota no painel do administrador os erros do servidor e as etapas de geração que falharam."""
    path = request.url.path
    if status < 500 and not (status in _TRACKED_CLIENT_ERRORS and path.startswith(_TRACKED_PREFIXES)):
        return
    if "ai-relay" in path:
        return
    from .activity import ERROR, note

    note(request.headers.get("x-clipgringa-user-id"), ERROR, f"{request.method} {path} -> {status}")

def create_app(
    *,
    config: Config | None = None,
    session_maker=None,
    queue_adapter=JobQueue,
):
    if config is None:
        set_config_override(None)
        runtime_config = get_config()
    else:
        runtime_config = config
        set_config_override(runtime_config)
    if session_maker is not None:
        configure_database(
            session_maker=session_maker,
            engine=session_maker.kw.get("bind"),
        )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        """Application lifespan: startup and shutdown events."""
        logger.info("🚀 Starting ClipGringa API...")
        try:
            await init_db()
            logger.info("✅ Database initialized")
            async with AsyncSessionLocal() as db:
                await load_runtime_settings_cache(db)
            logger.info("✅ Runtime settings loaded")
            # A entrada sem senha depende do e-mail de envio: deixa claro no registro se ele está configurado.
            from .services.login_link_email_service import LoginLinkEmailService

            if LoginLinkEmailService(config or get_config()).is_configured:
                logger.info("✅ E-mail de envio configurado (links de entrada)")
            else:
                logger.warning("⚠️ E-mail de envio NÃO configurado: os links de entrada não serão enviados")

            await queue_adapter.get_pool()
            logger.info("✅ Job queue initialized")

            from .test_accounts import sweep_forever

            from .security_alerts import alert_forever

            from .adlib_auth import renew_forever

            sweeper = asyncio.create_task(sweep_forever(AsyncSessionLocal))
            alerter = asyncio.create_task(alert_forever())
            adlib_renewer = asyncio.create_task(renew_forever(AsyncSessionLocal))
            from .member_access import sweep_forever as member_sweep_forever

            member_sweeper = asyncio.create_task(member_sweep_forever(AsyncSessionLocal))
            from .format_radar import sweep_forever as radar_sweep_forever

            radar_sweeper = asyncio.create_task(radar_sweep_forever(AsyncSessionLocal))
            from .ip_blocks import refresh_forever as ip_blocks_refresh_forever

            ip_block_loader = asyncio.create_task(ip_blocks_refresh_forever(AsyncSessionLocal))
            # Confere, com a chave do servidor, se a transcrição e os cortes com chave própria funcionam de verdade.
            selftest = None
            if (os.getenv("KEY_SELFTEST") or "true").strip().lower() not in ("false", "0", "off"):
                from .media.transcription_selftest import run_after_startup as run_key_selftest

                selftest = asyncio.create_task(run_key_selftest())
            yield
            if selftest:
                selftest.cancel()
            member_sweeper.cancel()
            radar_sweeper.cancel()
            ip_block_loader.cancel()
            sweeper.cancel()
            alerter.cancel()
            adlib_renewer.cancel()
        finally:
            logger.info("🛑 Shutting down ClipGringa API...")
            await close_db()
            await queue_adapter.close_pool()
            logger.info("✅ Cleanup complete")

    app = FastAPI(
        title="ClipGringa API",
        description="ClipGringa backend with async job processing",
        version="0.2.0",
        lifespan=lifespan,
        # Do not publish the API schema/docs: they map every endpoint.
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.queue_adapter = queue_adapter
    app.state.config = runtime_config

    app.add_middleware(
        CORSMiddleware,
        allow_origins=runtime_config.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=[
            "Content-Type",
            "Authorization",
            "x-clipgringa-user-id",
            "x-clipgringa-ts",
            "x-clipgringa-signature",
            "x-trace-id",
            "user_id",
        ],
        expose_headers=["x-trace-id"],
    )

    app.middleware("http")(security_middleware)

    # O site confere a lista de endereços bloqueados a cada 30 s: fora do registro, para não esconder o resto.
    quiet_paths = {"/security/blocked-ips"}

    class _QuietPolling(logging.Filter):
        def filter(self, record: logging.LogRecord) -> bool:
            return not any(path in record.getMessage() for path in quiet_paths)

    logging.getLogger("uvicorn.access").addFilter(_QuietPolling())

    @app.middleware("http")
    async def trace_and_request_logging_middleware(request: Request, call_next):
        trace_id = request.headers.get(TRACE_HEADER) or generate_trace_id()
        set_trace_id(trace_id)
        started_at = time.perf_counter()
        quiet = request.url.path in quiet_paths

        if not quiet:
            logger.info("Incoming request %s %s", request.method, request.url.path)

        from .ai_relay import start_path_tracking

        ai_path = start_path_tracking()
        try:
            response = await call_next(request)
        except Exception:
            logger.exception("Unhandled exception while processing request")
            clear_trace_id()
            raise

        elapsed_ms = round((time.perf_counter() - started_at) * 1000, 2)
        _note_failure(request, response.status_code)
        response.headers[TRACE_HEADER] = trace_id
        if ai_path.get("path"):
            response.headers["x-ai-path"] = ai_path["path"]
        if ai_path.get("why"):
            response.headers["x-ai-why"] = ai_path["why"]
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
        response.headers["Cross-Origin-Resource-Policy"] = "same-site"
        if "server" in response.headers:
            del response.headers["server"]
        if not quiet or response.status_code >= 400:
            logger.info(
                "Completed request %s %s with status %s in %sms",
                request.method,
                request.url.path,
                response.status_code,
                elapsed_ms,
            )
        clear_trace_id()
        return response

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_: Request, exc: HTTPException):
        trace_id = get_trace_id()
        logger.warning(
            "HTTP exception: status=%s detail=%s", exc.status_code, exc.detail
        )
        return JSONResponse(
            status_code=exc.status_code,
            content=jsonable_encoder({"detail": exc.detail, "trace_id": trace_id}),
            headers={TRACE_HEADER: trace_id},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_: Request, exc: RequestValidationError):
        trace_id = get_trace_id()
        logger.warning("Validation error: %s", exc.errors())
        return JSONResponse(
            status_code=422,
            content={"detail": exc.errors(), "trace_id": trace_id},
            headers={TRACE_HEADER: trace_id},
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_: Request, exc: Exception):
        trace_id = get_trace_id()
        logger.error("Unhandled server error: %s", exc, exc_info=True)
        return JSONResponse(
            status_code=500,
            content={
                "detail": "An internal server error occurred. Contact support with the trace ID.",
                "trace_id": trace_id,
            },
            headers={TRACE_HEADER: trace_id},
        )

    app.include_router(tasks.router)
    from .api.routes.editor import router as editor_router
    app.include_router(editor_router)
    app.include_router(admin_router)

    from .api.routes.media import router as media_router
    from .api.routes.feedback import router as feedback_router
    from .api.routes.billing import router as billing_router
    from .api.routes.api_keys import router as api_keys_router
    from .api.routes.account import router as account_router
    from .api.routes.folders import router as folders_router

    app.include_router(media_router)
    app.include_router(feedback_router)
    from .api.routes.member_feedback import router as member_feedback_router

    app.include_router(member_feedback_router)
    app.include_router(billing_router)
    app.include_router(api_keys_router)
    from .api.routes.integrations import router as integrations_router, usage_router, flow_router

    app.include_router(integrations_router)
    app.include_router(usage_router)
    from .security_alerts import router as security_router

    app.include_router(security_router)
    app.include_router(flow_router)
    app.include_router(account_router)
    from .api.routes.access import router as access_router

    app.include_router(access_router)
    app.include_router(folders_router)
    from .api.routes.growth import router as growth_router

    app.include_router(growth_router)
    try:  # BETA, isolated: a failure here must never take the API down
        from .api.routes.multiplier import router as multiplier_router

        app.include_router(multiplier_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Multiplier (beta) disabled")
    try:  # BETA, isolated: gerar os textos pela conta de IA da pessoa (extensão)
        from .api.routes.ai_relay import router as ai_relay_router

        app.include_router(ai_relay_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("AI relay (beta) disabled")
    try:  # BETA, isolated: vídeos gerados no Flow pela extensão
        from .api.routes.flow_videos import router as flow_videos_router

        app.include_router(flow_videos_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Flow videos (beta) disabled")
    try:  # ofertas salvas (produto, copy aprovada, palavra-chave)
        from .api.routes.offers import router as offers_router

        app.include_router(offers_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Offers disabled")
    try:  # EM CONSTRUÇÃO, só administradores: contas e páginas do Facebook
        from .api.routes.facebook import router as facebook_router

        app.include_router(facebook_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Facebook module disabled")
    try:  # BETA, isolated: vídeo final (juntar cenas, legenda e título)
        from .api.routes.final_video import router as final_video_router

        app.include_router(final_video_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Final video (beta) disabled")
    try:  # BETA, isolated: Clonagem de Vídeo
        from .api.routes.clone_plan import router as clone_router

        app.include_router(clone_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Clone plan (beta) disabled")
    try:  # BETA, isolated: ClipSpy (radar de criativos vencedores)
        from .api.routes.clipspy import router as clipspy_router

        app.include_router(clipspy_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("ClipSpy (beta) disabled")
    try:  # BETA, isolated: Radar de formatos (API oficial do YouTube)
        from .api.routes.radar import router as radar_router

        app.include_router(radar_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Radar de formatos (beta) disabled")
    try:  # TESTE, isolated: Looks com IA (vitrine, fluxo em lote e galeria), só administrador
        from .api.routes.looks import router as looks_router

        app.include_router(looks_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Looks (teste) disabled")
    try:  # BETA, isolated: gerar imagens e cenas dentro da Clonagem
        from .api.routes.clone_render import router as clone_render_router

        app.include_router(clone_render_router)
    except Exception:  # pragma: no cover
        logging.getLogger(__name__).exception("Clone render (beta) disabled")

    @app.get("/")
    def read_root():
        """Root endpoint."""
        return {
            "name": "ClipGringa API",
            "version": "0.2.0",
            "status": "running",
        }

    @app.get("/health")
    async def health_check():
        """Basic health check."""
        return {"status": "healthy"}

    @app.get("/health/db")
    async def check_database_health(db: AsyncSession = Depends(get_db)):
        """Check database connectivity."""
        from sqlalchemy import text

        try:
            await db.execute(text("SELECT 1"))
            return {"status": "healthy", "database": "connected"}
        except Exception as e:
            logger.error("Database health check failed: %s", e)
            return JSONResponse(
                status_code=503,
                content={"status": "unhealthy", "database": "disconnected"},
            )

    @app.get("/health/redis")
    async def check_redis_health():
        """Check Redis connectivity."""
        try:
            pool = await app.state.queue_adapter.get_pool()
            await pool.ping()
            return {"status": "healthy", "redis": "connected"}
        except Exception as e:
            return {
                "status": "unhealthy",
                "redis": "disconnected",
                "error": str(e),
            }

    @app.get("/health/worker")
    async def check_worker_health():
        """Check ARQ's expiring heartbeat, not just Redis connectivity."""
        from arq.constants import health_check_key_suffix
        from .workers.job_queue import DEFAULT_QUEUE_NAME

        try:
            pool = await app.state.queue_adapter.get_pool()
            heartbeat = await pool.get(DEFAULT_QUEUE_NAME + health_check_key_suffix)
            if heartbeat:
                return {"status": "healthy", "worker": "connected"}
        except Exception:
            logger.exception("Worker heartbeat check failed")
        return JSONResponse(
            status_code=503,
            content={"status": "unhealthy", "worker": "unavailable"},
        )

    return app


app = create_app()
