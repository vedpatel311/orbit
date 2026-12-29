"""Search, files, preferences, backups and health."""

from fastapi import APIRouter, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, select

from app.api.deps import Ai, Conf, Db
from app.core.errors import NotFound
from app.models import Page
from app.schemas.core import (
    BackupOut,
    BackupSchedule,
    FileDetail,
    FileOut,
    FilePatch,
    Health,
    LinkKind,
    Preferences,
    PreferencesPatch,
    SearchHit,
)
from app.services import backup_schedule, backups, files, preferences, search

VERSION = "0.1.0"
router = APIRouter()


@router.get("/health", response_model=Health, tags=["health"])
def health(db: Db, config: Conf):
    count = db.scalar(select(func.count()).select_from(Page).where(Page.deleted_at.is_(None)))
    return Health(status="ok", version=VERSION, pages=count, data_dir=str(config.data_dir))


@router.get("/search", response_model=list[SearchHit], tags=["search"])
def run_search(
    db: Db,
    ai: Ai,
    q: str = Query(max_length=300),
    kind: list[str] | None = Query(None),
    limit: int = Query(20, ge=1, le=100),
):
    return search.search(db, q, kind, limit, ai.active_index())


@router.post("/files", response_model=FileOut, status_code=201, tags=["files"])
def upload(file: UploadFile, db: Db, config: Conf):
    return files.store(db, config, file.filename or "file", file.file)


@router.get("/files", response_model=list[FileOut], tags=["files"])
def list_files(db: Db, linked_kind: LinkKind | None = None, linked_id: str = ""):
    """Every file, or those the user put with a page or project."""
    return files.linked_to(db, linked_kind, linked_id) if linked_kind else files.listing(db)


@router.get("/files/{file_id}", response_model=FileDetail, tags=["files"])
def file_info(file_id: str, db: Db):
    return files.describe(db, file_id)


@router.patch("/files/{file_id}", response_model=FileDetail, tags=["files"])
def update_file(file_id: str, body: FilePatch, db: Db):
    files.update(db, file_id, body.model_dump())
    return files.describe(db, file_id)


@router.delete("/files/{file_id}", status_code=204, tags=["files"])
def trash_file(file_id: str, db: Db):
    files.trash(db, file_id)


@router.get("/files/{file_id}/content", response_class=FileResponse, tags=["files"])
def file_content(file_id: str, db: Db, config: Conf, download: bool = False):
    record = files.get(db, file_id)
    path = files.path_for(config, record.sha256)
    if not path.is_file():
        raise NotFound("This file is missing from Orbit's data folder.")
    inline = files.is_inline(record.mime) and not download
    headers = {"Cache-Control": "private, max-age=31536000, immutable"}
    if record.mime != "application/pdf":  # The browser's PDF viewer can't run sandboxed.
        headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return FileResponse(
        path,
        media_type=record.mime,
        filename=record.name,
        headers=headers,
        content_disposition_type="inline" if inline else "attachment",
    )


@router.get("/settings", response_model=Preferences, tags=["settings"])
def get_settings(db: Db):
    return preferences.load(db)


@router.patch("/settings", response_model=Preferences, tags=["settings"])
def patch_settings(body: PreferencesPatch, db: Db):
    return preferences.update(db, body.model_dump(exclude_unset=True, exclude_none=True))


@router.get("/backups", response_model=list[BackupOut], tags=["backups"])
def list_backups(config: Conf):
    return backups.listing(config)


@router.post("/backups", response_model=BackupOut, status_code=201, tags=["backups"])
def create_backup(config: Conf):
    name = backups.create(config).name
    return next(b for b in backups.listing(config) if b["name"] == name)


@router.get("/backups/schedule", response_model=BackupSchedule, tags=["backups"])
def schedule_state(db: Db):
    return BackupSchedule(problem=(backup_schedule.problem(db) or {}).get("said"))


@router.get("/backups/{name}/download", response_class=FileResponse, tags=["backups"])
def download_backup(name: str, config: Conf):
    return FileResponse(backups.resolve(config, name), filename=name)
