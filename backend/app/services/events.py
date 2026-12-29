"""Calendar events, their repeats, and ICS import and export."""

from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import icalendar
from sqlalchemy import or_, select
from sqlalchemy.orm import Session
from tzlocal import get_localzone_name

from app.core.db import new_id, utcnow
from app.core.errors import Invalid, NotFound
from app.models import CalendarEvent, Task
from app.services import recurrence, search

KIND = "event"
FIELDS = {
    "title", "description", "location", "all_day", "start_date", "end_date",
    "starts_at", "ends_at", "timezone", "task_id",
}  # fmt: skip
MAX_WINDOW = timedelta(days=400)
MAX_IMPORT = 5000


def zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError) as exc:
        raise Invalid("Orbit doesn't know this time zone.") from exc


def get(db: Session, event_id: str) -> CalendarEvent:
    event = db.get(CalendarEvent, event_id)
    if event is None or event.deleted_at:
        raise NotFound("This event doesn't exist or was deleted.")
    return event


def _check(db: Session, event: CalendarEvent) -> None:
    zone(event.timezone)
    if event.all_day:
        event.starts_at = event.ends_at = None
        if not event.start_date or not event.end_date or event.end_date < event.start_date:
            raise Invalid("The event needs a first day and a last day that isn't before it.")
    else:
        event.start_date = event.end_date = None
        if not event.starts_at or not event.ends_at or event.ends_at < event.starts_at:
            raise Invalid("The event needs a start and an end that isn't before it.")
    if event.task_id and db.get(Task, event.task_id) is None:
        raise NotFound("The linked task doesn't exist.")


def _index(db: Session, event: CalendarEvent) -> None:
    db.flush()
    body = f"{event.location}\n{event.description}".strip()
    search.index(db, KIND, event.id, event.title, body)


def _local_start(event: CalendarEvent) -> datetime:
    """Start on the event's own wall clock, without an offset."""
    if event.all_day:
        return datetime.combine(event.start_date, time())
    return event.starts_at.astimezone(zone(event.timezone)).replace(tzinfo=None)


def _key(event: CalendarEvent, local: datetime) -> str:
    return local.date().isoformat() if event.all_day else local.isoformat(timespec="minutes")


def occurrences(db: Session, start: datetime, end: datetime, first: date, last: date) -> list[dict]:
    """Everything overlapping the window. All-day events are compared by date."""
    if end - start > MAX_WINDOW or end < start:
        raise Invalid("Ask for at most about a year at a time.")
    events = db.scalars(
        select(CalendarEvent).where(
            CalendarEvent.deleted_at.is_(None),
            or_(CalendarEvent.starts_at < end, CalendarEvent.start_date <= last),
        )
    )
    found = []
    for event in events:
        for item in _expand(event, start, end, first, last):
            found.append(item)
    found.sort(key=lambda o: (not o["all_day"], o["starts_at"] or start, o["start_date"] or first))
    return found


def _expand(event, start: datetime, end: datetime, first: date, last: date) -> list[dict]:
    base = {c.key: getattr(event, c.key) for c in CalendarEvent.__table__.columns}
    origin = _local_start(event)
    if event.all_day:
        length = event.end_date - event.start_date
        low, high = datetime.combine(first, time()), datetime.combine(last, time())
        high += timedelta(days=1)
    else:
        length = event.ends_at - event.starts_at
        tz = zone(event.timezone)
        low = start.astimezone(tz).replace(tzinfo=None)
        high = end.astimezone(tz).replace(tzinfo=None)
    if event.recurrence:
        # Look back by the length, to include one already under way when the window opens.
        starts = recurrence.between(event.recurrence, origin, low - length, high)
    else:
        starts = [origin]
    result = []
    for local in starts:
        key = _key(event, local)
        if key in event.excluded:
            continue
        item = {**base, "occurrence": key}
        if event.all_day:
            item["start_date"] = local.date()
            item["end_date"] = local.date() + length
            visible = item["start_date"] <= last and item["end_date"] >= first
        else:
            begins = local.replace(tzinfo=zone(event.timezone)).astimezone(UTC)
            item["starts_at"], item["ends_at"] = begins, begins + length
            visible = begins < end and (begins + length > start or begins >= start)
        if visible:
            result.append(item)
    return result


def create(db: Session, values: dict[str, Any], commit: bool = True) -> CalendarEvent:
    values = {**values, "timezone": values.get("timezone") or get_localzone_name()}
    rule = recurrence.normalise(values.pop("recurrence", None))
    event = CalendarEvent(id=new_id(), recurrence=rule, **values)
    if event.excluded is None:
        event.excluded = []
    _check(db, event)
    db.add(event)
    _index(db, event)
    if commit:
        db.commit()
    return event


def update(
    db: Session, event_id: str, changes: dict[str, Any], occurrence: str | None = None
) -> CalendarEvent:
    """Change an event. With `occurrence`, only that repeat is split off and changed."""
    event = get(db, event_id)
    if occurrence and event.recurrence:
        _exclude(event, occurrence)
        copy = {key: getattr(event, key) for key in FIELDS}
        copy |= _times_at(event, occurrence) | changes
        copy["recurrence"] = None
        single = create(db, copy, commit=False)
        db.commit()
        return single
    for key in FIELDS & changes.keys():
        setattr(event, key, changes[key])
    if "recurrence" in changes:
        event.recurrence = recurrence.normalise(changes["recurrence"])
    _check(db, event)
    _index(db, event)
    db.commit()
    return event


def _parse_occurrence(event: CalendarEvent, occurrence: str) -> datetime:
    try:
        local = datetime.fromisoformat(occurrence)
    except ValueError as exc:
        raise Invalid("This isn't one of the event's dates.") from exc
    found = recurrence.between(
        event.recurrence, _local_start(event), local, local + timedelta(minutes=1)
    )
    if local.tzinfo or _key(event, local) not in [_key(event, f) for f in found]:
        raise Invalid("This isn't one of the event's dates.")
    return local


def _exclude(event: CalendarEvent, occurrence: str) -> None:
    key = _key(event, _parse_occurrence(event, occurrence))
    if key in event.excluded:
        raise NotFound("This occurrence was already changed or removed.")
    event.excluded = [*event.excluded, key]


def _times_at(event: CalendarEvent, occurrence: str) -> dict[str, Any]:
    local = datetime.fromisoformat(occurrence)
    if event.all_day:
        length = event.end_date - event.start_date
        return {"start_date": local.date(), "end_date": local.date() + length}
    begins = local.replace(tzinfo=zone(event.timezone)).astimezone(UTC)
    return {"starts_at": begins, "ends_at": begins + (event.ends_at - event.starts_at)}


def remove(db: Session, event_id: str, occurrence: str | None = None) -> None:
    event = get(db, event_id)
    if occurrence and event.recurrence:
        _exclude(event, occurrence)
    else:
        event.deleted_at = utcnow()
        search.remove(db, KIND, event.id)
    db.commit()


def restore(db: Session, event_id: str, occurrence: str | None = None) -> CalendarEvent:
    event = db.get(CalendarEvent, event_id)
    if event is None:
        raise NotFound("This event doesn't exist.")
    if occurrence:
        event.excluded = [key for key in event.excluded if key != occurrence]
    else:
        event.deleted_at = None
        _index(db, event)
    db.commit()
    return event


# --- ICS ---------------------------------------------------------------------


def export_ics(db: Session) -> bytes:
    calendar = icalendar.Calendar()
    calendar.add("prodid", "-//Orbit//Personal workspace//EN")
    calendar.add("version", "2.0")
    query = select(CalendarEvent).where(CalendarEvent.deleted_at.is_(None))
    for event in db.scalars(query):
        item = icalendar.Event()
        item.add("uid", event.ics_uid or f"{event.id}@orbit.local")
        item.add("dtstamp", event.updated_at)
        item.add("summary", event.title)
        if event.description:
            item.add("description", event.description)
        if event.location:
            item.add("location", event.location)
        tz = zone(event.timezone)
        if event.all_day:
            item.add("dtstart", event.start_date)
            item.add("dtend", event.end_date + timedelta(days=1))  # Exclusive in ICS.
        else:
            item.add("dtstart", event.starts_at.astimezone(tz))
            item.add("dtend", event.ends_at.astimezone(tz))
        if event.recurrence:
            item.add("rrule", icalendar.vRecur.from_ical(event.recurrence))
            for key in event.excluded:
                local = datetime.fromisoformat(key)
                item.add("exdate", local.date() if event.all_day else local.replace(tzinfo=tz))
        calendar.add_component(item)
    calendar.add_missing_timezones()
    return calendar.to_ical()


def import_ics(db: Session, data: bytes) -> dict[str, int]:
    """Add events from a calendar file. Known UIDs are updated; unreadable events are counted."""
    try:
        parsed = icalendar.Calendar.from_ical(data)
    except (ValueError, IndexError, KeyError) as exc:
        raise Invalid("This isn't a readable calendar file.") from exc
    components = parsed.walk("VEVENT")
    if len(components) > MAX_IMPORT:
        raise Invalid(f"Orbit imports at most {MAX_IMPORT} events at a time.")
    result = {"added": 0, "updated": 0, "skipped": 0}
    local_zone = get_localzone_name()
    for item in components:
        uid = str(item.get("uid") or "")[:300]
        if item.get("recurrence-id") or str(item.get("status", "")).upper() == "CANCELLED":
            result["skipped"] += 1
            continue
        try:
            values = _from_component(item, local_zone)
            values["recurrence"] = recurrence.normalise(values["recurrence"])
            probe = CalendarEvent(**values)
            _check(db, probe)
        except (Invalid, NotFound, ValueError, AttributeError, TypeError, KeyError):
            result["skipped"] += 1
            continue
        existing = uid and db.scalar(select(CalendarEvent).where(CalendarEvent.ics_uid == uid))
        if existing:
            for key, value in values.items():
                setattr(existing, key, value)
            existing.deleted_at = None
            _index(db, existing)
            result["updated"] += 1
        else:
            create(db, {**values, "ics_uid": uid or None}, commit=False)
            result["added"] += 1
    db.commit()
    return result


def _from_component(item: icalendar.Event, local_zone: str) -> dict[str, Any]:
    start = item["dtstart"].dt
    end = item["dtend"].dt if "dtend" in item else None
    if end is None and "duration" in item:
        end = start + item["duration"].dt
    values: dict[str, Any] = {
        "title": str(item.get("summary") or "Untitled event")[:300],
        "description": str(item.get("description") or "")[:20_000],
        "location": str(item.get("location") or "")[:300],
        "recurrence": item["rrule"].to_ical().decode() if "rrule" in item else None,
    }
    skipped = item.get("exdate") or []
    dates = [d.dt for group in (skipped if isinstance(skipped, list) else [skipped])
             for d in group.dts]  # fmt: skip
    if not isinstance(start, datetime):
        last = (end - timedelta(days=1)) if end else start
        return {
            **values, "all_day": True, "start_date": start, "end_date": max(last, start),
            "timezone": local_zone, "excluded": [d.isoformat()[:10] for d in dates],
        }  # fmt: skip
    name = getattr(start.tzinfo, "key", None) or ("UTC" if start.tzinfo else local_zone)
    tz = zone(name)

    def fixed(value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=tz)

    return {
        **values, "all_day": False, "starts_at": fixed(start), "ends_at": fixed(end or start),
        "timezone": name,
        "excluded": [
            fixed(d).astimezone(tz).replace(tzinfo=None).isoformat(timespec="minutes")
            for d in dates if isinstance(d, datetime)
        ],
    }  # fmt: skip
