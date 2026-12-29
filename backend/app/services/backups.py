"""Backups: a consistent SQLite snapshot plus every uploaded file, in one zip.

Restoring always goes into place only after the archive has been fully verified, and
the data it replaces is moved aside rather than deleted.
"""

import hashlib
import json
import os
import re
import shutil
import sqlite3
import tempfile
import zipfile
from datetime import UTC, datetime
from pathlib import Path

from app.core.config import Config
from app.core.errors import Invalid, NotFound

FORMAT = 1
NAME = re.compile(r"^orbit-[0-9]{8}-[0-9]{6}(-[a-z0-9-]+)?\.zip$")
UPLOAD = re.compile(r"^uploads/([0-9a-f]{2})/([0-9a-f]{64})$")


def _sha256(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def snapshot_db(source: Path, target: Path) -> None:
    """SQLite's online backup includes committed WAL data and is safe while in use."""
    src, dst = sqlite3.connect(source), sqlite3.connect(target)
    try:
        src.backup(dst)
        # A single self-contained file: no -wal companion is needed to open it.
        dst.execute("PRAGMA journal_mode=DELETE")
    finally:
        dst.close()
        src.close()


def create(config: Config, label: str = "") -> Path:
    config.ensure_dirs()
    if not config.db_path.exists():
        raise NotFound("There is no Orbit data to back up yet.")
    now = datetime.now(UTC)
    suffix = f"-{label}" if label else ""
    target = config.backups_dir / f"orbit-{now:%Y%m%d-%H%M%S}{suffix}.zip"
    with tempfile.TemporaryDirectory(dir=config.backups_dir, prefix=".tmp-") as tmp:
        db_copy, draft = Path(tmp) / "orbit.db", Path(tmp) / "backup.zip"
        snapshot_db(config.db_path, db_copy)
        conn = sqlite3.connect(db_copy)
        try:
            hashes = [r[0] for r in conn.execute("SELECT sha256 FROM files ORDER BY sha256")]
        finally:
            conn.close()
        entries = {"orbit.db": _sha256(db_copy)}
        with zipfile.ZipFile(draft, "w", zipfile.ZIP_DEFLATED, compresslevel=5) as archive:
            archive.write(db_copy, "orbit.db")
            for sha in hashes:
                name = f"uploads/{sha[:2]}/{sha}"
                source = config.data_dir / name
                if not source.exists():
                    raise Invalid(
                        "An uploaded file is missing, so the backup would be incomplete.",
                        {"sha256": sha},
                    )
                archive.write(source, name)
                entries[name] = sha
            manifest = {"format": FORMAT, "created_at": now.isoformat(), "entries": entries}
            archive.writestr("manifest.json", json.dumps(manifest, indent=1))
        validate(draft)
        os.replace(draft, target)
    return target


def validate(path: Path) -> dict:
    """Verify every checksum and the database itself. Returns the manifest."""
    with tempfile.TemporaryDirectory(prefix="orbit-verify-") as tmp:
        return _extract(path, Path(tmp))


def _extract(path: Path, target: Path) -> dict:
    try:
        with zipfile.ZipFile(path) as archive:
            manifest = json.loads(archive.read("manifest.json"))
            entries = manifest["entries"]
            if manifest["format"] != FORMAT:
                raise Invalid("This backup was made by an incompatible version of Orbit.")
            if "orbit.db" not in entries or set(archive.namelist()) != {*entries, "manifest.json"}:
                raise Invalid("This backup's contents don't match its manifest.")
            for name, expected in entries.items():
                # Only names Orbit itself writes, so an archive can't escape the folder.
                if name != "orbit.db" and not UPLOAD.match(name):
                    raise Invalid("This backup contains an unexpected file.")
                out = target / name
                out.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(name) as src, out.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
                if _sha256(out) != expected:
                    raise Invalid("This backup is damaged: a checksum doesn't match.")
    except (zipfile.BadZipFile, KeyError, TypeError, ValueError, OSError) as exc:
        raise Invalid("This isn't a readable Orbit backup.") from exc
    conn = sqlite3.connect(target / "orbit.db")
    try:
        ok = conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        pages = conn.execute("SELECT count(*) FROM pages").fetchone()[0]
    except sqlite3.DatabaseError as exc:
        raise Invalid("The database inside this backup is damaged.") from exc
    finally:
        conn.close()
    if not ok:
        raise Invalid("The database inside this backup is damaged.")
    return {**manifest, "pages": pages}


def restore(config: Config, path: Path) -> Path | None:
    """Replace the data folder's contents. Orbit must be stopped.

    Returns the folder holding the replaced data, or None if there was none.
    """
    config.ensure_dirs()
    with tempfile.TemporaryDirectory(dir=config.data_dir, prefix=".restore-") as tmp:
        staged = Path(tmp)
        _extract(path, staged)
        (staged / "uploads").mkdir(exist_ok=True)
        aside = None
        if config.db_path.exists():
            aside = config.data_dir / f"replaced-{datetime.now(UTC):%Y%m%d-%H%M%S-%f}"
            aside.mkdir()
            for name in ("orbit.db", "orbit.db-wal", "orbit.db-shm", "uploads"):
                if (config.data_dir / name).exists():
                    os.replace(config.data_dir / name, aside / name)
        elif config.uploads_dir.exists():
            if any(config.uploads_dir.iterdir()):
                raise Invalid("The data folder has uploads but no database. Move them first.")
            config.uploads_dir.rmdir()
        os.replace(staged / "uploads", config.uploads_dir)
        os.replace(staged / "orbit.db", config.db_path)
    return aside


def listing(config: Config) -> list[dict]:
    items = [p for p in config.backups_dir.glob("orbit-*.zip") if NAME.match(p.name)]
    return [
        {
            "name": p.name,
            "size": p.stat().st_size,
            "created_at": datetime.fromtimestamp(p.stat().st_mtime, UTC),
        }
        for p in sorted(items, key=lambda p: p.stat().st_mtime, reverse=True)
    ]


def resolve(config: Config, name: str) -> Path:
    path = config.backups_dir / name
    if not NAME.match(name) or not path.is_file():
        raise NotFound("This backup doesn't exist.")
    return path
