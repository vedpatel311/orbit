import json
from datetime import UTC, date, datetime, time, timedelta

import pytest
from conftest import para
from fakes import FakeEmbedder, FakeProvider
from sqlalchemy import text

from app.models import Task
from app.services import planning, tasks

TASKS = "/api/v1/tasks"
TODAY = date.today()


def day(n):
    return (TODAY + timedelta(days=n)).isoformat()


@pytest.fixture
def task(client):
    def make(title, **values):
        response = client.post(TASKS, json={"title": title, **values})
        assert response.status_code == 201, response.text
        return response.json()

    return make


@pytest.fixture
def ai(client):
    runtime = client.app.state.ai
    runtime.embedder = runtime.index.embedder = FakeEmbedder()
    return runtime


def reply(ai, value):
    provider = FakeProvider(json.dumps(value))
    ai.provider_for = lambda settings: provider
    return provider


def test_the_order_is_explained_and_leaves_out_what_cannot_be_done(client, task):
    late = task("Late", due_date=day(-2))
    task("Today", due_date=day(0), depends_on=[late["id"]])
    task("Important", priority=3)
    task("Someday")
    task("Not yet", due_date=day(3), start_date=day(2))
    found = client.get(f"{TASKS}/next").json()
    assert [(f["task"]["title"], f["reasons"]) for f in found] == [
        ("Late", ["2 days overdue", "1 other task waits"]),
        ("Important", ["high priority"]),
    ]


def test_free_times_avoid_events_and_stop_at_the_due_date(client, task):
    made = task("Report", estimate_minutes=120, due_date=day(1))

    def at(n, hour, minute=0):
        moment = datetime.combine(TODAY + timedelta(days=n), datetime.min.time())
        return moment.replace(hour=hour, minute=minute).astimezone()

    client.post(
        "/api/v1/calendar/events",
        json={
            "title": "Course",
            "starts_at": at(1, 9, 30).isoformat(),
            "ends_at": at(1, 13, 10).isoformat(),
        },
    )
    with client.app.state.database.read_session() as db:
        row = tasks.get(db, made["id"])
        found = planning.free_times(db, row, at(0, 14, 5))
        assert [f["starts_at"] for f in found] == [at(0, 14, 15), at(1, 13, 15)]
        assert [f["starts_at"] for f in planning.free_times(db, row, at(0, 17))] == [at(1, 13, 15)]
    assert client.get(f"{TASKS}/{made['id']}/free-times").status_code == 200
    long = task("Move", estimate_minutes=900)
    assert client.get(f"{TASKS}/{long['id']}/free-times").status_code == 422


def test_tasks_found_in_a_page_must_really_be_there(client, ai, make_page, task):
    old = task("Send the monthly report")
    ticked = para("Water the plants") | {"type": "checkListItem", "props": {"checked": True}}
    page = make_page(
        "Meeting", content=[para("Please send the monthly report by 2031-05-04."), ticked]
    )
    reply(
        ai,
        {
            "tasks": [
                {
                    "exact_words": "send the **monthly** report",
                    "title": "Send monthly report",
                    "date_words": "by 2031-05-04",
                },
                {"exact_words": "Water the plants", "title": "Water the plants"},
                {"exact_words": "book a flight", "title": "Book a flight", "date_words": ""},
            ]
        },
    )
    found = client.post(f"{TASKS}/ideas/page/{page['id']}").json()
    assert [(f["title"], f["due_date"]) for f in found] == [("Send monthly report", "2031-05-04")]
    assert found[0]["same_as"]["id"] == old["id"]
    assert len(client.get(TASKS).json()) == 1


def test_steps_are_proposed_and_created_together_or_not_at_all(client, ai, task):
    big = task("Plan the move")
    reply(ai, {"steps": [{"title": "1. Book a van", "minutes": 20}, {"title": "Pack"}]})
    found = client.post(f"{TASKS}/{big['id']}/ideas/steps").json()
    assert found == [
        {"title": "Book a van", "estimate_minutes": 20},
        {"title": "Pack", "estimate_minutes": None},
    ]
    steps = [{**f, "parent_id": big["id"]} for f in found]
    broken = steps + [{"title": "Bad", "project_id": "nope"}]
    assert client.post(f"{TASKS}/batch", json={"tasks": broken}).status_code == 404
    assert len(client.get(TASKS).json()) == 1
    made = client.post(f"{TASKS}/batch", json={"tasks": steps}).json()
    assert [m["parent_id"] for m in made] == [big["id"]] * 2


def test_a_plan_puts_tasks_on_days_with_room(client):
    today = TODAY
    add = lambda **v: client.post("/api/v1/tasks", json=v)  # noqa: E731
    noon = datetime.combine(today, time(9)).astimezone(UTC)
    client.post(
        "/api/v1/calendar/events",
        json={
            "title": "Workshop",
            "starts_at": noon.isoformat(),
            "ends_at": (noon + timedelta(hours=8)).isoformat(),
            "timezone": "UTC",
        },
    )
    for title, days in (("Late", -2), ("Now", 0), ("Soon", 1)):
        add(title=title, due_date=str(today + timedelta(days=days)))
    add(title="Someday")
    with client.app.state.database.read_session() as db:
        days, later = planning.plan_days(db, today)
    # An hour is left today. What is due today goes there all the same.
    assert [[t["title"] for t in d["tasks"]] for d in days[:3]] == [["Late", "Now"], ["Soon"], []]
    assert [e["title"] for e in days[0]["events"]] == ["Workshop"] and later == ["Someday"]


def test_many_tasks_are_not_listed_by_the_wrong_index(client):
    database = client.app.state.database
    with database.write_session() as db:
        db.add_all(Task(title=f"t{n}") for n in range(500))
        db.commit()
    database.tune()
    with database.read_session() as db:
        plan = db.execute(
            text(
                "EXPLAIN QUERY PLAN SELECT id FROM tasks"
                " WHERE parent_id IN ('a', 'b') AND deleted_at IS NULL"
            )
        ).all()
    # Versions of SQLite differ between the right index and reading all rows. Both are fast.
    assert "deleted_at" not in str(plan)
