"""Notes what happens in the workspace for the automations that wait for it.

Apart from the automations themselves, because pages and tasks call this and automations call them.
"""

from datetime import timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import utcnow
from app.models import Automation, AutomationRun

EVENTS = {
    "page_edited": ("page", "A page was edited"),
    "task_created": ("task", "A task was added"),
    "task_completed": ("task", "A task was completed"),
    "inbox_added": ("inbox", "Something was put in the inbox"),
    "file_added": ("file", "A file was added"),
    "record_added": ("record", "A row was added"),
}
# Writing comes in bursts, so an edited page is left alone for a while first.
# A new row starts empty and is filled in cell by cell.
SETTLE = {"page_edited": timedelta(minutes=5), "record_added": timedelta(minutes=2)}
MOST_AN_HOUR = 30
KEEP_RUNS = 100
ACTIVE = ("waiting", "running")


def quiet(db: Session) -> Session:
    """Marks a session whose work must not start automations."""
    db.info["quiet"] = True
    return db


def happened(db: Session, event: str, entity_id: str, title: str) -> None:
    """Notes what just happened for the automations that wait for it. The caller commits."""
    if db.info.get("quiet"):
        return
    kind, words = EVENTS[event]
    now = utcnow()
    due = now + SETTLE.get(event, timedelta())
    for automation in db.scalars(select(Automation).where(Automation.enabled)):
        if automation.trigger["kind"] != event:
            continue
        if event in SETTLE:
            waiting = db.scalar(
                select(AutomationRun).where(
                    AutomationRun.automation_id == automation.id,
                    AutomationRun.entity_id == entity_id,
                    AutomationRun.status == "waiting",
                    AutomationRun.attempts == 0,
                )
            )
            if waiting:
                waiting.due_at = due
                continue
        queue(
            db,
            automation,
            cause=f"{automation.id}:{event}:{entity_id}:{now.isoformat()}",
            reason=f"{words}: {title or 'Untitled'}"[:300],
            kind=kind,
            entity_id=entity_id,
            due_at=due,
        )


def queue(db: Session, automation: Automation, **values: Any) -> AutomationRun | None:
    lately = db.scalar(
        select(func.count())
        .select_from(AutomationRun)
        .where(
            AutomationRun.automation_id == automation.id,
            AutomationRun.created_at > utcnow() - timedelta(hours=1),
        )
    )
    if lately >= MOST_AN_HOUR:
        automation.enabled, automation.next_run_at = False, None
        automation.problem = (
            f"Orbit switched this off because it ran {MOST_AN_HOUR} times within an hour."
        )
        return None
    run = AutomationRun(automation_id=automation.id, **values)
    db.add(run)
    db.flush()
    old = select(AutomationRun).where(
        AutomationRun.automation_id == automation.id, AutomationRun.status.not_in(ACTIVE)
    )
    for past in db.scalars(old.order_by(AutomationRun.created_at.desc()).offset(KEEP_RUNS)):
        db.delete(past)
    return run
