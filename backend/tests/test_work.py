from datetime import date, datetime, timedelta

import pytest

from app.services import quickadd, recurrence

API = "/api/v1"
TODAY = date.today()


def day(offset):
    return (TODAY + timedelta(days=offset)).isoformat()


@pytest.fixture
def task(client):
    def make(title="Task", **extra):
        response = client.post(f"{API}/tasks", json={"title": title, **extra})
        assert response.status_code == 201, response.text
        return response.json()

    return make


def patch(client, item, **changes):
    return client.patch(f"{API}/tasks/{item['id']}", json=changes)


# --- Tasks


def test_task_round_trip(client, task, make_page):
    page = make_page("Doc")
    made = task(
        "Write report", priority=3, due_date=day(2), estimate_minutes=90,
        tags=["Work", "#work", "deep"], page_ids=[page["id"]],
    )  # fmt: skip
    again = client.get(f"{API}/tasks/{made['id']}").json()
    assert again == made
    assert again["tags"] == ["deep", "work"]
    assert again["page_ids"] == [page["id"]]
    assert client.get(f"{API}/search?q=deep").json()[0]["kind"] == "task"


def test_patch_changes_only_what_is_sent(client, task):
    made = task(priority=2, due_date=day(1), description="keep")
    after = patch(client, made, due_date=None).json()
    assert (after["due_date"], after["priority"], after["description"]) == (None, 2, "keep")
    assert patch(client, made, title="  ").status_code == 422


def test_kanban_order_and_moves(client, task):
    a, b, c = task("a"), task("b"), task("c")

    def column(status):
        return [t["title"] for t in client.get(f"{API}/tasks").json() if t["status"] == status]

    client.post(f"{API}/tasks/{c['id']}/move", json={"status": "todo", "before_id": a["id"]})
    assert column("todo") == ["c", "a", "b"]
    for _ in range(60):  # Halving the gap repeatedly must not lose the order.
        client.post(f"{API}/tasks/{b['id']}/move", json={"status": "todo", "before_id": a["id"]})
        client.post(f"{API}/tasks/{a['id']}/move", json={"status": "todo", "before_id": b["id"]})
    assert column("todo") == ["c", "a", "b"]
    client.post(f"{API}/tasks/{a['id']}/move", json={"status": "done"})
    assert column("done") == ["a"]
    assert client.get(f"{API}/tasks/{a['id']}").json()["completed_at"]


def test_recurring_task_rolls_forward_and_undoes(client, task):
    made = task(recurrence="FREQ=WEEKLY", due_date=day(-10), start_date=day(-11))
    done = patch(client, made, status="done").json()
    assert (done["status"], done["due_date"], done["start_date"]) == ("todo", day(4), day(3))
    history = client.get(f"{API}/tasks/{made['id']}/completions").json()
    assert [h["due_date"] for h in history] == [day(-10)]
    undone = client.post(f"{API}/tasks/{made['id']}/undo-completion").json()
    assert undone["due_date"] == day(-10)
    assert client.get(f"{API}/tasks/{made['id']}/completions").json() == []


def test_counted_recurrence_ends(client, task):
    made = task(recurrence="FREQ=DAILY;COUNT=2", due_date=day(0))
    assert patch(client, made, status="done").json()["due_date"] == day(1)
    assert patch(client, made, status="done").json()["status"] == "done"


def test_reopening_removes_the_completion(client, task):
    made = task()
    patch(client, made, status="done")
    patch(client, made, status="in_progress")
    assert client.get(f"{API}/tasks/{made['id']}/completions").json() == []


def test_dependencies_block_and_refuse_cycles(client, task):
    a, b, c = task("a"), task("b"), task("c")
    assert patch(client, b, depends_on=[a["id"]]).json()["blocked"] is True
    patch(client, c, depends_on=[b["id"]])
    assert patch(client, a, depends_on=[c["id"]]).status_code == 422
    assert patch(client, a, depends_on=[a["id"]]).status_code == 422
    patch(client, a, status="done")
    assert client.get(f"{API}/tasks/{b['id']}").json()["blocked"] is False


def test_subtasks_count_trash_and_restore_together(client, task):
    parent = task("parent")
    child = task("child", parent_id=parent["id"])
    assert (
        client.post(f"{API}/tasks", json={"title": "x", "parent_id": child["id"]}).status_code
        == 422
    )
    patch(client, child, status="done")
    now = client.get(f"{API}/tasks/{parent['id']}").json()
    assert (now["subtask_done"], now["subtask_total"]) == (1, 1)
    client.delete(f"{API}/tasks/{parent['id']}")
    assert client.get(f"{API}/tasks").json() == []
    assert [i["title"] for i in client.get(f"{API}/trash").json()] == ["parent"]
    client.post(f"{API}/trash/task/{parent['id']}/restore")
    assert len(client.get(f"{API}/tasks").json()) == 2


# --- Quick add

WED = date(2026, 12, 30)


@pytest.mark.parametrize(("text", "title", "due"), [
    ("Call mum tomorrow", "Call mum", date(2026, 12, 31)),
    ("Submit essay by Friday", "Submit essay", date(2027, 1, 1)),
    ("Plan next friday", "Plan", date(2027, 1, 8)),
    ("Gym wednesday", "Gym", date(2027, 1, 6)),
    ("Pay rent on 5 January", "Pay rent", date(2027, 1, 5)),
    ("Exam march 3rd, 2027 room 4", "Exam room 4", date(2027, 3, 3)),
    ("Renew in 2 weeks", "Renew", date(2027, 1, 13)),
    ("Ship 2027-02-01", "Ship", date(2027, 2, 1)),
    ("Meet 31 February", "Meet 31 February", None),
    ("Buy sunglasses and marmalade", "Buy sunglasses and marmalade", None),
    ("I may call May", "I may call May", None),
])  # fmt: skip
def test_quick_add_dates(text, title, due):
    parsed = quickadd.parse(text, WED)
    assert (parsed.title, parsed.due_date) == (title, due)


def test_quick_add_everything():
    parsed = quickadd.parse("Review PRs every monday #work p1 #team-x", WED)
    assert parsed.title == "Review PRs"
    assert parsed.recurrence == "FREQ=WEEKLY;BYDAY=MO"
    assert (parsed.due_date, parsed.priority) == (date(2027, 1, 4), 3)
    assert parsed.tags == ["work", "team-x"]
    assert quickadd.parse("tomorrow", WED).title == "tomorrow"


# --- Projects


def test_project_progress_is_counted(client, task):
    project = client.post(f"{API}/projects", json={"name": "Launch"}).json()
    url = f"{API}/projects/{project['id']}"
    assert project["progress"] is None
    first = task("a", project_id=project["id"])
    task("sub", parent_id=first["id"])
    task("b", project_id=project["id"])
    milestone = client.post(url + "/milestones", json={"title": "Beta"}).json()
    client.patch(f"{url}/milestones/{milestone['id']}", json={"completed": True})
    patch(client, first, status="done")
    now = client.get(url).json()
    assert (now["task_done"], now["task_total"], now["milestone_done"]) == (1, 2, 1)
    assert now["progress"] == pytest.approx(2 / 3, abs=1e-3)
    actions = {(a["kind"], a["action"]) for a in client.get(url + "/activity").json()}
    assert {("milestone", "completed"), ("task", "completed"), ("project", "created")} <= actions


def test_project_trash_keeps_its_tasks(client, task):
    project = client.post(f"{API}/projects", json={"name": "P"}).json()
    task("t", project_id=project["id"])
    client.delete(f"{API}/projects/{project['id']}")
    assert client.get(f"{API}/projects").json() == []
    assert client.get(f"{API}/tasks").json()[0]["project_id"] == project["id"]
    client.post(f"{API}/trash/project/{project['id']}/restore")
    assert client.get(f"{API}/projects/{project['id']}").json()["task_total"] == 1


def test_milestone_must_match_project(client, task):
    one, two = (client.post(f"{API}/projects", json={"name": n}).json() for n in "ab")
    milestone = client.post(f"{API}/projects/{one['id']}/milestones", json={"title": "m"}).json()
    made = task(project_id=one["id"], milestone_id=milestone["id"])
    assert patch(client, made, project_id=two["id"]).json()["milestone_id"] is None
    assert patch(client, made, milestone_id=milestone["id"]).status_code == 422


# --- Calendar


def window(client, first, last):
    params = {"start": f"{first}T00:00:00Z", "end": f"{last}T00:00:00Z",
              "first": first, "last": last}  # fmt: skip
    response = client.get(f"{API}/calendar/events", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def event(client, **extra):
    body = {"title": "Standup", "starts_at": "2026-03-02T14:00:00Z",
            "ends_at": "2026-03-02T14:30:00Z", "timezone": "America/New_York", **extra}  # fmt: skip
    response = client.post(f"{API}/calendar/events", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def test_repeats_keep_wall_clock_time_across_dst(client):
    event(client, recurrence="FREQ=WEEKLY;COUNT=3")
    starts = [e["starts_at"] for e in window(client, "2026-03-01", "2026-04-01")]
    # US clocks change on 8 March: 9:00 local is 14:00Z before and 13:00Z after.
    assert starts == ["2026-03-02T14:00:00Z", "2026-03-09T13:00:00Z", "2026-03-16T13:00:00Z"]


def test_one_occurrence_changes_alone(client):
    made = event(client, recurrence="FREQ=DAILY;COUNT=3")
    second = window(client, "2026-03-01", "2026-03-10")[1]
    url = f"{API}/calendar/events/{made['id']}"
    single = client.patch(url, params={"occurrence": second["occurrence"]}, json={"title": "Moved"})
    assert single.json()["recurrence"] is None
    items = window(client, "2026-03-01", "2026-03-10")
    assert [i["title"] for i in items] == ["Standup", "Moved", "Standup"]
    client.delete(url, params={"occurrence": items[0]["occurrence"]})
    assert len(window(client, "2026-03-01", "2026-03-10")) == 2
    assert client.delete(url, params={"occurrence": "2026-07-01T09:00"}).status_code == 422
    client.post(url + "/restore", params={"occurrence": items[0]["occurrence"]})
    assert len(window(client, "2026-03-01", "2026-03-10")) == 3


def test_all_day_and_overlapping_events_show(client):
    event(client, all_day=True, start_date="2026-05-01", end_date="2026-05-03",
          starts_at=None, ends_at=None)  # fmt: skip
    event(client, starts_at="2026-05-03T23:00:00Z", ends_at="2026-05-04T01:00:00Z")
    assert len(window(client, "2026-05-03", "2026-05-04")) == 2
    assert len(window(client, "2026-05-04", "2026-05-05")) == 1


def test_event_validation(client):
    bad = {"title": "x", "starts_at": "2026-01-02T00:00:00Z", "ends_at": "2026-01-01T00:00:00Z"}
    post = lambda **extra: client.post(f"{API}/calendar/events", json={**bad, **extra}).status_code  # noqa: E731
    assert post() == 422
    good = {"ends_at": "2026-01-03T00:00:00Z"}
    assert post(**good, timezone="Mars/Base") == 422
    assert post(**good, recurrence="FREQ=SECONDLY") == 422
    assert post(**good, starts_at="2026-01-02T00:00:00") == 422


def test_ics_round_trip(client):
    weekly = event(client, recurrence="FREQ=WEEKLY;COUNT=3", location="Room 1")
    skip = window(client, "2026-03-01", "2026-04-01")[1]["occurrence"]
    client.delete(f"{API}/calendar/events/{weekly['id']}", params={"occurrence": skip})
    event(client, all_day=True, start_date="2026-03-05", end_date="2026-03-06",
          starts_at=None, ends_at=None, title="Trip")  # fmt: skip
    before = window(client, "2026-03-01", "2026-04-01")
    data = client.get(f"{API}/calendar/export.ics").content
    for item in {e["id"] for e in before}:
        client.delete(f"{API}/calendar/events/{item}")
    assert window(client, "2026-03-01", "2026-04-01") == []

    def load():
        return client.post(f"{API}/calendar/import", files={"file": ("a.ics", data)}).json()

    assert load() == {"added": 2, "updated": 0, "skipped": 0}
    after = window(client, "2026-03-01", "2026-04-01")
    keys = ("title", "starts_at", "ends_at", "start_date", "end_date", "location")
    assert [[e[k] for k in keys] for e in after] == [[e[k] for k in keys] for e in before]
    assert load() == {"added": 0, "updated": 2, "skipped": 0}


def test_ics_import_survives_bad_events(client):
    data = b"\r\n".join([
        b"BEGIN:VCALENDAR", b"VERSION:2.0",
        b"BEGIN:VEVENT", b"UID:1", b"SUMMARY:No start", b"END:VEVENT",
        b"BEGIN:VEVENT", b"UID:2", b"DTSTART:20260301T100000Z", b"RRULE:FREQ=SECONDLY",
        b"END:VEVENT",
        b"BEGIN:VEVENT", b"UID:3", b"DTSTART:20260301T100000Z", b"SUMMARY:Fine", b"END:VEVENT",
        b"END:VCALENDAR", b"",
    ])  # fmt: skip
    result = client.post(f"{API}/calendar/import", files={"file": ("a.ics", data)}).json()
    assert result == {"added": 1, "updated": 0, "skipped": 2}
    junk = client.post(f"{API}/calendar/import", files={"file": ("a.ics", b"hello")})
    assert junk.status_code == 422


def test_until_includes_its_last_day():
    rule = recurrence.normalise("RRULE:FREQ=DAILY;UNTIL=20260303T090000Z")
    start = datetime(2026, 3, 1, 14)
    assert len(recurrence.between(rule, start, start, datetime(2026, 4, 1))) == 3
