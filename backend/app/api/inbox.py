"""The inbox. Adding is instant; reading happens in the background."""

from fastapi import APIRouter, UploadFile

from app.api.deps import Ai, Conf, Db
from app.core import web
from app.core.errors import Invalid
from app.schemas.inbox import InboxChoice, InboxOut, InboxText
from app.services import files, inbox

router = APIRouter(prefix="/inbox", tags=["inbox"])


@router.get("", response_model=list[InboxOut])
def list_items(db: Db, done: bool = False):
    return inbox.listing(db, done)


@router.get("/count")
def count_items(db: Db) -> int:
    return inbox.count(db)


@router.post("", response_model=InboxOut, status_code=201)
def add_text(body: InboxText, db: Db):
    return inbox.describe(db, inbox.add_text(db, body.text))


@router.post("/files", response_model=InboxOut, status_code=201)
def add_file(file: UploadFile, db: Db, config: Conf):
    stored = files.store(db, config, file.filename or "file", file.file)
    return inbox.describe(db, inbox.add_file(db, stored))


@router.post("/{item_id}/open-link", response_model=InboxOut)
def open_link(item_id: str, ai: Ai):
    """The only thing here that uses the internet, and only when the user asks for it."""
    with ai.database.read_session() as db:
        item = inbox.get(db, item_id)
        if item.kind != "link" or item.status not in inbox.OPEN:
            raise Invalid("There is no link to open here.")
        url = item.original
    page = web.fetch(url)
    if not page.text:
        raise Invalid("Orbit found no text on this page. It may need a browser to show it.")
    with ai.database.write_session() as db:
        item = inbox.get(db, item_id)
        if item.status in inbox.OPEN:
            inbox.read_again(db, item, title=page.title or item.title, text=page.text)
        return inbox.describe(db, item)


@router.post("/{item_id}/file", response_model=InboxOut)
def file_away(item_id: str, body: InboxChoice, db: Db):
    return inbox.describe(db, inbox.file_away(db, item_id, body.model_dump()))


@router.post("/{item_id}/undo", response_model=InboxOut)
def undo(item_id: str, db: Db):
    return inbox.describe(db, inbox.undo(db, item_id))


@router.post("/{item_id}/archive", response_model=InboxOut)
def archive(item_id: str, db: Db):
    return inbox.describe(db, inbox.archive(db, item_id))


@router.delete("/{item_id}", status_code=204)
def delete(item_id: str, db: Db):
    inbox.delete(db, item_id)
