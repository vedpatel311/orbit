"""Automations: when something happens, or at a set time, do these things.

- A cause is written down in the same transaction as what caused it, so none is lost or doubled.
- An action and the note that it was done are stored together, so a retry never repeats one.
- What automations and agents make never starts an automation, so they can't go in circles.
"""

import logging
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Config
from app.core.db import Database, utcnow
from app.core.errors import Conflict, Invalid, NotFound, OrbitError
from app.models import Agent, AgentRun, Automation, AutomationRun, InboxItem, Page, Project, Task
from app.services import agents, backups, blocks, pages, recurrence, tags, tasks
from app.services.causes import ACTIVE, EVENTS, queue, quiet

log = logging.getLogger("orbit")

RETRY_AFTER = (timedelta(minutes=1), timedelta(minutes=10))
LATE = timedelta(minutes=10)


# --- Setting up --------------------------------------------------------------


def listing(db: Session) -> list[Automation]:
    return list(db.scalars(select(Automation).order_by(Automation.created_at)))


def get(db: Session, automation_id: str) -> Automation:
    if found := db.get(Automation, automation_id):
        return found
    raise NotFound("This automation doesn't exist any more.")


def create(db: Session, values: dict[str, Any]) -> Automation:
    automation = Automation(**values)
    _prepare(db, automation)
    db.add(automation)
    db.commit()
    return automation


def update(db: Session, automation_id: str, changes: dict[str, Any]) -> Automation:
    automation = get(db, automation_id)
    for key, value in changes.items():
        setattr(automation, key, value)
    _prepare(db, automation)
    if changes.get("enabled"):
        automation.problem = None
    if changes.get("enabled") is False:
        for run in _active(db, automation_id):
            _end(run, "cancelled")
    db.commit()
    return automation


def delete(db: Session, automation_id: str) -> None:
    db.delete(get(db, automation_id))
    db.commit()


def _prepare(db: Session, automation: Automation) -> None:
    """Checks that it can work, and sets when it runs next."""
    trigger = dict(automation.trigger)
    if trigger["kind"] == "schedule":
        trigger["repeat"] = recurrence.normalise(trigger.get("repeat"))
        trigger["from"] = trigger.get("from") or utcnow().astimezone().date().isoformat()
        if automation.conditions:
            raise Invalid("Conditions only work when something in Orbit starts the automation.")
    automation.trigger = trigger
    if not automation.actions:
        raise Invalid("Choose something for the automation to do.")
    for action in automation.actions:
        if action["kind"] == "agent":
            agent = agents.get(db, action["agent_id"])
            about_page = EVENTS.get(trigger["kind"], ("",))[0] == "page"
            if not (action.get("task") or "").strip() and not agent.begin_with and not about_page:
                raise Invalid(f"Tell the agent “{agent.name}” what to do.")
        elif action["kind"] in ("task", "page") and not (action.get("title") or "").strip():
            raise Invalid("Give what the automation makes a title.")
        if (project := action.get("project_id")) and db.get(Project, project) is None:
            raise Invalid("The project of this automation doesn't exist any more.")
    automation.next_run_at = _next(automation, utcnow()) if automation.enabled else None


def _next(automation: Automation, after: datetime) -> datetime | None:
    """The next time on the wall clock, whatever summer time does in between."""
    trigger = automation.trigger
    if trigger["kind"] != "schedule":
        return None
    start = datetime.combine(
        date.fromisoformat(trigger["from"]), time.fromisoformat(trigger["time"])
    )
    local = after.astimezone().replace(tzinfo=None)
    if trigger["repeat"] is None:
        found = start if start > local else None
    else:
        found = recurrence.parse(trigger["repeat"], start).after(local)
    return found.astimezone(UTC) if found else None


# --- Trying it out -----------------------------------------------------------


def run_now(db: Session, automation_id: str) -> AutomationRun:
    """Tries it out, for real, with the latest thing that could have started it."""
    automation = get(db, automation_id)
    if _active(db, automation_id):
        raise Conflict("This automation is running already.")
    now = utcnow()
    values: dict[str, Any] = {"reason": "You started it", "due_at": now}
    if event := EVENTS.get(automation.trigger["kind"]):
        found = _latest(db, automation)
        if found is None:
            raise Invalid("There is nothing in Orbit yet that fits this automation.")
        entity, title = found
        values |= {"kind": event[0], "entity_id": entity.id}
        values["reason"] = f"You started it with: {title or 'Untitled'}"[:300]
    run = queue(db, automation, cause=f"{automation.id}:you:{now.isoformat()}", **values)
    db.commit()
    if run is None:
        raise Invalid(automation.problem)
    return run


def _latest(db: Session, automation: Automation):
    event = automation.trigger["kind"]
    model = {"page": Page, "task": Task, "inbox": InboxItem}[EVENTS[event][0]]
    query = select(model).order_by(model.updated_at.desc()).limit(200)
    if model is not InboxItem:
        query = query.where(model.deleted_at.is_(None))
    if event == "task_completed":
        query = query.where(model.completed_at.is_not(None))
    for entity in db.scalars(query):
        if _fits(db, automation, EVENTS[event][0], entity):
            return entity, entity.title
    return None


def _entity(db: Session, kind: str | None, entity_id: str | None):
    model = {"page": Page, "task": Task, "inbox": InboxItem}.get(kind or "")
    entity = db.get(model, entity_id) if model else None
    return None if entity is None or getattr(entity, "deleted_at", None) else entity


def _fits(db: Session, automation: Automation, kind: str, entity) -> bool:
    for condition in automation.conditions:
        value = condition["value"]
        if condition["field"] == "text":
            body = {"page": "plain_text", "task": "description", "inbox": "original"}[kind]
            if value.casefold() not in f"{entity.title}\n{getattr(entity, body)}".casefold():
                return False
        elif condition["field"] == "tag":
            names = tags.for_entities(db, kind, [entity.id])[entity.id] if kind != "inbox" else []
            if value.lstrip("#").casefold() not in [n.casefold() for n in names]:
                return False
        elif getattr(entity, "project_id", None) != value:
            return False
    return True


# --- History -----------------------------------------------------------------


def runs(db: Session, automation_id: str | None = None, limit: int = 50) -> list[AutomationRun]:
    query = select(AutomationRun).order_by(AutomationRun.created_at.desc()).limit(limit)
    if automation_id:
        query = query.where(AutomationRun.automation_id == automation_id)
    return list(db.scalars(query))


def cancel(db: Session, run_id: str) -> AutomationRun:
    run = db.get(AutomationRun, run_id)
    if run is None:
        raise NotFound("This run doesn't exist any more.")
    if run.status in ACTIVE:
        for step in run.steps:
            if (made := step.get("agent_run_id")) and step["status"] == "running":
                agents.cancel(db, made)
        _end(run, "cancelled")
    db.commit()
    return run


def _active(db: Session, automation_id: str) -> list[AutomationRun]:
    query = select(AutomationRun).where(
        AutomationRun.automation_id == automation_id, AutomationRun.status.in_(ACTIVE)
    )
    return list(db.scalars(query))


def _end(run: AutomationRun, status: str, problem: str | None = None) -> None:
    run.status, run.problem, run.ended_at = status, problem, utcnow()


# --- Running -----------------------------------------------------------------


def step(database: Database, config: Config) -> bool:
    """Notes what is due by the clock, then takes each open run one action further."""
    now = utcnow()
    with database.write_session() as db:
        _check_clock(db, now)
        db.commit()
    with database.read_session() as db:
        ready = db.scalars(
            select(AutomationRun.id)
            .where(AutomationRun.status.in_(ACTIVE), AutomationRun.due_at <= now)
            .order_by(AutomationRun.due_at)
        ).all()
    moved = [_advance(database, config, run_id) for run_id in ready]
    return any(moved)


def _check_clock(db: Session, now: datetime) -> None:
    due = select(Automation).where(Automation.enabled, Automation.next_run_at <= now)
    for automation in db.scalars(due):
        planned = automation.next_run_at
        late = now - planned > LATE
        reason = f"It was {planned.astimezone():%H:%M on %A}"
        if late:
            reason += ", while Orbit wasn't running"
        cause = f"{automation.id}:at:{planned.isoformat()}"
        # Only the last missed time counts, not each day of a holiday.
        automation.next_run_at = _next(automation, now)
        if db.scalar(select(AutomationRun.id).where(AutomationRun.cause == cause)):
            continue
        run = queue(db, automation, cause=cause, reason=reason, due_at=now)
        if run and late and automation.missed == "skip":
            _end(run, "skipped", "Missed times are skipped, as you chose.")


def _advance(database: Database, config: Config, run_id: str) -> bool:
    """One action. Says whether something was done, so that waiting for an agent isn't busy."""
    try:
        return _act(database, config, run_id)
    except OrbitError as e:
        problem = e.message
    except Exception:
        log.exception("An automation failed")
        problem = "Something went wrong in Orbit. The log may say more."
    with database.write_session() as db:
        run = db.get(AutomationRun, run_id)
        if run is None or run.status not in ACTIVE:
            return True
        _failed(run, problem)
        db.commit()
    return True


def _failed(run: AutomationRun, problem: str) -> None:
    """Tries again later, from the action that failed."""
    n = next((i for i, s in enumerate(run.steps) if s["status"] != "done"), None)
    if n is not None:
        _note(run, n, status="failed", said=problem)
    run.attempts += 1
    if run.attempts > len(RETRY_AFTER):
        _end(run, "failed", problem)
    else:
        run.status, run.problem = "waiting", problem
        run.due_at = utcnow() + RETRY_AFTER[run.attempts - 1]


def _note(run: AutomationRun, n: int, **values: Any) -> None:
    run.steps = [*run.steps[:n], {**run.steps[n], **values}, *run.steps[n + 1 :]]


def _act(database: Database, config: Config, run_id: str) -> bool:
    with database.write_session() as db:
        quiet(db)
        run = db.get(AutomationRun, run_id)
        if run is None or run.status not in ACTIVE:
            return False
        automation = db.get(Automation, run.automation_id)
        entity = _entity(db, run.kind, run.entity_id)
        if not run.steps:
            if run.kind and entity is None:
                _end(run, "skipped", "What started it is gone.")
            elif run.kind and not _fits(db, automation, run.kind, entity):
                # Checked now and not before, as a page's tags may come after its text.
                db.delete(run)
            else:
                run.steps = [{**a, "status": "waiting"} for a in automation.actions]
                run.status = "running"
            db.commit()
            return True
        n = next((i for i, s in enumerate(run.steps) if s["status"] != "done"), None)
        if n is None:
            _end(run, "done")
            db.commit()
            return True
        run.status, action = "running", run.steps[n]
        if action["kind"] == "agent":
            busy = _agent(db, run, n, action, entity)
            db.commit()
            return busy
        if action["kind"] != "backup":
            _note(run, n, status="done", **_make(db, action, entity))
            db.commit()
            return True
        db.commit()
    made = backups.create(config, "automation")
    with database.write_session() as db:
        if (run := db.get(AutomationRun, run_id)) and run.status in ACTIVE:
            _note(run, n, status="done", said=f"Saved {made.name}")
            db.commit()
    return True


def _filled(text: str, entity) -> str:
    today = utcnow().astimezone()
    title = (entity.title or "Untitled") if entity is not None else ""
    return text.replace("{title}", title).replace("{date}", f"{today.day} {today:%B %Y}")


def _make(db: Session, action: dict, entity) -> dict:
    title = _filled(action["title"], entity).strip()[:500]
    if action["kind"] == "task":
        values: dict[str, Any] = {"title": title, "project_id": action.get("project_id")}
        if action.get("due_in_days") is not None:
            today = utcnow().astimezone().date()
            values["due_date"] = today + timedelta(days=action["due_in_days"])
        if isinstance(entity, Page):
            values["page_ids"] = [entity.id]
        task = tasks.create(db, values, commit=False)
        return {"said": f"Added the task “{title}”", "made": {"kind": "task", "id": task.id}}
    content = blocks.from_markdown(_filled(action.get("text") or "", entity))
    page = pages.create(db, title=title, content=content, commit=False)
    return {"said": f"Made the page “{title}”", "made": {"kind": "page", "id": page.id}}


def _agent(db: Session, run: AutomationRun, n: int, action: dict, entity) -> bool:
    """Starts the agent, or looks whether it has finished."""
    made = db.get(AgentRun, action["agent_run_id"]) if action.get("agent_run_id") else None
    if made is None or (action["status"] == "failed"):
        agent = db.get(Agent, action["agent_id"])
        if agent is None:
            _note(run, n, status="failed")
            _end(run, "failed", "The agent for this automation was deleted.")
            return True
        page_id = entity.id if isinstance(entity, Page) else None
        task = _filled(action.get("task") or "", entity)
        started = agents.start(db, agent.id, task, page_id, commit=False)
        _note(run, n, status="running", agent_run_id=started.id, said=f"{agent.name} is working")
        return True
    if made.status in agents.ACTIVE:
        return False
    if made.status == "done":
        said = {"said": "Finished", "made": {"kind": "run", "id": made.id}}
        _note(run, n, status="done", **said)
    elif made.status == "cancelled":
        _note(run, n, status="failed", said="You stopped the agent")
        _end(run, "cancelled")
    else:
        _failed(run, made.problem or "The agent failed.")
    return True
