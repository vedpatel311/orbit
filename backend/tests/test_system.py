import json
import sqlite3
import zipfile

import pytest

from app.core.config import Config
from app.core.errors import Invalid
from app.services import backups

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 32


def upload(client, name, data):
    return client.post("/api/v1/files", files={"file": (name, data)})


# --- Search


def test_search_prefix_accents_ranking(client, make_page):
    body = make_page("Other", "we talked about résumé drafts")
    title = make_page("Resume", "nothing")
    hits = client.get("/api/v1/search", params={"q": "resu"}).json()
    assert [h["entity_id"] for h in hits] == [title["id"], body["id"]]
    assert "\x02résumé\x03" in hits[1]["snippet"]


@pytest.mark.parametrize(
    "query", ['"', "a OR", "NEAR(", "title:x", "*", "' ; DROP TABLE pages", ""]
)
def test_search_accepts_any_text(client, make_page, query):
    make_page("x")
    assert client.get("/api/v1/search", params={"q": query}).status_code == 200


# --- Request guard


def test_guard_blocks_other_sites(client):
    post = lambda **headers: client.post("/api/v1/pages", json={}, headers=headers).status_code  # noqa: E731
    assert post() == 201
    assert post(Host="evil.example") == 403
    assert post(Origin="https://evil.example") == 403
    assert post(Origin="null") == 403
    assert post(**{"Sec-Fetch-Site": "cross-site"}) == 403
    del client.headers["X-Orbit-Client"]
    assert post() == 403
    assert client.get("/api/v1/health", headers={"Host": "rebind.example:8765"}).status_code == 403


def test_errors_do_not_echo_input(client):
    response = client.post("/api/v1/pages", json={"title": ["my secret"]})
    assert response.status_code == 422
    assert "my secret" not in response.text


def test_frontend_never_serves_outside_its_folder(client, config):
    config.frontend_dist.mkdir()
    (config.frontend_dist / "index.html").write_text("app")
    (config.frontend_dist.parent / "secret.txt").write_text("secret")
    for path in ("/../secret.txt", "/%2e%2e/secret.txt", "/pages/abc"):
        assert client.get(path).text == "app"
    assert client.get("/api/v1/nope").status_code == 404


# --- Files


def test_upload_dedupes_and_serves(client):
    first, second = upload(client, "a.png", PNG).json(), upload(client, "b.png", PNG).json()
    assert first["id"] == second["id"]
    response = client.get(f"/api/v1/files/{first['id']}/content")
    assert response.content == PNG
    assert response.headers["content-type"] == "image/png"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in response.headers["content-security-policy"]


@pytest.mark.parametrize(
    ("name", "data", "status"),
    [
        ("run.sh", b"echo", 422),
        ("page.html", b"<b>", 422),
        ("fake.png", b"MZ....", 422),
        ("empty.txt", b"", 422),
        ("big.txt", b"a" * (1024 * 1024 + 1), 413),
        ("bin.txt", b"a\x00", 422),
    ],
)
def test_bad_uploads_leave_nothing_behind(client, config, name, data, status):
    assert upload(client, name, data).status_code == status
    assert list(config.uploads_dir.iterdir()) == []


def test_upload_name_cannot_escape(client):
    assert upload(client, "../../etc/x.txt", b"hi").json()["name"] == "x.txt"


def test_svg_is_download_only(client):
    record = upload(client, "a.svg", b"<svg onload='x'/>").json()
    header = client.get(f"/api/v1/files/{record['id']}/content").headers["content-disposition"]
    assert header.startswith("attachment")


# --- Settings


def test_settings_merge_and_validate(client):
    client.patch("/api/v1/settings", json={"theme": "dark"})
    client.patch("/api/v1/settings", json={"display_name": "Ada"})
    settings = client.get("/api/v1/settings").json()
    assert (settings["theme"], settings["display_name"]) == ("dark", "Ada")
    assert client.patch("/api/v1/settings", json={"theme": "neon"}).status_code == 422


# --- Backups


def test_backup_restores_into_a_separate_folder(client, config, make_page, tmp_path):
    page = make_page("Precious", "words")
    file = upload(client, "a.png", PNG).json()
    name = client.post("/api/v1/backups").json()["name"]
    archive = config.backups_dir / name
    assert backups.validate(archive)["pages"] == 1

    other = Config(data_dir=tmp_path / "other", _env_file=None)
    assert backups.restore(other, archive) is None
    conn = sqlite3.connect(other.db_path)
    assert conn.execute("SELECT id, title FROM pages").fetchall() == [(page["id"], "Precious")]
    sha = conn.execute("SELECT sha256 FROM files WHERE id = ?", (file["id"],)).fetchone()[0]
    conn.close()
    assert (other.uploads_dir / sha[:2] / sha).read_bytes() == PNG


def test_restore_keeps_replaced_data(client, config, make_page, tmp_path):
    make_page("old")
    archive = backups.create(config)
    other = Config(data_dir=tmp_path / "other", _env_file=None)
    backups.restore(other, archive)
    aside = backups.restore(other, archive)
    assert (aside / "orbit.db").exists() and other.db_path.exists()


def test_damaged_backups_are_refused(client, config, make_page, tmp_path):
    make_page("a")
    good = backups.create(config)
    with zipfile.ZipFile(good) as archive:
        contents = {n: archive.read(n) for n in archive.namelist()}

    def rebuild(changes):
        path = tmp_path / "bad.zip"
        with zipfile.ZipFile(path, "w") as archive:
            for name, data in {**contents, **changes}.items():
                archive.writestr(name, data)
        return path

    manifest = json.loads(contents["manifest.json"])
    manifest["entries"]["../evil"] = "0" * 64
    bad = [
        rebuild({"orbit.db": b"junk"}),
        rebuild({"extra": b"x"}),
        rebuild({"../evil": b"x", "manifest.json": json.dumps(manifest)}),
    ]
    (tmp_path / "text.zip").write_text("not a zip")
    for path in [*bad[-1:], tmp_path / "text.zip"]:
        with pytest.raises(Invalid):
            backups.validate(path)
    for changes in ({"orbit.db": b"junk"}, {"extra": b"x"}):
        with pytest.raises(Invalid):
            backups.validate(rebuild(changes))
    assert not (tmp_path.parent / "evil").exists()


def test_backup_download_rejects_paths(client):
    for name in ("..%2Forbit.db", "orbit.db", "orbit-20260101-000000.zip"):
        assert client.get(f"/api/v1/backups/{name}/download").status_code == 404
