import re

from fastapi import APIRouter, Response
from fastapi.responses import JSONResponse

from app.api.deps import Db
from app.schemas.core import (
    Backlink,
    MarkdownImport,
    PageCreate,
    PageMeta,
    PageMove,
    PageOut,
    PageSave,
    PageSummary,
    RevisionOut,
    RevisionSummary,
)
from app.services import blocks, pages

router = APIRouter(prefix="/pages", tags=["pages"])


@router.get("", response_model=list[PageSummary])
def list_pages(db: Db):
    return pages.tree(db)


@router.post("", response_model=PageOut, status_code=201)
def create_page(body: PageCreate, db: Db):
    return pages.create(db, **body.model_dump())


@router.post("/import/markdown", response_model=PageOut, status_code=201)
def import_markdown(body: MarkdownImport, db: Db):
    content, title = blocks.from_markdown(body.markdown), body.title
    first = content[0] if content else None
    # A leading H1 is the document's title, so it isn't repeated in the body.
    if first and first["type"] == "heading" and first["props"]["level"] == 1:
        heading = blocks.inline_text(first["content"])[:500]
        if not title or title == heading:
            title, content = heading, content[1:]
    return pages.create(db, title=title, parent_id=body.parent_id, content=content)


@router.get("/trash", response_model=list[PageSummary])
def list_trash(db: Db):
    return pages.trashed(db)


@router.post("/trash/{page_id}/restore", response_model=PageOut)
def restore_page(page_id: str, db: Db):
    return pages.restore(db, page_id)


@router.delete("/trash/{page_id}", status_code=204)
def delete_forever(page_id: str, db: Db):
    pages.delete_forever(db, page_id)


@router.get("/{page_id}", response_model=PageOut)
def get_page(page_id: str, db: Db):
    return pages.get(db, page_id)


@router.put("/{page_id}", response_model=PageOut)
def save_page(page_id: str, body: PageSave, db: Db):
    return pages.save(db, page_id, **body.model_dump())


@router.patch("/{page_id}", response_model=PageOut)
def update_page(page_id: str, body: PageMeta, db: Db):
    return pages.update_meta(db, page_id, body.model_dump(exclude_unset=True))


@router.delete("/{page_id}", status_code=204)
def trash_page(page_id: str, db: Db):
    pages.trash(db, page_id)


@router.post("/{page_id}/opened", status_code=204)
def opened(page_id: str, db: Db):
    pages.mark_opened(db, page_id)


@router.post("/{page_id}/move", response_model=PageOut)
def move_page(page_id: str, body: PageMove, db: Db):
    return pages.move(db, page_id, body.parent_id, body.index)


@router.post("/{page_id}/duplicate", response_model=PageOut, status_code=201)
def duplicate_page(page_id: str, db: Db):
    return pages.duplicate(db, page_id)


@router.get("/{page_id}/backlinks", response_model=list[Backlink])
def page_backlinks(page_id: str, db: Db):
    return pages.backlinks(db, page_id)


@router.get("/{page_id}/revisions", response_model=list[RevisionSummary])
def page_revisions(page_id: str, db: Db):
    return pages.revisions(db, page_id)


@router.get("/{page_id}/revisions/{revision_id}", response_model=RevisionOut)
def page_revision(page_id: str, revision_id: str, db: Db):
    return pages.get_revision(db, page_id, revision_id)


@router.post("/{page_id}/revisions/{revision_id}/restore", response_model=PageOut)
def restore_page_revision(page_id: str, revision_id: str, db: Db):
    return pages.restore_revision(db, page_id, revision_id)


def _attachment(title: str, ext: str) -> dict[str, str]:
    name = re.sub(r"[^A-Za-z0-9 _-]+", "", title).strip() or "page"
    return {"Content-Disposition": f'attachment; filename="{name[:80]}.{ext}"'}


@router.get("/{page_id}/export/markdown", response_class=Response)
def export_markdown(page_id: str, db: Db):
    page = pages.get(db, page_id)
    text = f"# {page.title or 'Untitled'}\n\n{blocks.to_markdown(page.content)}"
    return Response(text, media_type="text/markdown", headers=_attachment(page.title, "md"))


@router.get("/{page_id}/export/json", response_class=JSONResponse)
def export_json(page_id: str, db: Db):
    page = pages.get(db, page_id)
    body = {
        "format": "orbit-page",
        "version": 1,
        "title": page.title,
        "icon": page.icon,
        "content": page.content,
    }
    return JSONResponse(body, headers=_attachment(page.title, "json"))
