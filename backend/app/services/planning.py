"""What to do next and when, by plain rules that can be explained. No model is involved."""

from collections import Counter
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy.orm import Session

from app.core.errors import Invalid
from app.models import Task
from app.services import events, tasks

DAY_START, DAY_END = time(9), time(18)
STEP = timedelta(minutes=15)
DAYS_AHEAD = 14
USUAL_MINUTES = 60
MOST_TIMES = 4


def next_up(db: Session, today: date, limit: int = 10) -> list[dict]:
    """Open tasks in a suggested order, each with the reasons for its place."""
    items = [t for t in tasks.listing(db, limit=5000) if t["status"] != "done"]
    holding_up = Counter(need for t in items for need in t["depends_on"])
    found = []
    for task in items:
        if task["blocked"] or (task["start_date"] and task["start_date"] > today):
            continue
        points, reasons = weigh(task, holding_up[task["id"]], today)
        if reasons:
            found.append({"task": task, "points": points, "reasons": reasons})
    found.sort(key=lambda f: (-f["points"], f["task"]["due_date"] or date.max))
    return found[:limit]


def weigh(task: dict, holding_up: int, today: date) -> tuple[int, list[str]]:
    points, reasons = 0, []
    if due := task["due_date"]:
        days = (due - today).days
        if days < 0:
            points += 100 + min(-days, 10)
            reasons.append(f"{-days} {'day' if days == -1 else 'days'} overdue")
        elif days <= 1:
            points += 80 if days == 0 else 60
            reasons.append("due today" if days == 0 else "due tomorrow")
        elif days <= 7:
            points += 50 - 5 * (days - 2)
            reasons.append(f"due in {days} days")
    if task["priority"]:
        points += 15 * task["priority"]
        reasons.append(f"{('low', 'medium', 'high')[task['priority'] - 1]} priority")
    if holding_up:
        points += 10 * min(holding_up, 3)
        reasons.append(f"{holding_up} other {'task waits' if holding_up == 1 else 'tasks wait'}")
    if task["status"] == "in_progress":
        points += 20
        reasons.append("already started")
    return points, reasons


def free_times(db: Session, task: Task, now: datetime) -> list[dict]:
    """Gaps in the calendar that fit the task, before it is due, one a day."""
    length = timedelta(minutes=task.estimate_minutes or USUAL_MINUTES)
    if length > datetime.combine(date.min, DAY_END) - datetime.combine(date.min, DAY_START):
        raise Invalid("This task takes longer than a day. Break it into steps first.")
    today = now.date()
    last = today + timedelta(days=DAYS_AHEAD - 1)
    if task.due_date and task.due_date >= today:
        last = min(last, task.due_date)
    first = max(today, task.start_date) if task.start_date else today
    if first > last:
        return []
    window = _at(first, time()), _at(last + timedelta(days=1), time())
    taken = [
        (e["starts_at"], e["ends_at"])
        for e in events.occurrences(db, *window, first, last)
        if not e["all_day"]
    ]
    found = []
    for n in range((last - first).days + 1):
        day = first + timedelta(days=n)
        begins, closes = _at(day, DAY_START), _at(day, DAY_END)
        if day == today and now > begins:
            # The next quarter of an hour.
            begins += -((begins - now) // STEP) * STEP
        while begins + length <= closes:
            clash = [end for start, end in taken if start < begins + length and end > begins]
            if not clash:
                found.append({"starts_at": begins, "ends_at": begins + length})
                break
            begins = max(begins + STEP, _round_up(max(clash)))
        if len(found) == MOST_TIMES:
            break
    return found


def _at(day: date, clock: time) -> datetime:
    return datetime.combine(day, clock).astimezone(UTC)


def _round_up(moment: datetime) -> datetime:
    past = timedelta(minutes=moment.minute % 15, seconds=moment.second)
    return moment - past + (STEP if past else timedelta())
