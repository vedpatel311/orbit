"""Database engine, sessions and shared column types."""

import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

from fastapi import Request
from sqlalchemy import DateTime, Engine, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker
from sqlalchemy.types import TypeDecorator


def utcnow() -> datetime:
    return datetime.now(UTC)


def new_id() -> str:
    return uuid.uuid4().hex


class UTCDateTime(TypeDecorator):
    """Stores UTC and always returns timezone-aware values (SQLite drops the offset)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("Naive datetimes are not allowed; use timezone-aware values")
        return value.astimezone(UTC)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


class Base(DeclarativeBase):
    pass


class IdMixin:
    id: Mapped[str] = mapped_column(primary_key=True, default=new_id)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


def make_engine(db_path: Path) -> Engine:
    # Errors are logged, and what the user wrote doesn't belong in a log.
    engine = create_engine(
        f"sqlite:///{db_path}", connect_args={"timeout": 10}, hide_parameters=True
    )

    @event.listens_for(engine, "connect")
    def on_connect(dbapi_conn, _record):
        # Take transaction control away from the driver; see on_begin.
        dbapi_conn.isolation_level = None
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA synchronous=FULL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA busy_timeout=10000")
        cur.close()

    @event.listens_for(engine, "begin")
    def on_begin(conn):
        # Writers take the lock up front. A deferred transaction that reads and then
        # writes fails at once (SQLITE_BUSY_SNAPSHOT) if another writer got in between.
        immediate = conn.get_execution_options().get("orbit_write", False)
        conn.exec_driver_sql("BEGIN IMMEDIATE" if immediate else "BEGIN")

    return engine


class Database:
    def __init__(self, db_path: Path):
        self.engine = make_engine(db_path)
        self.read_session = sessionmaker(self.engine, expire_on_commit=False)
        self.write_session = sessionmaker(
            self.engine.execution_options(orbit_write=True), expire_on_commit=False
        )

        self._tuned = float("-inf")

    def tune(self) -> bool:
        """Once an hour, lets SQLite look at how the data has grown.

        Without that it guesses which index to use, and with thousands of tasks it guesses wrong.
        """
        if time.monotonic() - self._tuned < 3600:
            return False
        self._tuned = time.monotonic()
        connection = self.engine.raw_connection()
        try:
            connection.cursor().execute("PRAGMA optimize=0x10002")
        finally:
            connection.close()
        # Open connections would go on with what they knew.
        self.engine.dispose()
        return False

    def close(self) -> None:
        self.engine.dispose()


def get_db(request: Request) -> Iterator[Session]:
    """Session for a request. Services commit; anything uncommitted is rolled back."""
    database: Database = request.app.state.database
    is_read = request.method in ("GET", "HEAD", "OPTIONS")
    factory = database.read_session if is_read else database.write_session
    with factory() as session:
        yield session
