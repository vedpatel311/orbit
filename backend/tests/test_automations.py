import json
from datetime import UTC, datetime, timedelta

import pytest
from conftest import para
from fakes import FakeProvider

from app.core.db import utcnow
from app.models import Automation, AutomationRun
from app.services import agents, automations, causes, files

A, R, T = "/api/v1/automations", "/api/v1/automation-runs", "/api/v1/tasks"
REMIND = {"kind": "task", "title": "Check {title}", "due_in_days": 1}


@pytest.fixture
def make(client):
    def make(trigger, *actions, **extra):
        body = {"name": "Mine", "enabled": True, "trigger": trigger, "actions": list(actions)}
        response = client.post(A, json=body | extra)
        assert response.status_code == 201, response.text
        return response.json()

    return make


@pytest.fixture
def work(client, config):
    """Lets the background work go on until nothing more happens, or `ahead` in time."""
    state = client.app.state

    def work(ahead=timedelta()):
        if ahead:
            with state.database.write_session() as db:
                for run in db.query(AutomationRun):
                    run.due_at -= ahead
                for a in db.query(Automation):
                    a.next_run_at = a.next_run_at and a.next_run_at - ahead
                db.commit()
        for _ in range(20):
            if not automations.step(state.database, config) and not agents.step(state.ai):
                return client.get(R).json()
        raise AssertionError("It never comes to rest")

    return work


def titles(client):
    return sorted(t["title"] for t in client.get(T).json())


def daily(hours_from_now=1):
    then = datetime.now() + timedelta(hours=hours_from_now)
    return {"kind": "schedule", "repeat": "FREQ=DAILY", "time": f"{then:%H:%M}"}


def test_a_finished_task_starts_it_once_and_its_own_task_does_not(client, make, work):
    make({"kind": "task_completed"}, REMIND)
    make({"kind": "task_created"}, {"kind": "page", "title": "Notes on {title}"})
    task = client.post(T, json={"title": "Paint"}).json()
    client.patch(f"{T}/{task['id']}", json={"status": "done"})
    runs = work()
    assert [r["status"] for r in runs] == ["done", "done"]
    assert "Check Paint" in titles(client)
    # "Check Paint" was made by an automation, so it got no page.
    assert [p["title"] for p in client.get("/api/v1/pages").json()] == ["Notes on Paint"]
    assert len(work()) == 2


def test_an_edited_page_settles_first_and_must_fit(client, make, work, make_page):
    make(
        {"kind": "page_edited"},
        REMIND,
        conditions=[{"field": "tag", "value": "#Home"}, {"field": "text", "value": "boiler"}],
    )
    boiler, other = make_page("Boiler"), make_page("Other")
    for page in (boiler, other):
        for n in range(1, 4):
            body = {"base_version": n, "content": [para(f"The boiler, part {n}")]}
            assert client.put(f"/api/v1/pages/{page['id']}", json=body).status_code == 200
    client.put(f"/api/v1/pages/{boiler['id']}/tags", json={"tags": ["home"]})
    assert [r["status"] for r in work()] == ["waiting", "waiting"] and titles(client) == []
    # Three saves are one cause, and the page that doesn't fit leaves no trace.
    assert [r["status"] for r in work(timedelta(minutes=6))] == ["done"]
    assert titles(client) == ["Check Boiler"]


def test_the_clock_starts_it_once_a_day(client, make, work):
    made = make(daily(), {"kind": "task", "title": "Water plants {date}"})
    assert timedelta() < datetime.fromisoformat(made["next_run_at"]) - utcnow() < timedelta(hours=1)
    assert work() == []
    assert [r["status"] for r in work(timedelta(hours=1))] == ["done"]
    assert len(work()) == 1 and len(titles(client)) == 1
    after = client.get(A).json()[0]["next_run_at"]
    assert datetime.fromisoformat(after) > utcnow()


@pytest.mark.parametrize(("missed", "status", "made"), [("run", "done", 1), ("skip", "skipped", 0)])
def test_times_missed_while_orbit_was_closed(client, make, work, missed, status, made):
    make(daily(), REMIND, missed=missed)
    runs = work(timedelta(days=5))
    # Once, not once for every day.
    assert [r["status"] for r in runs] == [status]
    assert "while Orbit wasn't running" in runs[0]["reason"]
    assert len(titles(client)) == made


def test_nothing_runs_while_it_is_off(client, make, work):
    off = make(daily(), REMIND, enabled=False)
    make({"kind": "task_created"}, REMIND, enabled=False)
    client.post(T, json={"title": "Paint"})
    assert off["next_run_at"] is None and work(timedelta(days=2)) == []


def test_an_agent_is_waited_for_and_what_was_done_is_not_repeated(client, make, work, make_page):
    make_page("Diary", "Planted tulips")
    review = next(a for a in client.get("/api/v1/agents").json() if a["name"] == "Weekly review")
    ai = client.app.state.ai
    # No model at first, then one.
    ai.provider_for = lambda _: FakeProvider()
    agent = {"kind": "agent", "agent_id": review["id"]}
    made = make(daily(5), {"kind": "task", "title": "First"}, agent, {"kind": "backup"})
    assert client.post(f"{A}/{made['id']}/run").status_code == 202
    assert client.post(f"{A}/{made['id']}/run").status_code == 409
    run = work()[0]
    assert run["status"] == "waiting" and run["attempts"] == 1 and run["problem"]
    ai.provider_for = lambda _: FakeProvider("Tulips [1].", '{"tasks": []}')
    run = work(timedelta(minutes=2))[0]
    assert run["status"] == "done", run
    assert [s["status"] for s in run["steps"]] == ["done"] * 3
    assert titles(client) == ["First"]
    assert len(client.get("/api/v1/system/backups").json()) == 1


def test_it_gives_up_after_three_attempts(client, make, work):
    planner = next(a for a in client.get("/api/v1/agents").json() if a["name"] == "Planner")
    client.app.state.ai.provider_for = lambda _: FakeProvider()
    made = make(daily(5), {"kind": "agent", "agent_id": planner["id"]})
    client.post(f"{A}/{made['id']}/run")
    for status in ("waiting", "waiting", "failed"):
        assert work(timedelta(minutes=11))[0]["status"] == status


def test_too_many_runs_switch_it_off(client, make, work):
    make({"kind": "task_created"}, REMIND)
    for n in range(causes.MOST_AN_HOUR + 1):
        client.post(T, json={"title": f"Task {n}"})
    after = client.get(A).json()[0]
    assert not after["enabled"] and "switched this off" in after["problem"]


def test_what_cannot_work_is_refused(client):
    base = {"name": "Mine", "trigger": daily(), "actions": [REMIND]}
    research = next(a for a in client.get("/api/v1/agents").json() if a["name"] == "Research")
    for change in (
        {"actions": []},
        {"actions": [{"kind": "shell", "command": "ls"}]},
        {"actions": [{"kind": "agent", "agent_id": research["id"]}]},
        {"trigger": {"kind": "schedule", "repeat": "FREQ=MINUTELY", "time": "09:00"}},
        {"trigger": {"kind": "schedule", "time": "25:00"}},
        {"conditions": [{"field": "text", "value": "x"}]},
    ):
        assert client.post(A, json=base | change).status_code == 422, change
    assert client.get(A).json() == []


def test_words_become_a_draft_that_is_not_stored(client):
    parts = {
        "starts": "schedule",
        "days": "weekdays",
        "time": "17:00",
        "only_with_tag": "work",
        "does": "Weekly review",
        "words": "write my review",
        "name": "Friday review",
    }
    client.app.state.ai.provider_for = lambda _: FakeProvider(json.dumps(parts))
    found = client.post(f"{A}/draft", json={"text": "Every Friday at five write my review"}).json()
    made = found["automation"]
    trigger = made["trigger"]
    assert (trigger["repeat"], trigger["time"]) == ("FREQ=WEEKLY;BYDAY=FR", "17:00")
    assert made["conditions"] == [] and made["actions"][0]["task"] == "" and not made["enabled"]
    assert client.get(A).json() == []
    assert client.post(A, json=made).status_code == 201


def test_daily_times_follow_the_wall_clock():
    trigger = daily() | {"time": "09:00", "from": "2026-01-01"}
    a = Automation(trigger=trigger)
    for day in range(0, 366, 30):
        after = datetime(2026, 1, 1, 12, tzinfo=UTC) + timedelta(days=day)
        found = automations._next(a, after).astimezone()
        assert (found.hour, found.minute) == (9, 0) and found > after


@pytest.mark.parametrize(
    ("wish", "trigger", "conditions"),
    [
        ("every Sunday evening do it", {"repeat": "FREQ=WEEKLY;BYDAY=SU", "time": "19:00"}, []),
        ("On the 15th of each month do it", {"repeat": "FREQ=MONTHLY;BYMONTHDAY=15"}, []),
        ("on 2031-05-04 at 3pm do it", {"repeat": None, "from": "2031-05-04", "time": "15:00"}, []),
        ("when I edit a page tagged #trip", {"kind": "page_edited"}, [("tag", "trip")]),
    ],
)
def test_what_the_words_say_wins_over_the_model(client, wish, trigger, conditions):
    parts = {"starts": "page_edited" if conditions else "schedule", "days": "monthly"}
    parts |= {"time": "15:00", "only_with_text": "#trip", "does": "task", "words": "x", "name": "x"}
    client.app.state.ai.provider_for = lambda _: FakeProvider(json.dumps(parts))
    made = client.post(f"{A}/draft", json={"text": wish}).json()["automation"]
    assert made["trigger"] | trigger == made["trigger"]
    assert [(c["field"], c["value"]) for c in made["conditions"]] == conditions


def test_a_file_starts_it_once_it_was_read(client, config, make, work):
    make({"kind": "file_added"}, REMIND, conditions=[{"field": "text", "value": "deposit"}])
    for name, text in (("lease.txt", b"The deposit is 900"), ("other.txt", b"Nothing here")):
        client.post("/api/v1/files", files={"file": (name, text)})
    assert {r["status"] for r in work()} == {"waiting"}
    while files.step(client.app.state.database, config):
        pass
    assert [r["reason"] for r in work()] == ["A file was added: lease.txt"]
    assert titles(client) == ["Check lease.txt"]
    client.post("/api/v1/files", files={"file": ("again.txt", b"The deposit is 900")})
    kept = next(f for f in client.get("/api/v1/files").json() if f["name"] == "lease.txt")
    assert client.delete(f"/api/v1/files/{kept['id']}").status_code == 204
    assert client.post(f"/api/v1/trash/file/{kept['id']}/restore").status_code == 204
    while files.step(client.app.state.database, config):
        pass
    assert len(work()) == 1


def test_a_new_row_starts_it_when_there_was_time_to_fill_it_in(client, make, work):
    first, second = (
        client.post("/api/v1/databases", json={"name": n}).json() for n in ("Jobs", "Books")
    )
    only = [{"field": "database", "value": first["id"]}]
    mine = make({"kind": "record_added"}, REMIND, conditions=only)
    for base in (first, second):
        url = f"/api/v1/databases/{base['id']}/records"
        made = client.post(url, json={"title": ""}).json()
        client.patch(f"/api/v1/records/{made['id']}", json={"title": f"In {base['name']}"})
    assert {r["status"] for r in work()} == {"waiting"}
    assert [r["reason"] for r in work(timedelta(minutes=3))] == ["A row was added: in Jobs"]
    assert titles(client) == ["Check In Jobs"]
    client.delete(f"/api/v1/databases/{first['id']}")
    assert client.patch(f"{A}/{mine['id']}", json={"name": "New"}).status_code == 422


def test_a_wish_about_a_database_becomes_a_condition(client):
    base = client.post("/api/v1/databases", json={"name": "Job applications"}).json()
    parts = {"starts": "record_added", "days": "daily", "does": "task", "words": "prepare"}
    client.app.state.ai.provider_for = lambda _: FakeProvider(json.dumps(parts | {"name": "Prep"}))
    wish = {"text": "When I add to job applications, remind me to prepare"}
    made = client.post(f"{A}/draft", json=wish).json()["automation"]
    assert made["trigger"] == {"kind": "record_added"}
    assert made["conditions"] == [{"field": "database", "value": base["id"]}]
