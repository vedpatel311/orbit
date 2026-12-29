"""Databases the user designs."""

import re

from fastapi import APIRouter, Response, UploadFile

from app.api.deps import Ai, Db
from app.schemas.databases import (
    DatabaseIn,
    DatabaseOut,
    DatabasePatch,
    DatabaseSummary,
    RecordIn,
    RecordOut,
    RecordPatch,
    Wish,
)
from app.services import database_csv, database_draft, databases

router = APIRouter(prefix="/databases", tags=["databases"])
records_api = APIRouter(prefix="/records", tags=["databases"])


@router.get("", response_model=list[DatabaseSummary])
def list_databases(db: Db):
    return databases.listing(db)


@router.post("", response_model=DatabaseOut, status_code=201)
def create_database(body: DatabaseIn, db: Db):
    return databases.describe(db, databases.create(db, body.model_dump()))


@router.post("/draft", response_model=DatabaseIn)
def draft_database(body: Wish, ai: Ai):
    return database_draft.draft(ai, body.text)


@router.post("/import", response_model=DatabaseOut, status_code=201)
def import_csv(file: UploadFile, db: Db):
    data = file.file.read(database_csv.MOST_BYTES + 1)
    return databases.describe(db, database_csv.load(db, file.filename or "Imported", data))


@router.get("/{database_id}", response_model=DatabaseOut)
def get_database(database_id: str, db: Db):
    return databases.describe(db, databases.get(db, database_id))


@router.patch("/{database_id}", response_model=DatabaseOut)
def update_database(database_id: str, body: DatabasePatch, db: Db):
    changes = body.model_dump(exclude_none=True, exclude={"lose_values"})
    # Inner nulls mean something, so the lists are taken whole.
    changes |= {k: body.model_dump()[k] for k in ("properties", "views") if k in changes}
    return databases.describe(db, databases.update(db, database_id, changes, body.lose_values))


@router.delete("/{database_id}", status_code=204)
def delete_database(database_id: str, db: Db):
    databases.delete(db, database_id)


@router.get("/{database_id}/export.csv")
def export_csv(database_id: str, db: Db):
    database = databases.get(db, database_id)
    name = re.sub(r"[^\w -]", "", database.name, flags=re.ASCII).strip() or "database"
    return Response(
        # The mark at the start makes Excel read it as Unicode.
        "\ufeff" + database_csv.export(db, database),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}.csv"'},
    )


@router.post("/{database_id}/records", response_model=RecordOut, status_code=201)
def create_record(database_id: str, body: RecordIn, db: Db):
    record = databases.create_record(db, database_id, body.title, body.values)
    return databases.describe_record(databases.get(db, database_id), record)


@records_api.get("/{record_id}", response_model=RecordOut)
def get_record(record_id: str, db: Db):
    record = databases.get_record(db, record_id)
    return databases.describe_record(databases.get(db, record.database_id), record)


@records_api.patch("/{record_id}", response_model=RecordOut)
def update_record(record_id: str, body: RecordPatch, db: Db):
    record = databases.update_record(db, record_id, body.model_dump(exclude_unset=True))
    return databases.describe_record(databases.get(db, record.database_id), record)


@records_api.delete("/{record_id}", status_code=204)
def delete_record(record_id: str, db: Db):
    databases.delete_record(db, record_id)
