"""Measures the tasks the local language model finds in pages.

    cd backend && .venv/bin/python ../evaluations/task_eval.py [--write]

Needs Ollama with Orbit's usual model, or ORBIT_OLLAMA_URL. Your own workspace is never opened.
"""

import argparse
import platform
import statistics
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))

from task_data import PAGES  # noqa: E402

from app.ai.runtime import AiRuntime  # noqa: E402
from app.core import migrate  # noqa: E402
from app.core.config import Config  # noqa: E402
from app.core.db import Database  # noqa: E402
from app.services import blocks, pages, task_ideas  # noqa: E402


def measure(ai: AiRuntime, chosen) -> dict:
    right = made = wanted = 0
    times, notes = [], []
    for title, text, expected in chosen:
        with ai.database.write_session() as db:
            page = pages.create(db, title=title, content=blocks.from_markdown(text))
        start = time.perf_counter()
        found = task_ideas.from_page(ai, page.id)
        times.append(time.perf_counter() - start)
        missing = list(expected)
        for idea in found:
            said = f"{idea['quote']} {idea['title']}".casefold()
            hit = next((w for w in missing if w.casefold() in said), None)
            if hit:
                missing.remove(hit)
                right += 1
            else:
                notes.append(f"{title}: suggested “{idea['title']}”")
        notes += [f"{title}: missed “{w}”" for w in missing]
        made += len(found)
        wanted += len(expected)
    precision, recall = right / made if made else 0, right / wanted
    f1 = 2 * precision * recall / (precision + recall) if right else 0
    return {
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "seconds": statistics.median(times),
        "notes": notes,
    }


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--write", action="store_true", help="save the report")
    write = options.parse_args().write
    with tempfile.TemporaryDirectory() as folder:
        config = Config(data_dir=Path(folder), _env_file=None)
        migrate.upgrade(config)
        ai = AiRuntime(config, Database(config.db_path))
        model = ai.settings().model
        halves = {"tuning": PAGES[::2], "test": PAGES[1::2]}
        got = {name: measure(ai, chosen) for name, chosen in halves.items()}
    lines = [
        "# Finding tasks in a page",
        "",
        f"Written by `task_eval.py`. {len(PAGES)} made-up pages, model `{model}`, on"
        f" {platform.system()} {platform.machine()}. The wording of the instructions was chosen on"
        " the tuning half. There are few pages, so one mistake moves the numbers a lot.",
        "",
        "| Pages | Precision | Recall | F1 | Median time |",
        "| --- | --- | --- | --- | --- |",
    ]
    lines += [
        f"| {name}, {len(halves[name])} | {r['precision']:.2f} | {r['recall']:.2f} | {r['f1']:.2f}"
        f" | {r['seconds']:.1f} s |"
        for name, r in got.items()
    ]
    lines += ["", "Mistakes on the test half:", ""]
    lines += [f"- {n}" for n in got["test"]["notes"]] or ["None."]
    report = "\n".join(lines) + "\n"
    print(report, "\nTuning half:", *got["tuning"]["notes"], sep="\n")
    if write:
        (HERE / "task_results.md").write_text(report)


if __name__ == "__main__":
    main()
