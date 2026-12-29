"""Turns "every Friday at five, write my weekly review" into an automation to look over."""

import re
from datetime import date
from typing import Any, Literal

from pydantic import Field, create_model

from app.ai.provider import complete_as
from app.ai.runtime import AiRuntime
from app.models import CustomDatabase, Project
from app.services import agents, causes, quickadd

DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
NAMES_TIME = re.compile(
    r"\bat \d|\d\s*[ap]\.?m\b|\d:\d\d|\bat (one|two|three|four|five|six|seven|eight|nine|ten|eleven"
    r"|twelve)\b",
    re.I,
)
PART_OF_DAY = {"morning": "09:00", "noon": "12:00", "afternoon": "14:00", "evening": "19:00"}

RULES = """Turn the user's wish into the parts of an automation.

starts: what starts it.
- schedule: a time of day, on some or all days.
- page_edited: a page was written or changed.
- task_created: a task was added.
- task_completed: a task was finished.
- inbox_added: something was put in the inbox.
- file_added: a file was uploaded.
- record_added: a row was added to one of the user's databases{databases}.
days: for a schedule, daily, weekdays, one day of the week, monthly, or once.
time: for a schedule, the time as HH:MM on a 24 hour clock, or empty if the user names none.
only_with_text, only_with_tag: only when the user limits it to pages or tasks with certain words \
or a certain tag. Otherwise empty.
does: what it does.
- backup: saves a backup of the workspace.
- task: adds a task or a reminder.
- page: makes an empty page.
- one of the agents:
{agents}
words: for a task or a page, its title. For an agent, what it should find out or pay attention \
to, in the user's words, or empty if it needs nothing more.
name: a name for the automation in two to five words."""


def draft(ai: AiRuntime, wish: str) -> dict[str, Any]:
    with ai.database.read_session() as db:
        known = {a.name: a.id for a in agents.listing(db)}
        about = "\n".join(f"  - {a.name}: {a.description}" for a in agents.listing(db))
        ready = {a.name for a in agents.listing(db) if a.begin_with}
        projects = {p.name.casefold(): p.id for p in db.query(Project) if p.deleted_at is None}
        bases = {d.name: d.id for d in db.query(CustomDatabase) if d.deleted_at is None}
    shape = create_model(
        "Parts",
        starts=(
            Literal["schedule", *causes.EVENTS],
            ...,
        ),
        days=(Literal["daily", "weekdays", *DAYS, "monthly", "once"], ...),
        time=(str, Field(default="", max_length=10)),
        only_with_text=(str, Field(default="", max_length=200)),
        only_with_tag=(str, Field(default="", max_length=100)),
        does=(Literal["backup", "task", "page", *known], ...),
        words=(str, Field(default="", max_length=1000)),
        name=(str, Field(max_length=200)),
    )
    names = f" ({', '.join(list(bases)[:20])})" if bases else ""
    messages = [
        {"role": "system", "content": RULES.format(agents=about, databases=names)},
        {"role": "user", "content": wish},
    ]
    parts = complete_as(ai.provider(), messages, shape, 400)
    unsure: list[str] = []
    said = wish.casefold()

    conditions = []
    if parts.starts == "schedule":
        repeat, start = _days(wish, parts.days, unsure)
        trigger = {"kind": "schedule", "repeat": repeat, "time": "09:00", "from": start}
        named = next((t for word, t in PART_OF_DAY.items() if word in said), None)
        if re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", parts.time) and NAMES_TIME.search(said):
            trigger["time"] = parts.time
        elif named:
            trigger["time"] = named
        else:
            unsure.append("You named no time, so it is set to 09:00.")
    else:
        trigger = {"kind": parts.starts}
        # A model likes to fill in every field. Only what the user said counts.
        marked = re.search(r"#([\w-]+)", wish)
        tag = marked[1] if marked else parts.only_with_tag.strip()
        if tag and tag.casefold() in said:
            conditions.append({"field": "tag", "value": tag})
        text = parts.only_with_text.strip()
        if text and text.casefold() in said and text.lstrip("#").casefold() != tag.casefold():
            conditions.append({"field": "text", "value": text})
        base = next((i for n, i in bases.items() if n.strip() and n.casefold() in said), None)
        if base and parts.starts == "record_added":
            conditions = [{"field": "database", "value": base}]
        project = next((i for n, i in projects.items() if f"project {n}" in said), None)
        if project and parts.starts in ("task_created", "task_completed"):
            conditions.append({"field": "project", "value": project})

    words = parts.words.strip()
    title = words[:1].upper() + words[1:] or parts.name
    if parts.starts != "schedule":
        # So that the user can tell what each one is about.
        title = f"{title}: {{title}}"
    if parts.does == "backup":
        action = {"kind": "backup"}
    elif parts.does == "task":
        action = {"kind": "task", "title": title, "due_in_days": 0}
    elif parts.does == "page":
        action = {"kind": "page", "title": title, "text": ""}
    else:
        # Agents that know what to do aren't told the wish again.
        action = {
            "kind": "agent",
            "agent_id": known[parts.does],
            "task": ""
            if parts.does in ready
            else words or ("" if parts.starts == "page_edited" else wish.strip()),
        }
        links = re.findall(r"https?://\S+", wish)
        for link in links:
            if link not in action["task"]:
                action["task"] = f"{action['task']} {link}".strip()
    return {
        "automation": {
            "name": parts.name.strip() or "New automation",
            "enabled": False,
            "trigger": trigger,
            "conditions": conditions,
            "actions": [action],
            "missed": "run",
        },
        "unsure": unsure,
    }


def _days(wish: str, guess: str, unsure: list[str]) -> tuple[str | None, str | None]:
    """The rule and the first day. What the words say plainly isn't left to the model."""
    today = date.today()
    if found := quickadd.find_repeat(wish, today):
        return found[0], None
    if (day := re.search(r"\b(\d{1,2})(st|nd|rd|th) of (each|every)", wish, re.I)) and (
        1 <= int(day[1]) <= 31
    ):
        return f"FREQ=MONTHLY;BYMONTHDAY={int(day[1])}", None
    if found := quickadd.find_date(wish, today):
        return None, found[0].isoformat()
    if guess in DAYS:
        return f"FREQ=WEEKLY;BYDAY={guess[:2].upper()}", None
    if guess == "once":
        unsure.append("Check the date it runs on.")
        return None, today.isoformat()
    if guess == "monthly":
        unsure.append("It runs on the first of the month. Change that if you like.")
        return "FREQ=MONTHLY;BYMONTHDAY=1", None
    if guess == "weekdays":
        return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", None
    return "FREQ=DAILY", None
