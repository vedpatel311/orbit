from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from fastapi.testclient import TestClient

from app.main import create_app
from app.services import pages as service
from tests.conftest import HEADERS, para

API = "/api/v1/pages"


def ids(client):
    return {p["id"] for p in client.get(API).json()}


def save(client, page, **body):
    return client.put(f"{API}/{page['id']}", json={"base_version": page["version"], **body})


def test_page_survives_restart(config):
    def start():
        return TestClient(create_app(config), base_url="http://localhost:8765", headers=HEADERS)

    with start() as client:
        page = client.post(API, json={"title": "Keep me", "content": [para("héllo")]}).json()
    with start() as client:
        again = client.get(f"{API}/{page['id']}").json()
    assert again["content"] == [para("héllo")]
    assert again["created_at"] == page["created_at"]
    assert again["created_at"].endswith("Z")


def test_stale_save_is_refused_and_loses_nothing(client, make_page):
    page = make_page("A", "one")
    assert save(client, page, content=[para("two")]).json()["version"] == 2
    stale = save(client, page, content=[para("overwrite")])
    assert stale.status_code == 409
    assert stale.json()["error"]["details"] == {"current_version": 2}
    assert client.get(f"{API}/{page['id']}").json()["content"] == [para("two")]


def test_concurrent_saves_let_exactly_one_win(client, make_page):
    page = make_page("A", "start")
    with ThreadPoolExecutor(8) as pool:
        codes = list(
            pool.map(lambda i: save(client, page, content=[para(str(i))]).status_code, range(16))
        )
    assert sorted(codes) == [200] + [409] * 15


def test_unchanged_save_keeps_version(client, make_page):
    page = make_page("A", "same")
    assert save(client, page, content=[para("same")]).json()["version"] == 1


def test_revisions_and_restore(client, make_page, monkeypatch):
    monkeypatch.setattr(service, "REVISION_INTERVAL", timedelta(0))
    page = make_page("A", "first")
    page = save(client, page, content=[para("second")]).json()
    page = save(client, page, title="B").json()
    revisions = client.get(f"{API}/{page['id']}/revisions").json()
    assert [r["page_version"] for r in revisions] == [2, 1]
    oldest = f"{API}/{page['id']}/revisions/{revisions[-1]['id']}"
    restored = client.post(oldest + "/restore").json()
    assert (restored["title"], restored["content"]) == ("A", [para("first")])
    # The state replaced by the restore is itself recoverable.
    latest = client.get(f"{API}/{page['id']}/revisions").json()[0]
    assert (latest["reason"], latest["title"]) == ("before_restore", "B")
    assert client.get("/api/v1/search?q=first").json()[0]["entity_id"] == page["id"]


def test_revisions_are_throttled(client, make_page):
    page = make_page("A", "0")
    for i in range(1, 5):
        page = save(client, page, content=[para(str(i))]).json()
    assert len(client.get(f"{API}/{page['id']}/revisions").json()) == 1


def test_move_reorders_and_blocks_cycles(client, make_page):
    a, b, c = make_page("a"), make_page("b"), make_page("c")
    client.post(f"{API}/{c['id']}/move", json={"parent_id": None, "index": 0})
    assert [p["title"] for p in client.get(API).json()] == ["c", "a", "b"]
    client.post(f"{API}/{b['id']}/move", json={"parent_id": a["id"], "index": 0})
    cycle = client.post(f"{API}/{a['id']}/move", json={"parent_id": b["id"], "index": 0})
    assert cycle.status_code == 422
    assert client.get(f"{API}/{a['id']}").json()["updated_at"] == a["updated_at"]


def test_trash_restores_the_same_set(client, make_page):
    root = make_page("root")
    kid = make_page("kid", parent_id=root["id"])
    earlier = make_page("earlier", "needle", parent_id=root["id"])
    client.delete(f"{API}/{earlier['id']}")
    client.delete(f"{API}/{root['id']}")
    assert ids(client) == set()
    assert client.get("/api/v1/search?q=needle").json() == []
    assert client.get(f"{API}/{kid['id']}").status_code == 404
    assert {p["id"] for p in client.get(f"{API}/trash").json()} == {root["id"], earlier["id"]}
    client.post(f"{API}/trash/{root['id']}/restore")
    assert ids(client) == {root["id"], kid["id"]}


def test_delete_forever_needs_trash_and_spares_separate_items(client, make_page):
    root = make_page("root")
    earlier = make_page("earlier", parent_id=root["id"])
    assert client.delete(f"{API}/trash/{root['id']}").status_code == 404
    client.delete(f"{API}/{earlier['id']}")
    client.delete(f"{API}/{root['id']}")
    assert client.delete(f"{API}/trash/{root['id']}").status_code == 204
    assert [p["id"] for p in client.get(f"{API}/trash").json()] == [earlier["id"]]
    client.post(f"{API}/trash/{earlier['id']}/restore")
    assert ids(client) == {earlier["id"]}


def test_duplicate_copies_children(client, make_page):
    root = make_page("root", "body")
    make_page("kid", parent_id=root["id"])
    copy = client.post(f"{API}/{root['id']}/duplicate").json()
    assert copy["title"] == "root (copy)"
    kids = [p for p in client.get(API).json() if p["parent_id"] == copy["id"]]
    assert [k["title"] for k in kids] == ["kid"]


def test_backlinks_follow_edits(client, make_page):
    target = make_page("target")
    link = {"type": "pageMention", "props": {"pageId": target["id"], "title": "target"}}
    source = make_page("source", content=[{**para(""), "content": [link]}])
    url = f"{API}/{target['id']}/backlinks"
    assert [b["id"] for b in client.get(url).json()] == [source["id"]]
    save(client, source, content=[para("gone")])
    assert client.get(url).json() == []


def test_opening_a_page_does_not_count_as_editing(client, make_page):
    page = make_page("a")
    client.post(f"{API}/{page['id']}/opened")
    after = client.get(f"{API}/{page['id']}").json()
    assert after["last_opened_at"] and after["updated_at"] == page["updated_at"]


def test_unsafe_links_are_neutralised(client, make_page):
    link = {"type": "link", "href": "java\nscript:alert(1)", "content": []}
    page = make_page("a", content=[{**para(""), "content": [link]}])
    assert page["content"][0]["content"][0]["href"] == ""


def test_malformed_content_is_refused(client):
    assert client.post(API, json={"content": [{"no": "type"}]}).status_code == 422
    assert client.post(API, json={"content": [], "surprise": 1}).status_code == 422
