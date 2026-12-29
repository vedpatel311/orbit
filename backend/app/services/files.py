"""Uploaded files: validated by content, stored under their hash, never by user path."""

import hashlib
import mimetypes
import os
import re
import tempfile
from pathlib import Path
from typing import BinaryIO

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Config
from app.core.errors import Invalid, NotFound, TooLarge
from app.models import File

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
        return existing
    record = File(name=name, mime=mime, size=size, sha256=sha256)
    db.add(record)
    db.commit()
    return record


def get(db: Session, file_id: str) -> File:
    record = db.get(File, file_id)
    if record is None:
        raise NotFound("This file doesn't exist.")
    return record


def is_inline(mime: str) -> bool:
    return mime in INLINE


mimetypes.add_type("application/manifest+json", ".webmanifest")
