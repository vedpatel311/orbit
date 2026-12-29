"""Reads dates, priorities and tags out of a typed task, with plain rules and no model."""

import calendar
import re
from dataclasses import dataclass, field
from datetime import date, timedelta

DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
MONTHS = [m.lower() for m in calendar.month_name[1:]]
DAY = (
    r"(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?"
    r"|fri(?:day)?|sat(?:urday)?|sun(?:day)?)"
)
MONTH = (
    r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?"
    r"|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
)
LEAD = r"(?:\b(?:due|by|on|before|until)\s+)?"
PRIORITIES = {"high": 3, "urgent": 3, "medium": 2, "low": 1, "1": 3, "2": 2, "3": 1}


@dataclass
class Parsed:
    title: str
    due_date: date | None = None
    priority: int = 0
    tags: list[str] = field(default_factory=list)
    recurrence: str | None = None


def _weekday(name: str) -> int:
    return next(i for i, d in enumerate(DAYS) if d.startswith(name[:3].lower()))


def _month(name: str) -> int:
    return next(i for i, m in enumerate(MONTHS, 1) if m.startswith(name[:3].lower()))


def _upcoming(day: int, month: int, year: int | None, today: date) -> date | None:
    try:
        found = date(year or today.year, month, day)
        if year is None and found < today:
            found = date(today.year + 1, month, day)
        return found
    except ValueError:
        return None


def find_date(text: str, today: date) -> tuple[date, tuple[int, int]] | None:
    """The first date mentioned in the text and where it is."""

    def in_units(m: re.Match) -> date:
        words = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3}
        count = words.get(m[1].lower()) or int(m[1])
        return today + timedelta(days=count * (7 if m[2].lower() == "week" else 1))

    def next_weekday(m: re.Match) -> date:
        ahead = (_weekday(m[2]) - today.weekday()) % 7 or 7
        if m[1] and m[1].lower().strip() == "next":
            # "Next Friday" means the one in the following calendar week.
            ahead = 7 - today.weekday() + _weekday(m[2])
        return today + timedelta(days=ahead)

    rules = [
        (
            r"\b(\d{4})-(\d{2})-(\d{2})\b",
            lambda m: _upcoming(int(m[3]), int(m[2]), int(m[1]), today),
        ),
        (r"\b(?:today|tonight)\b", lambda m: today),
        (r"\b(?:tomorrow|tmrw)\b", lambda m: today + timedelta(days=1)),
        (r"\bnext week\b", lambda m: today + timedelta(days=7 - today.weekday())),
        (r"\bin (\d{1,3}|an?|one|two|three) (day|week)s?\b", in_units),
        (
            rf"\b(\d{{1,2}})(?:st|nd|rd|th)?(?: of)? {MONTH}\b(?:,? (\d{{4}})\b)?",
            lambda m: _upcoming(int(m[1]), _month(m[2]), int(m[3]) if m[3] else None, today),
        ),
        (
            rf"\b{MONTH} (\d{{1,2}})(?:st|nd|rd|th)?\b(?:,? (\d{{4}})\b)?",
            lambda m: _upcoming(int(m[2]), _month(m[1]), int(m[3]) if m[3] else None, today),
        ),
        (rf"\b(next |this )?{DAY}\b", next_weekday),
    ]
    best = None
    for pattern, resolve in rules:
        match = re.search(LEAD + pattern, text, re.IGNORECASE)
        if match and (best is None or match.start() < best[1][0]):
            found = resolve(match)
            if found:
                best = (found, match.span())
    return best


def _recurrence(text: str, today: date) -> tuple[str, date, tuple[int, int]] | None:
    match = re.search(r"\bevery (day|weekday|week|month|year)\b", text, re.IGNORECASE)
    if match:
        unit = match[1].lower()
        if unit == "weekday":
            first = today
            while first.weekday() > 4:
                first += timedelta(days=1)
            return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", first, match.span()
        rule = {"day": "DAILY", "week": "WEEKLY", "month": "MONTHLY", "year": "YEARLY"}[unit]
        return f"FREQ={rule}", today, match.span()
    match = re.search(rf"\bevery {DAY}\b", text, re.IGNORECASE)
    if match:
        day = _weekday(match[1])
        first = today + timedelta(days=(day - today.weekday()) % 7)
        return f"FREQ=WEEKLY;BYDAY={DAYS[day][:2].upper()}", first, match.span()
    return None


def parse(text: str, today: date) -> Parsed:
    result = Parsed(title="")
    original = text.strip()

    def cut(span: tuple[int, int]) -> None:
        nonlocal text
        text = f"{text[: span[0]]} {text[span[1] :]}"

    for match in reversed(list(re.finditer(r"(?<!\S)#([\w-]{1,60})(?!\S)", text))):
        result.tags.insert(0, match[1])
        cut(match.span())
    match = re.search(r"(?<!\S)(?:!(high|urgent|medium|low)|p([123]))(?!\S)", text, re.IGNORECASE)
    if match:
        result.priority = PRIORITIES[(match[1] or match[2]).lower()]
        cut(match.span())
    repeat = _recurrence(text, today)
    if repeat:
        result.recurrence, result.due_date, span = repeat
        cut(span)
    found = find_date(text, today)
    if found:
        result.due_date, span = found
        cut(span)
    result.title = re.sub(r"\s+", " ", text).strip(" ,;-") or original
    return result
