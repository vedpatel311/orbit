import logging

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Page

PAGES = "/api/v1/pages"


@pytest.mark.parametrize(
    "headers",
    [
        {"Host": "evil.example"},
        {"Host": "localhost:9999"},
        {"Origin": "https://evil.example"},
        {"Origin": "null"},
        {"Sec-Fetch-Site": "cross-site"},
        # Another program on localhost.
        {"Sec-Fetch-Site": "same-site"},
    ],
)
def test_other_sites_can_neither_read_nor_write(client, headers):
    assert client.get(PAGES, headers=headers).status_code == 403
    assert client.post(PAGES, headers=headers, json={"title": "x"}).status_code == 403
    assert client.get(PAGES).json() == []


def test_writing_needs_the_header_a_form_cannot_send(client):
    client.headers.pop("X-Orbit-Client")
    assert client.post(PAGES, json={"title": "x"}).status_code == 403
    opened = {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate"}
    assert client.post(PAGES, headers=opened, json={"title": "x"}).status_code == 403
    assert client.get(PAGES, headers=opened).status_code == 200


def test_every_answer_carries_the_protective_headers(client):
    for path in ("/", PAGES, "/api/v1/nothing", "/api/docs"):
        headers = client.get(path).headers
        assert "script-src 'self'" in headers["content-security-policy"], path
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["cross-origin-resource-policy"] == "same-origin"
        assert "access-control-allow-origin" not in headers


@pytest.mark.parametrize("path", ["/../orbit.db", "/%2e%2e/orbit.db", "/..%2f..%2fdata/orbit.db"])
def test_nothing_outside_the_interface_is_served(client, path):
    assert b"SQLite" not in client.get(path).content
    assert client.get(f"/api/v1/backups/{path}/download").status_code in (404, 405)


def test_what_the_user_wrote_stays_out_of_the_log(client, caplog):
    database = client.app.state.database
    with pytest.raises(IntegrityError) as failed, database.write_session() as db:
        for _ in range(2):
            db.add(Page(id="same", title="My secret plan", content=[]))
            db.flush()
            db.expunge_all()
    with caplog.at_level(logging.ERROR):
        logging.getLogger("orbit").error("Failed", exc_info=failed.value)
    assert "UNIQUE" in caplog.text and "secret" not in caplog.text
