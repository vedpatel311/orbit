"""Measures search: words only, meaning only, and both together as Orbit uses it.

    cd backend && .venv/bin/python ../evaluations/search_eval.py [--write]

Needs `./scripts/setup.sh --ai` and the search model. It downloads the model if ORBIT_MODELS_DIR (or
a temporary folder) doesn't hold it. Your own workspace is never opened.
"""

import argparse
import os
import platform
import statistics
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))

from search_data import NOTES, QUESTIONS  # noqa: E402

from app.ai.embedder import LocalEmbedder  # noqa: E402
from app.core import migrate  # noqa: E402
from app.core.config import Config  # noqa: E402
from app.core.db import Database  # noqa: E402
from app.services import search  # noqa: E402
from app.services.semantic import SemanticIndex  # noqa: E402

K = 5
CUTOFFS = (0.0, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5)


def score(rank, questions):
    """Averages over questions with an answer, and how often nothing is shown when there is none."""
    recall, reciprocal, precision, silent, times = [], [], [], [], []
    for question, answers, _ in questions:
        start = time.perf_counter()
        found = rank(question)[:K]
        times.append((time.perf_counter() - start) * 1000)
        if not answers:
            silent.append(not found)
            continue
        good = [n for n, f in enumerate(found, 1) if f in answers]
        recall.append(len(good) / len(answers))
        precision.append(len(good) / len(found) if found else 0)
        reciprocal.append(1 / good[0] if good else 0)
    mean = lambda values: statistics.mean(values) if values else float("nan")  # noqa: E731
    return {
        "recall": mean(recall),
        "mrr": mean(reciprocal),
        "precision": mean(precision),
        "silent": mean(silent),
        "ms": statistics.median(times),
    }


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--write", action="store_true", help="save the report")
    write = options.parse_args().write
    with tempfile.TemporaryDirectory() as folder:
        models = Path(os.environ.get("ORBIT_MODELS_DIR", folder))
        report = run(Path(folder), models)
    print(report)
    if write:
        (HERE / "search_results.md").write_text(report)


def run(folder: Path, models: Path) -> str:
    database = open_database(folder)
    embedder = ready_model(models)
    index = SemanticIndex(embedder)
    with database.write_session() as db:
        for key, (title, body) in NOTES.items():
            search.index(db, "page", key, title, body)
        db.commit()
    start = time.perf_counter()
    while index.step(database):
        pass
    encoding = (time.perf_counter() - start) / len(NOTES) * 1000

    with database.read_session() as db:

        def by_words(q):
            return [h["entity_id"] for h in search.keyword_search(db, q)]

        def by_meaning(q, least):
            found = index.nearest(db, q, 40, least)
            return list(dict.fromkeys(m.entity_id for m in found))

        def by_both(q, least):
            search.LEAST_SIMILAR = least
            return [h["entity_id"] for h in search.search(db, q, index=index)]

        used = search.LEAST_SIMILAR
        tuning, test = QUESTIONS[::2], QUESTIONS[1::2]
        sweep = [(c, score(lambda q, c=c: by_both(q, c), tuning)) for c in CUTOFFS]
        ways = {
            "Words only": by_words,
            "Meaning only": lambda q: by_meaning(q, used),
            "Both (Orbit)": lambda q: by_both(q, used),
        }
        rows = []
        for name, way in ways.items():
            for kind in ("same words", "other words"):
                got = score(way, [q for q in test if q[2] == kind])
                rows.append((name, kind, got))
            rows.append((name, "no answer", score(way, [q for q in test if q[2] == "no answer"])))
        misses = [q for q, a, _ in test if a and not set(a) & set(by_both(q, used)[:K])]
    return format_report(sweep, rows, misses, used, encoding, embedder.name, len(tuning), len(test))


def open_database(folder: Path) -> Database:
    config = Config(data_dir=folder, _env_file=None)
    config.data_dir.mkdir(exist_ok=True)
    migrate.upgrade(config)
    return Database(config.db_path)


def ready_model(models: Path) -> LocalEmbedder:
    embedder = LocalEmbedder(models)
    if embedder.state == "missing":
        print("Downloading the search model, 90 MB…", file=sys.stderr)
        embedder.download()
    # It downloads and loads in the background.
    for _ in range(600):
        if embedder.state in ("not_installed", "failed"):
            break
        if embedder.warm():
            return embedder
        time.sleep(0.2)
    sys.exit("The search model isn't available. Run ./scripts/setup.sh --ai first.")


def format_report(sweep, rows, misses, used, encoding, model, tuning, test) -> str:
    cell = lambda v: "" if v != v else f"{v:.2f}"  # noqa: E731
    lines = [
        "# Search results",
        "",
        f"Written by `search_eval.py`. {len(NOTES)} made-up notes, {len(QUESTIONS)} questions,"
        f" model `{model}`, on {platform.system()} {platform.machine()}.",
        "The notes and questions were written for this test by Orbit's author, so real notes will"
        " give other numbers. They are useful for comparing ways of searching.",
        "",
        f"## On the {test} test questions",
        "",
        f"| Search | Questions | Found in first {K} | Rank (MRR) | Precision | Shows nothing"
        " when nothing fits | Median time |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    lines += [
        f"| {name} | {kind} | {cell(s['recall'])} | {cell(s['mrr'])} | {cell(s['precision'])}"
        f" | {cell(s['silent'])} | {s['ms']:.1f} ms |"
        for name, kind, s in rows
    ]
    lines += [
        "",
        "Missed by Orbit: " + ("; ".join(f"“{m}”" for m in misses) or "none") + ".",
        "",
        f"Preparing a note takes {encoding:.0f} ms.",
        "",
        f"## Choosing the cut-off, on the other {tuning} questions",
        "",
        f"Passages less similar than this are left out. Orbit uses {used}.",
        "",
        "| Cut-off | Found | Rank (MRR) | Precision | Shows nothing when nothing fits |",
        "| --- | --- | --- | --- | --- |",
    ]
    lines += [
        f"| {c} | {cell(s['recall'])} | {cell(s['mrr'])} | {cell(s['precision'])}"
        f" | {cell(s['silent'])} |"
        for c, s in sweep
    ]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    main()
