from datetime import timedelta

import pytest
from conftest import para
from fakes import FakeProvider

from app.models import LivingPage, Page
from app.services import agents, blocks, living


@pytest.fixture
def page(client, make_page):
    make_page("Diary", "Planted tulips")
    return make_page("What I did")


@pytest.fixture
def set_up(client, page):
    review = next(a for a in client.get("/api/v1/agents").json() if a["name"] == "Weekly review")

    def set_up(**extra):
        body = {"agent_id": review["id"], "repeat": "FREQ=DAILY", "time": "08:00"} | extra
        response = client.put(f"/api/v1/pages/{page['id']}/living", json=body)
        assert response.status_code == 200, response.text
        return response.json()

    return set_up


@pytest.fixture
def work(client, page):
    state = client.app.state

    def work(*answers, ahead=None):
        state.ai.provider_for = lambda _: FakeProvider(*answers)
        if ahead:
            with state.database.write_session() as db:
                row = db.query(LivingPage).one()
                row.next_run_at = row.next_run_at and row.next_run_at - ahead
                db.commit()
        for _ in range(20):
            if not living.step(state.database) and not agents.step(state.ai):
                return client.get(f"/api/v1/pages/{page['id']}/living").json()
        raise AssertionError("It never comes to rest")

    return work


def says(text):
    return (f"{text} [1].", '{"tasks": []}')


def text(client, page):
    content = client.get(f"/api/v1/pages/{page['id']}").json()["content"]
    return blocks.to_plain_text(content)


def save(client, page, change):
    now = client.get(f"/api/v1/pages/{page['id']}").json()
    body = {"base_version": now["version"], "content": change(now["content"])}
    assert client.put(f"/api/v1/pages/{page['id']}", json=body).status_code == 200


def refresh(client, page, work, words):
    assert client.post(f"/api/v1/pages/{page['id']}/living/refresh").status_code == 202
    return work(*says(words))


def test_only_its_own_part_is_rewritten(client, page, set_up, work):
    save(client, page, lambda _: [para("My intro")])
    set_up()
    state = refresh(client, page, work, "First text")
    assert not state["refreshing"] and state["refreshed_at"] and state["sources"]
    assert not state["can_undo"]
    # The user adds a line below, and the editor fills in what it always does.
    save(
        client,
        page,
        lambda old: [
            *({**b, "props": {"textColor": "default", **b["props"]}} for b in old),
            para("My ending"),
        ],
    )
    refresh(client, page, work, "Second text")
    now = text(client, page)
    assert "First text" not in now
    assert now.index("My intro") < now.index("Second text") < now.index("My ending")
    assert len(client.get("/api/v1/pages").json()) == 2


def test_what_the_user_changed_in_it_is_kept(client, page, set_up, work):
    set_up()
    refresh(client, page, work, "First text")

    def change(old):
        old[0]["content"] = [{"type": "text", "text": "First text, corrected", "styles": {}}]
        return old

    save(client, page, change)
    refresh(client, page, work, "Second text")
    assert "First text, corrected" in text(client, page) and "Second text" in text(client, page)


def test_undo_keeps_what_the_user_wrote_since(client, page, set_up, work):
    set_up()
    refresh(client, page, work, "First text")
    assert refresh(client, page, work, "Second text")["can_undo"]
    save(client, page, lambda old: [*old, para("My ending")])
    back = client.post(f"/api/v1/pages/{page['id']}/living/undo").json()
    now = text(client, page)
    assert "First text" in now and "Second text" not in now and "My ending" in now
    assert not back["can_undo"]
    assert client.post(f"/api/v1/pages/{page['id']}/living/undo").status_code == 409
    # The text that came back is still recognised as Orbit's.
    refresh(client, page, work, "Third text")
    assert "First text" not in text(client, page)


def test_a_version_from_the_history_is_refreshed_cleanly(client, page, set_up, work):
    set_up()
    refresh(client, page, work, "First text")
    refresh(client, page, work, "Second text")
    versions = client.get(f"/api/v1/pages/{page['id']}/revisions").json()
    before = next(v for v in versions if v["reason"] == "living")
    url = f"/api/v1/pages/{page['id']}/revisions/{before['id']}/restore"
    assert client.post(url).status_code == 200 and "First text" in text(client, page)
    refresh(client, page, work, "Third text")
    assert "First text" not in text(client, page) and "Third text" in text(client, page)


def test_the_clock_waits_until_nobody_is_writing(client, page, set_up, work):
    set_up()
    save(client, page, lambda _: [para("Just typed")])
    assert work(*says("New"), ahead=timedelta(days=1))["refreshing"]
    assert "New" not in text(client, page)
    with client.app.state.database.write_session() as db:
        db.get(Page, page["id"]).updated_at -= timedelta(minutes=3)
        db.commit()
    assert not work()["refreshing"] and "New" in text(client, page)


def test_paused_pages_rest_and_failures_leave_the_text(client, page, set_up, work):
    assert set_up(paused=True)["next_run_at"] is None
    assert not work(*says("New"), ahead=timedelta(days=9))["refreshing"]
    set_up()
    refresh(client, page, work, "First text")
    client.post(f"/api/v1/pages/{page['id']}/living/refresh")
    after = work()
    assert after["problem"] and not after["refreshing"] and after["next_run_at"]
    assert "First text" in text(client, page)


def test_it_can_be_stopped_and_needs_a_task(client, page, set_up, work):
    set_up()
    refresh(client, page, work, "First text")
    assert client.delete(f"/api/v1/pages/{page['id']}/living").status_code == 204
    assert client.get(f"/api/v1/pages/{page['id']}/living").json() is None
    assert "First text" in text(client, page)
    research = next(a for a in client.get("/api/v1/agents").json() if a["name"] == "Research")
    body = {"agent_id": research["id"]}
    assert client.put(f"/api/v1/pages/{page['id']}/living", json=body).status_code == 422
