"""Backups that Orbit makes by itself, and the clearing away of old ones.

Only backups made by this schedule are ever deleted. Those made by hand, by an automation or before
an upgrade stay until the user removes them.
"""

import logging
import shutil
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy.orm import Session

from app.core.config import Config
from app.core.db import Database, utcnow
from app.core.errors import OrbitError
from app.models import Setting
from app.services import backups, preferences

log = logging.getLogger("orbit")

KEY = "backup_problem"
LABEL = "scheduled"
EVERY = {"daily": timedelta(days=1), "weekly": timedelta(days=7)}
RETRY = timedelta(hours=1)
KEEP_LATEST = 7
KEEP_WEEKS = 4
# Room to leave on the disk after a backup as large as the data itself.
SPARE = 1_000_000_000


def made(config: Config) -> list[tuple[datetime, Path]]:
    """Scheduled backups, newest first, with the time in their names."""
    found = []
    for path in config.backups_dir.glob(f"orbit-*-{LABEL}.zip"):
        if backups.NAME.match(path.name):
            when = datetime.strptime(path.name[6:21], "%Y%m%d-%H%M%S").replace(tzinfo=UTC)
            found.append((when, path))
    return sorted(found, reverse=True)


def problem(db: Session) -> dict | None:
    row = db.get(Setting, KEY)
    return row.value if row and row.value else None


def step(database: Database, config: Config) -> bool:
    """Makes a backup if one is due. Returns whether it did."""
    now = utcnow()
    with database.read_session() as db:
        every = EVERY.get(preferences.load(db).backup_every)
        failed = problem(db)
    if every is None:
        return False
    if failed and now - datetime.fromisoformat(failed["at"]) < RETRY:
        return False
    before = made(config)
    if before and now - before[0][0] < every:
        return False
    said = None
    try:
        if shutil.disk_usage(config.data_dir).free < _size(config) + SPARE:
            said = "There is too little space on the disk for a backup."
        else:
            backups.create(config, LABEL)
    except OrbitError as e:
        said = e.message
    except Exception:
        log.exception("The scheduled backup failed")
        said = "Something went wrong. The log may say more."
    if said or failed:
        with database.write_session() as db:
            db.merge(Setting(key=KEY, value={"at": now.isoformat(), "said": said} if said else {}))
            db.commit()
    if said:
        return False
    for path in outdated(made(config)):
        path.unlink(missing_ok=True)
    return True


def outdated(found: list[tuple[datetime, Path]]) -> list[Path]:
    """All but the latest ones and the last one of each of the weeks before them."""
    keep, weeks = {p for _, p in found[:KEEP_LATEST]}, set()
    for when, path in found[KEEP_LATEST:]:
        week = when.isocalendar()[:2]
        if week not in weeks and len(weeks) < KEEP_WEEKS:
            weeks.add(week)
            keep.add(path)
    return [p for _, p in found if p not in keep]


def _size(config: Config) -> int:
    uploads = sum(p.stat().st_size for p in config.uploads_dir.rglob("*") if p.is_file())
    # The database is copied before it is packed.
    return uploads + 2 * config.db_path.stat().st_size
