"""Uploaded files: validated by content, stored under their hash, never by user path.

What a file says is read in the background and kept in the search index.
"""

import hashlib
import logging
import mimetypes
import os
import re
import tempfile
from pathlib import Path
from typing import BinaryIO

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import Config
from app.core.db import Database, utcnow
from app.core.errors import Conflict, Invalid, NotFound, TooLarge
from app.models import Canvas, File, FileLink, InboxItem, Page, Project
from app.services import causes, extract, search

log = logging.getLogger("orbit")
KIND = "file"

# Extension -> stored type. Anything else is refused.
ALLOWED = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".heic": "image/heic",
    ".svg": "image/svg+xml",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".csv": "text/csv",
    ".json": "application/json",
    ".zip": "application/zip",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".wav": "audio/wav",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
}
# Safe to show inside the app. SVG can carry scripts, so it is download-only.
INLINE = {
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
    "application/pdf",
    "text/plain",
    "audio/mpeg",
    "audio/mp4",
    "audio/wav",
    "video/mp4",
    "video/quicktime",
    "video/webm",
}
SIGNATURES = {
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/gif": (b"GIF87a", b"GIF89a"),
    "application/pdf": (b"%PDF-",),
    "application/zip": (b"PK\x03\x04", b"PK\x05\x06"),
}
CHUNK = 1024 * 1024


def _looks_right(mime: str, head: bytes) -> bool:
    if mime.startswith("application/vnd.openxmlformats"):
        mime = "application/zip"
    if mime == "image/webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    if mime in SIGNATURES:
        return any(
            sig in head[:1024] if mime == "application/pdf" else head.startswith(sig)
            for sig in SIGNATURES[mime]
        )
    if mime.startswith("text/") or mime == "application/json":
        return b"\x00" not in head
    return True


def clean_name(name: str) -> str:
    base = re.sub(r"[\x00-\x1f\x7f/\\:]", "_", os.path.basename(name.replace("\\", "/"))).strip(
        ". "
    )
    stem, ext = os.path.splitext(base or "file")
    return stem[: 255 - len(ext)] + ext


def path_for(config: Config, sha256: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{64}", sha256):
        raise NotFound("This file doesn't exist.")
    return config.uploads_dir / sha256[:2] / sha256


def store(db: Session, config: Config, name: str, stream: BinaryIO) -> File:
    name = clean_name(name)
    mime = ALLOWED.get(os.path.splitext(name)[1].lower())
    if mime is None:
        raise Invalid("Orbit doesn't accept this type of file.")
    limit = config.max_upload_mb * 1024 * 1024
    digest, size, head = hashlib.sha256(), 0, b""
    fd, tmp_name = tempfile.mkstemp(dir=config.uploads_dir, prefix=".incoming-")
    tmp = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as out:
            while chunk := stream.read(CHUNK):
                head = head or chunk[:2048]
                size += len(chunk)
                if size > limit:
                    raise TooLarge(f"Files can be at most {config.max_upload_mb} MB.")
                digest.update(chunk)
                out.write(chunk)
            out.flush()
            os.fsync(out.fileno())
        if size == 0:
            raise Invalid("This file is empty.")
        if not _looks_right(mime, head):
            raise Invalid("The file's contents don't match its extension.")
        sha256 = digest.hexdigest()
        target = path_for(config, sha256)
        if not target.exists():
            target.parent.mkdir(exist_ok=True)
            os.replace(tmp, target)
    finally:
        tmp.unlink(missing_ok=True)
    existing = db.scalar(select(File).where(File.sha256 == sha256))
    if existing:
        if existing.deleted_at:
            restore(db, existing.id)
        return existing
    state = "waiting" if extract.has_text(mime) else "none"
    record = File(name=name, mime=mime, size=size, sha256=sha256, text_state=state)
    db.add(record)
    db.flush()
    search.index(db, KIND, record.id, record.name, "")
    causes.happened(db, "file_added", record.id, record.name)
    db.commit()
    return record


def get(db: Session, file_id: str) -> File:
    record = db.get(File, file_id)
    if record is None:
        raise NotFound("This file doesn't exist.")
    return record


def listing(db: Session) -> list[File]:
    return list(
        db.scalars(select(File).where(File.deleted_at.is_(None)).order_by(File.created_at.desc()))
    )


def _named(db: Session, kind: str, ids) -> list[dict]:
    model = {"page": Page, "project": Project}[kind]
    label = Page.title if kind == "page" else Project.name
    rows = db.execute(select(model.id, label).where(model.id.in_(ids), model.deleted_at.is_(None)))
    return [{"kind": kind, "id": i, "title": t or "Untitled"} for i, t in rows]


def used_in(db: Session, record: File) -> list[dict]:
    """Where the file is shown. Things in the trash count, because they can come back."""
    here = f"%/files/{record.id}/%"
    pages = db.execute(
        select(Page.id, Page.title).where(
            or_(func.json(Page.content).like(here), Page.cover_file_id == record.id)
        )
    )
    canvases = db.execute(
        select(Canvas.id, Canvas.name).where(func.json(Canvas.cards).like(f"%{record.id}%"))
    )
    items = db.execute(
        select(InboxItem.id, InboxItem.title).where(
            InboxItem.file_id == record.id, InboxItem.status.in_(("waiting", "ready"))
        )
    )
    found = (("page", pages), ("canvas", canvases), ("inbox", items))
    return [{"kind": k, "id": i, "title": t or "Untitled"} for k, rows in found for i, t in rows]


def describe(db: Session, file_id: str) -> dict:
    record = get(db, file_id)
    links = db.scalars(select(FileLink).where(FileLink.file_id == file_id)).all()
    linked = [
        item
        for kind in ("page", "project")
        for item in _named(db, kind, [k.entity_id for k in links if k.kind == kind])
    ]
    return {
        **{
            k: getattr(record, k)
            for k in ("id", "name", "mime", "size", "created_at", "folder", "text_state", "problem")
        },
        "text": search.body(db, KIND, record.id),
        "links": linked,
        "used_in": used_in(db, record),
    }


def linked_to(db: Session, kind: str, entity_id: str) -> list[File]:
    return list(
        db.scalars(
            select(File)
            .join(FileLink, FileLink.file_id == File.id)
            .where(
                FileLink.kind == kind, FileLink.entity_id == entity_id, File.deleted_at.is_(None)
            )
            .order_by(File.name)
        )
    )


def update(db: Session, file_id: str, changes: dict) -> None:
    record = get(db, file_id)
    if changes.get("name") is not None:
        # The extension tells what is inside, so it stays.
        ext = os.path.splitext(record.name)[1]
        name = clean_name(changes["name"])
        record.name = clean_name(name if name.lower().endswith(ext.lower()) else name + ext)
        search.index(db, KIND, record.id, record.name, search.body(db, KIND, record.id))
    if changes.get("folder") is not None:
        record.folder = " ".join(changes["folder"].split())
    if changes.get("links") is not None:
        wanted = {(k["kind"], k["id"]) for k in changes["links"]}
        for kind in ("page", "project"):
            ids = {i for k, i in wanted if k == kind}
            if len(_named(db, kind, ids)) < len(ids):
                raise NotFound(f"This {kind} doesn't exist.")
        db.execute(delete(FileLink).where(FileLink.file_id == file_id))
        db.add_all(FileLink(file_id=file_id, kind=k, entity_id=i) for k, i in wanted)
    db.commit()


def _refuse_used(db: Session, record: File) -> None:
    if places := used_in(db, record):
        first = places[0]
        where = "your inbox" if first["kind"] == "inbox" else f"“{first['title']}”"
        more = f" and {len(places) - 1} more" if len(places) > 1 else ""
        raise Conflict(f"This file is shown in {where}{more}. Remove it there first.")


def trash(db: Session, file_id: str) -> None:
    record = get(db, file_id)
    _refuse_used(db, record)
    record.deleted_at = utcnow()
    search.remove(db, KIND, record.id)
    db.commit()


def restore(db: Session, file_id: str) -> None:
    record = get(db, file_id)
    if record.deleted_at is None:
        raise NotFound("This isn't in the trash.")
    record.deleted_at = None
    # What it says is read again.
    record.text_state = "waiting" if extract.has_text(record.mime) else "none"
    search.index(db, KIND, record.id, record.name, "")
    db.commit()


def delete_forever(db: Session, config: Config, file_id: str) -> None:
    record = get(db, file_id)
    if record.deleted_at is None:
        raise NotFound("This isn't in the trash.")
    _refuse_used(db, record)
    for item in db.scalars(select(InboxItem).where(InboxItem.file_id == file_id)):
        db.delete(item)  # Long since sorted, and nothing without its file.
    path = path_for(config, record.sha256)
    db.delete(record)
    db.commit()
    path.unlink(missing_ok=True)


def step(database: Database, config: Config) -> bool:
    """Read one waiting file. Returns whether there was one."""
    with database.read_session() as db:
        record = db.scalar(
            select(File)
            .where(File.text_state == "waiting", File.deleted_at.is_(None))
            .order_by(File.created_at)
            .limit(1)
        )
        if record is None:
            return False
        file_id, mime, path = record.id, record.mime, path_for(config, record.sha256)
    text, state, problem = "", "read", None
    if not extract.has_text(mime):
        state = "none"
    else:
        try:
            text = extract.text_of(path, mime)
        except Invalid as e:
            state, problem = "problem", str(e)
        except OSError:
            state, problem = "problem", "This file is missing from Orbit's data folder."
    with database.write_session() as db:
        record = db.get(File, file_id)
        if record is None or record.deleted_at:
            return True
        record.text_state, record.problem = state, problem
        search.index(db, KIND, record.id, record.name, text)
        db.commit()
    return True


def is_inline(mime: str) -> bool:
    return mime in INLINE


mimetypes.add_type("application/manifest+json", ".webmanifest")
