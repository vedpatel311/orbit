"""Application factory. Serves the API and, when built, the frontend."""

import logging
from contextlib import asynccontextmanager
from logging.handlers import RotatingFileHandler

from fastapi import APIRouter, FastAPI
from fastapi.responses import FileResponse

from app.ai.runtime import AiRuntime
from app.api import agents as agents_api
from app.api import ai, connections, inbox, pages, system, work
from app.api import automations as automations_api
from app.api import canvases as canvases_api
from app.api import databases as databases_api
from app.api import living as living_api
from app.core.config import Config, get_config
from app.core.db import Database
from app.core.errors import error_response, install_error_handlers
from app.core.migrate import upgrade
from app.core.security import LocalGuard
from app.core.worker import Worker
from app.services import agents, automations, backup_schedule, files, inbox_reader, living

log = logging.getLogger("orbit")


def _setup_logging(config: Config) -> None:
    if log.handlers:
        return
    handler = RotatingFileHandler(config.logs_dir / "orbit.log", maxBytes=2_000_000, backupCount=3)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(handler)
    log.setLevel(config.log_level.upper())


def create_app(config: Config | None = None) -> FastAPI:
    config = config or get_config()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        config.ensure_dirs()
        _setup_logging(config)
        upgrade(config)
        app.state.database = Database(config.db_path)
        app.state.ai = AiRuntime(config, app.state.database)
        worker = Worker(
            [
                app.state.ai.index_step,
                lambda: inbox_reader.step(app.state.ai, config),
                lambda: files.step(app.state.database, config),
            ]
        )
        # Apart from the other work, because a run can take minutes.
        runner = Worker([lambda: agents.step(app.state.ai, runner.closing)], idle=1)
        clock = Worker(
            [
                lambda: automations.step(app.state.database, config),
                lambda: living.step(app.state.database),
                lambda: backup_schedule.step(app.state.database, config),
                app.state.database.tune,
            ],
            idle=1,
        )
        with app.state.database.write_session() as db:
            agents.seed(db)
            agents.recover(db)
        if config.background:
            worker.start()
            runner.start()
            clock.start()
        log.info("Orbit started")
        yield
        clock.stop()
        runner.stop()
        worker.stop()
        app.state.database.close()
        log.info("Orbit stopped")

    app = FastAPI(
        title="Orbit",
        version=system.VERSION,
        lifespan=lifespan,
        # Its page would load scripts from another server into Orbit.
        docs_url=None,
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    app.state.config = config
    install_error_handlers(app)
    app.add_middleware(LocalGuard, allowed_hosts=config.allowed_hosts)

    api = APIRouter(prefix="/api/v1")
    for router in (
        pages.router,
        connections.router,
        connections.graph_api,
        connections.learning_api,
        system.router,
        work.tasks_api,
        work.projects_api,
        work.calendar_api,
        work.other_api,
        ai.router,
        inbox.router,
        agents_api.router,
        agents_api.runs_api,
        automations_api.router,
        living_api.router,
        canvases_api.router,
        databases_api.router,
        databases_api.records_api,
        automations_api.runs_api,
    ):
        api.include_router(router)
    app.include_router(api)

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str):
        if path.startswith("api/"):
            return error_response(404, "not_found", "There is no such endpoint.")
        dist = config.frontend_dist.resolve()
        target = (dist / path).resolve()
        if path and target.is_relative_to(dist) and target.is_file():
            hashed = path.startswith("assets/")
            cache = "public, max-age=31536000, immutable" if hashed else "no-cache"
            return FileResponse(target, headers={"Cache-Control": cache})
        if not (dist / "index.html").is_file():
            return error_response(
                503, "not_built", "Run ./scripts/setup.sh to build the interface."
            )
        if path.startswith("assets/"):
            return error_response(404, "not_found", "There is no such file.")
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

    return app
