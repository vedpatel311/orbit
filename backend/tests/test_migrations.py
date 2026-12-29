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
