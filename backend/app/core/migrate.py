"""Bring the database up to date, taking a backup first when there is data to protect."""

import logging

from alembic import command
from alembic.config import Config as AlembicConfig
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory

from app.core.config import REPO_ROOT, Config
from app.core.db import make_engine
from app.services import backups

log = logging.getLogger("orbit")


def alembic_config(config: Config) -> AlembicConfig:
    cfg = AlembicConfig()
    cfg.set_main_option("script_location", str(REPO_ROOT / "backend" / "migrations"))
    cfg.attributes["db_path"] = config.db_path
    return cfg


def upgrade(config: Config) -> None:
    config.ensure_dirs()
    cfg = alembic_config(config)
    head = ScriptDirectory.from_config(cfg).get_current_head()
    engine = make_engine(config.db_path)
    try:
        with engine.connect() as conn:
            current = MigrationContext.configure(conn).get_current_revision()
    finally:
        engine.dispose()
    if current == head:
        return
    if current is not None:
        saved = backups.create(config, label="before-upgrade")
        log.info("Saved %s before upgrading the database", saved.name)
    command.upgrade(cfg, "head")
