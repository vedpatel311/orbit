"""A deliberately small subset of iCalendar RRULEs, shared by tasks and events."""

from datetime import UTC, date, datetime, time, timedelta

from dateutil.rrule import rrule, rrulestr

from app.core.errors import Invalid

FREQUENCIES = {"DAILY", "WEEKLY", "MONTHLY", "YEARLY"}
PARTS = {"FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "BYMONTH", "BYSETPOS", "COUNT", "UNTIL", "WKST"}
MAX_OCCURRENCES = 1000


def normalise(rule: str | None) -> str | None:
    """Validate a rule. Refuses anything finer than daily, which could expand without end."""
    if not rule or not rule.strip():
        return None
    text = rule.strip().upper().removeprefix("RRULE:")
    parts = dict(p.partition("=")[::2] for p in text.split(";") if p)
    if parts.get("FREQ") not in FREQUENCIES or not set(parts) <= PARTS:
        raise Invalid("Orbit doesn't support this way of repeating.")
    if "UNTIL" in parts:
        parts["UNTIL"] = parts["UNTIL"][:8]  # A plain date; times are compared on the wall clock.
    text = ";".join(f"{k}={v}" for k, v in parts.items())
    try:
        parse(text, datetime(2024, 1, 1))
    except (ValueError, TypeError, KeyError) as exc:
        raise Invalid("Orbit can't read this repeat rule.") from exc
    return text


def parse(rule: str, start: datetime) -> rrule:
    if "UNTIL=" in rule:
        # Include every occurrence on the last day, whatever its time.
        head, _, tail = rule.partition("UNTIL=")
        rule = f"{head}UNTIL={tail[:8]}T235959{tail[8:]}"
    return rrulestr(rule, dtstart=start)


def between(rule: str, start: datetime, after: datetime, before: datetime) -> list[datetime]:
    """Occurrences with after <= occurrence < before, on the wall clock."""
    found = []
    for occurrence in parse(rule, start).xafter(after, inc=True):
        if occurrence >= before or len(found) >= MAX_OCCURRENCES:
            break
        found.append(occurrence)
    return found


def next_time(rule: str | None, first: str, clock: str, after: datetime) -> datetime | None:
    """The next moment, always at the same time on the wall clock. No rule means only once."""
    start = datetime.combine(date.fromisoformat(first), time.fromisoformat(clock))
    local = after.astimezone().replace(tzinfo=None)
    found = parse(rule, start).after(local) if rule else (start if start > local else None)
    return found.astimezone(UTC) if found else None


def next_date(rule: str, current: date, today: date) -> date | None:
    """The next date after both the current one and yesterday, so none lands in the past."""
    start = datetime.combine(current, time())
    after = max(start, datetime.combine(today - timedelta(days=1), time()))
    following = parse(rule, start).after(after)
    return following.date() if following else None


def advance(rule: str) -> str | None:
    """The rule left after one occurrence is used up; None when that was the last."""
    parts = dict(p.split("=", 1) for p in rule.split(";"))
    if "COUNT" in parts:
        left = int(parts["COUNT"]) - 1
        if left < 1:
            return None
        parts["COUNT"] = str(left)
    return ";".join(f"{k}={v}" for k, v in parts.items())
