from collections import Counter

from alembic import context

import app.models  # noqa: F401  (registers every table)
from app.core.config import get_config
from app.core.db import Base, UTCDateTime, make_engine

db_path = context.config.attributes.get("db_path") or get_config().db_path


def include_object(obj, name, type_, reflected, compare_to):
    # FTS5 virtual tables and their shadow tables are managed by hand in migrations.
    return not (type_ == "table" and name.startswith("search_index"))


def render_item(type_, obj, autogen_context):
    return "UTCDateTime()" if type_ == "type" and isinstance(obj, UTCDateTime) else False


def broken_links(connection) -> Counter:
    rows = connection.exec_driver_sql("PRAGMA foreign_key_check").all()
    return Counter((row[0], row[2]) for row in rows)


engine = make_engine(db_path).execution_options(orbit_write=True)
with engine.connect() as connection:
    # Changing a table can mean rebuilding it, and with enforcement on, dropping the old one
    # would delete or empty the rows that point to it. It can only be switched outside of a
    # transaction, so this goes past SQLAlchemy.
    connection.connection.driver_connection.execute("PRAGMA foreign_keys=OFF")
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        render_as_batch=True,
        include_object=include_object,
        render_item=render_item,
    )
    with context.begin_transaction():
        before = broken_links(connection)
        context.run_migrations()
        if new := broken_links(connection) - before:
            raise RuntimeError(f"The upgrade would break links between tables: {dict(new)}")
engine.dispose()
