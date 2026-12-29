import pytest
from fastapi.testclient import TestClient

from app.core.config import Config
from app.main import create_app

HEADERS = {"X-Orbit-Client": "test"}


@pytest.fixture
def config(tmp_path):
    return Config(
        data_dir=tmp_path / "data",
        frontend_dist=tmp_path / "dist",
        max_upload_mb=1,
        background=False,
        _env_file=None,
    )


@pytest.fixture
def client(config):
    with TestClient(create_app(config), base_url="http://localhost:8765", headers=HEADERS) as c:
        yield c


@pytest.fixture
def make_page(client):
    def make(title="Page", text=None, **extra):
        content = [para(text)] if text else []
        response = client.post("/api/v1/pages", json={"title": title, "content": content, **extra})
        assert response.status_code == 201, response.text
        return response.json()

    return make


def para(text, **styles):
    return {
        "id": "x",
        "type": "paragraph",
        "props": {},
        "children": [],
        "content": [{"type": "text", "text": text, "styles": styles}],
    }
