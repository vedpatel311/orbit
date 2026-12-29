import sqlite3
from contextlib import closing

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory

from app.core.db import Base, make_engine
from app.core.migrate import alembic_config, upgrade


def test_migrations_match_models(config):
    upgrade(config)
    engine = make_engine(config.db_path)
    with engine.connect() as conn:
        context = MigrationContext.configure(
            conn,
            opts={
                "include_object": lambda o, n, t, r, c: (
                    not (t == "table" and n.startswith("search_index"))
                )
            },
        )
        assert compare_metadata(context, Base.metadata) == []
    engine.dispose()


def test_upgrading_existing_data_takes_a_backup(config):
    config.ensure_dirs()
    cfg = alembic_config(config)
    revisions = [r.revision for r in ScriptDirectory.from_config(cfg).walk_revisions()][::-1]
    command.upgrade(cfg, revisions[0])
    upgrade(config)
    expected = 1 if len(revisions) > 1 else 0
    assert len(list(config.backups_dir.glob("*before-upgrade.zip"))) == expected


def test_rebuilding_a_table_keeps_what_points_to_it(config):
    config.ensure_dirs()
    cfg = alembic_config(config)
    command.upgrade(cfg, "0008")
    now = "2026-01-01 00:00:00"

    def add(db, table, **given):
        for _, name, kind, required, default, _ in db.execute(f"PRAGMA table_info({table})"):
            if name not in given and required and default is None:
                blank = {"JSON": "[]", "INTEGER": 0, "BOOLEAN": 0, "DATETIME": now}
                given[name] = blank.get(kind, "")
        marks = ", ".join("?" * len(given))
        db.execute(f"INSERT INTO {table} ({', '.join(given)}) VALUES ({marks})", [*given.values()])

    with closing(sqlite3.connect(config.db_path)) as db, db:
        add(db, "pages", id="page", title="Boiler")
        add(db, "agents", id="agent", name="Research")
        add(db, "agent_runs", id="run", agent_id="agent", page_id="page", status="done")
    upgrade(config)
    with closing(sqlite3.connect(config.db_path)) as db:
        assert db.execute("SELECT agent_id, page_id FROM agent_runs").fetchall() == [
            ("agent", "page")
        ]
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
