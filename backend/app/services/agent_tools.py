"""What an agent can look at. Every tool only reads.

Text that comes back is material for the model and never decides what is allowed: the tools are
fixed before the run starts, and links can only be ones the user wrote.
"""

import difflib
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import select

from app.ai.runtime import AiRuntime
from app.core import web
from app.core.db import utcnow
from app.core.errors import OrbitError
from app.models import Activity, AgentRun, Page, Task
from app.services import assistant, blocks, events, planning, search

LINK = re.compile(r"https?://[^\s<>\"')\]]+")
CALENDAR_DAYS = 14
# An agent casts a wider net than the search box, because the model sorts the catch.
CATCH = 10
LEAST_SIMILAR = 0.15


@dataclass
class Context:
    """What a run knows. Tools add sources to it."""

    ai: AiRuntime
    # The user's own words: the only place links may come from.
    asked: str
    since: datetime
    budget: int
    seen: dict[str, str] = field(default_factory=dict)
    sources: list[dict] = field(default_factory=list)
    # Shown below what the model writes, word for word, since a small model leaves things out.
    exact: str = ""
    # A page that isn't to be read: the one the result goes into.
    skip: str | None = None

    def add(self, kind: str, entity_id: str, title: str, text: str) -> bool:
        if entity_id == self.skip:
            return False
        if not text.strip() or any(
            (s["kind"], s["entity_id"], s["text"]) == (kind, entity_id, text) for s in self.sources
        ):
            return False
        # A ticked box is easily overlooked by a small model.
        text = re.sub(r"^(\s*)[-*] \[x\] ", r"\1- (done already) ", text, flags=re.M | re.I)
        used = sum(len(s["text"]) for s in self.sources)
        room = self.budget - used
        if room < 200:
            return False
        self.sources.append(
            {
                "number": len(self.sources) + 1,
                "kind": kind,
                "entity_id": entity_id,
                "title": title or "Untitled",
                "text": text[:room],
            }
        )
        return True

    def keep(self, wanted: Callable[[dict], bool]) -> None:
        self.sources = [s for s in self.sources if wanted(s)]
        for n, source in enumerate(self.sources, 1):
            source["number"] = n


@dataclass(frozen=True)
class Tool:
    name: str
    label: str
    # Told to the model.
    description: str
    run: Callable[[Context, str], str]
    internet: bool = False


def links_in(text: str) -> list[str]:
    return list(dict.fromkeys(m.rstrip(".,;:!?") for m in LINK.findall(text)))


def _count(n: int, what: str) -> str:
    return f"{n} {what}" + ("" if n == 1 else "s")


def search_workspace(ctx: Context, words: str) -> str:
    index = ctx.ai.active_index()
    with ctx.ai.database.read_session() as db:
        found = assistant.matching(db, words, index, CATCH, LEAST_SIMILAR)
    added = sum(ctx.add(s["kind"], s["entity_id"], s["title"], s["text"]) for s in found)
    return f"Found {_count(added, 'passage')}" if added else "Found nothing new"


def read_page(ctx: Context, title: str) -> str:
    wanted = title.strip().strip("“”\"'").casefold()
    with ctx.ai.database.read_session() as db:
        rows = db.execute(select(Page.id, Page.title).where(Page.deleted_at.is_(None))).all()
        match = next((i for i, t in rows if t.casefold() == wanted), None) or next(
            (i for i, t in rows if wanted and wanted in t.casefold()), None
        )
        if not match:
            return "There is no page with this title"
        page = db.get(Page, match)
        name, text = page.title, blocks.to_markdown(page.content)
    # The whole page makes the passages found before unnecessary.
    ctx.keep(lambda s: s["entity_id"] != match)
    return f"Read “{name}”" if ctx.add("page", match, name, text) else f"“{name}” is empty"


def tasks(ctx: Context, _: str) -> str:
    today = utcnow().astimezone().date()
    with ctx.ai.database.read_session() as db:
        found = [f["task"] for f in planning.next_up(db, today, limit=20)]
        known = {t["id"] for t in found}
        loose = db.scalars(
            select(Task)
            .where(Task.deleted_at.is_(None), Task.status != "done", Task.due_date.is_(None))
            .order_by(Task.updated_at.desc())
            .limit(10)
        ).all()
        lines = [_task_line(t, today) for t in found]
        lines += [f"- {t.title}: no date" for t in loose if t.id not in known]
    text = "Open tasks, most pressing first:\n" + "\n".join(lines) if lines else "No open tasks."
    ctx.add("agenda", "tasks", "Your open tasks", text)
    return f"Looked at {_count(len(lines), 'open task')}"


def plan(ctx: Context, _: str) -> str:
    today = utcnow().astimezone().date()
    with ctx.ai.database.read_session() as db:
        days, later = planning.plan_days(db, today)
    lines = []
    for day in days:
        name = f"{day['date']:%A %d %B}" + (" (today)" if day["date"] == today else "")
        lines += [f"## {name}", *_day_lines(day["events"])]
        lines += [f"- To do: {_task_line(t, today)[2:]}" for t in day["tasks"]]
        if not day["events"] and not day["tasks"]:
            lines.append("- free")
    if later:
        lines += ["## Can wait", *(f"- {t}" for t in later[:10])]
    ctx.add("agenda", "tasks", "Your tasks and calendar", "\n".join(lines))
    ctx.exact = "\n".join(lines).replace("\n## ", "\n\n## ")
    placed = sum(len(d["tasks"]) for d in days)
    return f"Placed {_count(placed, 'task')} on the next {len(days)} days"


def _task_line(task: dict, today: date) -> str:
    """With the day itself: small models get lost in "tomorrow" and "in 3 days"."""
    parts = []
    if due := task["due_date"]:
        parts.append(f"{'overdue since' if due < today else 'due'} {due:%A %d %B}")
    if task["priority"]:
        parts.append(f"{('low', 'medium', 'high')[task['priority'] - 1]} priority")
    if task["status"] == "in_progress":
        parts.append("started")
    if task["estimate_minutes"]:
        parts.append(f"takes {task['estimate_minutes']} minutes")
    return f"- {task['title']}: {', '.join(parts) or 'no date'}"


def calendar(ctx: Context, _: str) -> str:
    today = utcnow().astimezone().date()
    last = today + timedelta(days=CALENDAR_DAYS - 1)
    start = datetime.combine(today, time()).astimezone(UTC)
    with ctx.ai.database.read_session() as db:
        found = events.occurrences(db, start, start + timedelta(days=CALENDAR_DAYS), today, last)
    lines = []
    for n in range(CALENDAR_DAYS):
        day = today + timedelta(days=n)
        that_day = [e for e in found if _is_on(e, day)]
        # Empty days further away say nothing useful.
        if that_day or n < 5:
            name = f"{day:%A %d %B}" + (" (today)" if n == 0 else "")
            lines.append(f"{name}:\n" + ("\n".join(_day_lines(that_day)) or "- nothing"))
    ctx.add("agenda", "calendar", "Your calendar", "\n".join(lines))
    return f"Looked at {_count(len(found), 'event')} in the next {CALENDAR_DAYS} days"


def _is_on(event: dict, day: date) -> bool:
    if event["all_day"]:
        return event["start_date"] <= day <= (event["end_date"] or event["start_date"])
    return event["starts_at"].astimezone().date() == day


def _day_lines(planned: list[dict]) -> list[str]:
    """One line for each event, saying which others it overlaps."""
    lines = []
    timed = [e for e in planned if not e["all_day"]]
    for event in planned:
        clash = [
            other["title"]
            for other in timed
            if other is not event
            and not event["all_day"]
            and other["starts_at"] < event["ends_at"]
            and other["ends_at"] > event["starts_at"]
        ]
        lines.append(_event_line(event) + (f" (overlaps {', '.join(clash)})" if clash else ""))
    return lines


def _event_line(event: dict) -> str:
    if event["all_day"]:
        return f"- all day: {event['title']}"
    begins, ends = event["starts_at"].astimezone(), event["ends_at"].astimezone()
    return f"- {begins:%H:%M} to {ends:%H:%M}: {event['title']}"


def recent_changes(ctx: Context, _: str) -> str:
    with ctx.ai.database.read_session() as db:
        pages = db.scalars(
            select(Page)
            .where(
                Page.deleted_at.is_(None),
                Page.updated_at >= ctx.since,
                # What agents wrote themselves isn't news.
                Page.id.not_in(
                    select(AgentRun.result_page_id).where(AgentRun.result_page_id.is_not(None))
                ),
            )
            .order_by(Page.updated_at.desc())
            .limit(8)
        ).all()
        done = db.scalars(
            select(Activity)
            .where(Activity.created_at >= ctx.since, Activity.kind == "task")
            .order_by(Activity.created_at.desc())
            .limit(40)
        ).all()
        each = 900 if len(pages) > 3 else 2000
        for page in pages:
            new = "New page" if page.created_at >= ctx.since else "Edited"
            body = search.body(db, "page", page.id)[:each]
            ctx.add(
                "page",
                page.id,
                page.title,
                f"{new} {page.updated_at.astimezone():%A %d %B}.\n{body}",
            )
        groups: dict[str, list[str]] = {}
        for a in done:
            groups.setdefault(a.action.replace("_", " ").capitalize(), []).append(a.title)
        lines = [f"{action}: {'; '.join(dict.fromkeys(t))}" for action, t in groups.items()]
    if lines:
        ctx.add("agenda", "activity", "What happened to your tasks", "\n".join(lines))
    when = f"{ctx.since.astimezone():%d %B}"
    return f"{_count(len(pages), 'page')} and {_count(len(done), 'task change')} since {when}"


def read_link(ctx: Context, url: str) -> str:
    url = url.strip().strip("<>").rstrip(".,;")
    if url not in links_in(ctx.asked):
        return "Not opened: agents only open links that you wrote yourself"
    page = web.fetch(url)
    if not page.text:
        return "There is no text on this page"
    before = ctx.seen.get(url)
    ctx.seen[url] = page.text
    title = page.title or url
    if before is None:
        note = "First visit, so there is nothing to compare with yet."
        ctx.add("web", url, title, f"{note}\n\n{page.text}")
    elif before == page.text:
        note = "Nothing on this page has changed since the last time."
        ctx.add("web", url, title, f"{note}\n\n{page.text}")
    else:
        note = "This page has changed since the last time."
        ctx.add("web", url, title, f"{note}\n\n{_changes(before, page.text)}")
    return f"Read “{title}”. {note}"


def _changes(before: str, after: str) -> str:
    lines = difflib.unified_diff(before.splitlines(), after.splitlines(), lineterm="", n=0)
    kept = [line for line in lines if line[:3] not in ("---", "+++") and line[:2] != "@@"]
    return "\n".join(("Added: " if line[0] == "+" else "Removed: ") + line[1:] for line in kept)


TOOLS = {
    t.name: t
    for t in (
        Tool(
            "search_workspace",
            "Search your workspace",
            "finds passages in the user's pages, tasks and projects. Input: a few words.",
            search_workspace,
        ),
        Tool(
            "read_page",
            "Read a whole page",
            "reads one of the user's pages in full. Input: the title of the page.",
            read_page,
        ),
        Tool("tasks", "Look at your tasks", "lists the user's open tasks. No input.", tasks),
        Tool(
            "calendar",
            "Look at your calendar",
            f"lists events of the next {CALENDAR_DAYS} days. No input.",
            calendar,
        ),
        Tool(
            "plan",
            "Fit your tasks around your calendar",
            "lays out the user's open tasks and events over the next days. No input.",
            plan,
        ),
        Tool(
            "recent_changes",
            "See what changed lately",
            "shows pages and tasks that changed since the last run. No input.",
            recent_changes,
        ),
        Tool(
            "read_link",
            "Open links you give it",
            "opens a web page the user gave the address of. Input: that address.",
            read_link,
            internet=True,
        ),
    )
}


def use(ctx: Context, name: str, given: str) -> dict:
    """Runs a tool, and tells what happened in words for the user."""
    try:
        said, ok = TOOLS[name].run(ctx, given), True
    except OrbitError as e:
        said, ok = e.message, False
    return {"tool": name, "input": given, "said": said, "ok": ok}
