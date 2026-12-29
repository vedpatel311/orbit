"""Measures how long Orbit takes to answer with a large made-up workspace.

    cd backend && .venv/bin/python ../evaluations/speed_eval.py [--pages 5000] [--write]

Uses a temporary folder. Vectors are made of word counts and not by the search model, because only
the time to compare them is measured, so a real search takes some milliseconds more.
"""

import argparse
import platform
import random
import re
import statistics
import sys
import tempfile
import time
import zlib
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))

import numpy as np  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.config import Config  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Project  # noqa: E402
from app.services import events, pages, tasks  # noqa: E402

ROUNDS = 15


class WordCounts:
    name, state = "words", "ready"

    def warm(self):
        return True

    def encode(self, texts):
        rows = np.zeros((len(texts), 384), dtype=np.float32)
        for row, text in zip(rows, texts, strict=True):
            for word in re.findall(r"\w+", text.lower()):
                row[zlib.crc32(word.encode()) % 384] += 1
            row /= np.linalg.norm(row) or 1
        return rows


def fill(app, count: int) -> str:
    """Pages of about 300 words, as many tasks, and a tenth as many events. Returns a page."""
    rng = random.Random(1)  # noqa: S311
    syllables = [a + b for a in "bdfgklmnprst" for b in "aeiou"]
    words = ["".join(rng.choices(syllables, k=rng.randint(2, 4))) for _ in range(6000)]
    # A few words are common and most are rare, as in a real language.
    weights = [1 / (n + 3) for n in range(len(words))]
    say = lambda k: " ".join(rng.choices(words, weights, k=k))  # noqa: E731
    para = lambda k: {  # noqa: E731
        "id": f"{rng.random()}",
        "type": "paragraph",
        "props": {},
        "children": [],
        "content": [{"type": "text", "text": say(k), "styles": {}}],
    }
    today, made = date.today(), []
    with app.state.database.write_session() as db:
        projects = [Project(id=f"p{n}", name=say(2)) for n in range(40)]
        db.add_all(projects)
        db.flush()
        for n in range(count):
            parent = rng.choice(made) if made and rng.random() < 0.6 else None
            page = pages.create(
                db,
                title=say(3),
                parent_id=parent,
                content=[para(60) for _ in range(5)],
                commit=False,
            )
            made.append(page.id)
            due = today + timedelta(days=rng.randint(-30, 200))
            values = {"title": say(5), "project_id": f"p{n % 40}", "due_date": due}
            tasks.create(db, values, commit=False)
            if n % 10 == 0:
                values = {"title": say(3), "all_day": True, "start_date": due, "end_date": due}
                events.create(db, values, commit=False)
        db.commit()
    while app.state.ai.index_step():
        pass
    app.state.database.tune()  # As Orbit does every hour.
    return made[0]


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--pages", type=int, default=5000)
    options.add_argument("--write", action="store_true", help="save the report")
    args = options.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        config = Config(data_dir=Path(folder), background=False, _env_file=None)
        app = create_app(config)
        with TestClient(
            app, base_url="http://localhost:8765", headers={"X-Orbit-Client": "speed"}
        ) as client:
            ai = app.state.ai
            ai.embedder = ai.index.embedder = WordCounts()
            page = fill(app, args.pages)
            size = config.db_path.stat().st_size / 1e6
            rows = measure(client, page)
    lines = [
        "# Speed with a large workspace",
        "",
        f"Written by `speed_eval.py`. {args.pages:,} made-up pages of about 300 words,"
        f" {args.pages:,} tasks and {args.pages // 10:,} events, {size:,.0f} MB, on"
        f" {platform.system()} {platform.machine()}. {ROUNDS} requests each, without the time the"
        " browser needs to draw.",
        "",
        "| Request | Median | Slowest |",
        "| --- | --- | --- |",
        *(f"| {name} | {statistics.median(t):.0f} ms | {max(t):.0f} ms |" for name, t in rows),
    ]
    report = "\n".join(lines) + "\n"
    print(report)
    if args.write:
        (HERE / "speed_results.md").write_text(report)


def measure(client, page: str) -> list[tuple[str, list[float]]]:
    first = client.get(f"/api/v1/pages/{page}").json()
    word = first["title"].split()[0]
    rare = first["title"]
    now = date.today()
    window = {
        "start": f"{now}T00:00:00Z",
        "end": f"{now + timedelta(days=42)}T00:00:00Z",
        "first": f"{now}",
        "last": f"{now + timedelta(days=42)}",
    }
    version = first["version"]

    def save():
        nonlocal version
        body = {"content": first["content"], "base_version": version}
        response = client.put(f"/api/v1/pages/{page}", json=body)
        response.raise_for_status()
        version = response.json()["version"]

    def get(path, **params):
        def run():
            client.get(f"/api/v1{path}", params=params).raise_for_status()

        return run

    asked = {
        "List of all pages (sidebar)": get("/pages"),
        "Open a page": get(f"/pages/{page}"),
        "Save a page": save,
        "Search a common word": get("/search", q=word),
        "Search a few words": get("/search", q=rare),
        "Tasks": get("/tasks"),
        "What to do next": get("/tasks/next"),
        "Projects": get("/projects"),
        "Six weeks of the calendar": get("/calendar/events", **window),
        "Suggestions on a page": get(f"/pages/{page}/connections"),
        "Knowledge map": get("/graph"),
    }
    rows = []
    for name, run in asked.items():
        times = []
        for _ in range(ROUNDS):
            start = time.perf_counter()
            run()
            times.append((time.perf_counter() - start) * 1000)
        rows.append((name, times))
    return rows


if __name__ == "__main__":
    main()
