"""Living pages: an agent rewrites its own part of a page, and nothing else.

Every block Orbit writes carries a fingerprint of its text in its id. A block that still matches
is Orbit's and gives way to the next text. One that doesn't was changed by the user and stays, as
does everything the user added. The ids are part of the page, so this also holds for a version
brought back from the history.
"""

import hashlib
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import Database, new_id, utcnow
from app.core.errors import Conflict, Invalid, NotFound, OrbitError
from app.models import AgentRun, LivingPage, Page, PageRevision
from app.services import agents, blocks, causes, pages, recurrence

MARK = "live-"
# A page isn't rewritten under someone's hands, unless they asked for it.
SETTLE = timedelta(minutes=2)
RETRY_AFTER = timedelta(minutes=30)
RETRIES = 3


# --- What belongs to Orbit ---------------------------------------------------


def _print(block: dict) -> str:
    # The Markdown, because the editor fills in defaults that change nothing.
    return hashlib.sha256(blocks.to_markdown([block]).strip().encode()).hexdigest()[:16]


def mark(content: list[dict]) -> list[dict]:
    return [{**b, "id": f"{MARK}{_print(b)}-{new_id()[:8]}"} for b in content]


def is_ours(block: dict) -> bool:
    return str(block.get("id", "")).startswith(f"{MARK}{_print(block)}-")


def merge(content: list[dict], fresh: list[dict]) -> list[dict]:
    """Puts `fresh` where Orbit's part was, or at the end."""
    at = next((n for n, block in enumerate(content) if is_ours(block)), len(content))
    kept = [b for b in content if not is_ours(b)]
    # An empty last line is where the editor leaves the cursor, not something written.
    while at == len(content) and kept and _empty(kept[-1]):
        kept.pop()
        at -= 1
    return [*kept[:at], *fresh, *kept[at:]]


def _empty(block: dict) -> bool:
    return (
        block.get("type") == "paragraph" and not block.get("content") and not block.get("children")
    )


# --- Setting up --------------------------------------------------------------


def find(db: Session, page_id: str) -> LivingPage | None:
    pages.get(db, page_id)
    return db.scalar(select(LivingPage).where(LivingPage.page_id == page_id))


def get(db: Session, page_id: str) -> LivingPage:
    if found := find(db, page_id):
        return found
    raise NotFound("This page isn't kept up to date.")


def describe(db: Session, page_id: str) -> dict[str, Any] | None:
    living = find(db, page_id)
    if living is None:
        return None
    run = db.get(AgentRun, living.shown_run_id) if living.shown_run_id else None
    return {
        "agent_id": living.agent_id,
        "agent": agents.get(db, living.agent_id).name,
        "task": living.task,
        "repeat": living.repeat,
        "time": living.time,
        "paused": living.paused,
        "next_run_at": living.next_run_at,
        "refreshing": living.run_id is not None,
        "refreshed_at": living.refreshed_at,
        "problem": living.problem,
        "can_undo": living.undo_revision_id is not None,
        "shown_run_id": living.shown_run_id,
        "sources": len(run.sources) if run else 0,
        "page_version": db.get(Page, page_id).version,
    }


def set_up(db: Session, page_id: str, values: dict[str, Any]) -> None:
    living = find(db, page_id) or LivingPage(page_id=page_id)
    for key, value in values.items():
        setattr(living, key, value)
    living.task = living.task.strip()
    agent = agents.get(db, living.agent_id)
    if not living.task and not agent.begin_with:
        raise Invalid(f"Tell the agent “{agent.name}” what to keep up to date.")
    living.repeat = recurrence.normalise(living.repeat)
    living.problem, living.failures = None, 0
    _plan(living)
    db.add(living)
    db.commit()


def stop(db: Session, page_id: str) -> None:
    """The page stays as it is, and from now on is the user's alone."""
    living = get(db, page_id)
    _drop_work(db, living)
    db.delete(living)
    db.commit()


def refresh(db: Session, page_id: str) -> None:
    living = get(db, page_id)
    if living.run_id is None:
        _begin(db, living)
    # Someone is waiting now, even if the clock began it.
    living.by_hand = True
    db.commit()


def undo(db: Session, page_id: str) -> None:
    """Brings back Orbit's part as it was before the last refresh. The user's text stays."""
    living = get(db, page_id)
    before = db.get(PageRevision, living.undo_revision_id) if living.undo_revision_id else None
    if before is None:
        raise Conflict("There is no earlier text to go back to.")
    _drop_work(db, living)
    page = pages.get(db, page_id)
    old = [b for b in before.content if is_ours(b)]
    pages.replace(db, page, merge(page.content, old), "before_restore")
    living.undo_revision_id = living.shown_run_id = None
    db.commit()


def _drop_work(db: Session, living: LivingPage) -> None:
    if living.run_id:
        agents.cancel(db, living.run_id)
        living.run_id = None


def _plan(living: LivingPage) -> None:
    living.next_run_at = None
    if living.repeat and not living.paused:
        now = utcnow()
        day = now.astimezone().date().isoformat()
        living.next_run_at = recurrence.next_time(living.repeat, day, living.time, now)


def _begin(db: Session, living: LivingPage) -> None:
    run = agents.start(db, living.agent_id, living.task, into_page_id=living.page_id, commit=False)
    living.run_id, living.by_hand = run.id, False


# --- Refreshing --------------------------------------------------------------


def step(database: Database) -> bool:
    now = utcnow()
    with database.read_session() as db:
        alive = select(LivingPage.id).join(Page).where(Page.deleted_at.is_(None))
        due = db.scalars(alive.where(LivingPage.next_run_at <= now)).all()
        working = db.scalars(alive.where(LivingPage.run_id.is_not(None))).all()
    moved = False
    for living_id in due:
        with database.write_session() as db:
            living = db.get(LivingPage, living_id)
            if living is None or living.next_run_at is None or living.next_run_at > now:
                continue
            _plan(living)
            if living.run_id is None:
                try:
                    _begin(db, living)
                except OrbitError as e:
                    _failed(living, e.message)
            db.commit()
            moved = True
    for living_id in working:
        with database.write_session() as db:
            causes.quiet(db)
            if (living := db.get(LivingPage, living_id)) and living.run_id:
                moved = _take_over(db, living) or moved
                db.commit()
    return moved


def _take_over(db: Session, living: LivingPage) -> bool:
    run = db.get(AgentRun, living.run_id)
    if run is None or run.status == "cancelled":
        living.run_id = None
        return True
    if run.status in agents.ACTIVE:
        return False
    if run.status != "done":
        living.run_id = None
        _failed(living, run.problem or "The agent failed.")
        return True
    if not run.sources:
        living.run_id = None
        _failed(living, "The agent found nothing to write about.")
        return True
    page = db.get(Page, living.page_id)
    if not living.by_hand and utcnow() - page.updated_at < SETTLE:
        return False
    fresh = mark(agents.as_page(run))
    before = pages.replace(db, page, merge(page.content, fresh), "living")
    living.undo_revision_id = before.id if living.refreshed_at else None
    living.shown_run_id, living.run_id = run.id, None
    living.refreshed_at = utcnow()
    living.problem, living.failures = None, 0
    return True


def _failed(living: LivingPage, problem: str) -> None:
    """The text stays. A planned refresh is tried again a few times, sooner than planned."""
    living.problem = problem
    living.failures += 1
    if living.next_run_at and living.failures <= RETRIES:
        living.next_run_at = min(living.next_run_at, utcnow() + RETRY_AFTER)
