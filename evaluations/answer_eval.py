"""Measures the assistant's answers: right, with the right source, and honest about gaps.

    cd backend && .venv/bin/python ../evaluations/answer_eval.py [--write]

Needs Ollama with Orbit's usual model, and the same things as search_eval.py. Takes a few minutes.
The answers are checked by looking for the fact in them, so read the listed mistakes too.
"""

import argparse
import os
import platform
import re
import statistics
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "backend"))

from answer_data import QUESTIONS  # noqa: E402
from search_data import NOTES  # noqa: E402
from search_eval import ready_model  # noqa: E402

from app.ai.runtime import AiRuntime  # noqa: E402
from app.core import migrate  # noqa: E402
from app.core.config import Config  # noqa: E402
from app.core.db import Database  # noqa: E402
from app.services import assistant, blocks, pages  # noqa: E402

DECLINED = re.compile(
    r"(couldn.t|could not|can.t|cannot|did(n.t| not)) find|(do(es)?n.t|do(es)? not|no) "
    r"(\w+ ){0,4}(contain|mention|say|specify|include|information|record|state|list)"
    r"|not (mentioned|specified|listed|included|recorded|stated|in (your|the))",
    re.I,
)


def measure(ai: AiRuntime, notes: dict[str, str]) -> dict:
    right, cited, declined, invented, first, whole, mistakes = (
        [],
        [],
        [],
        [],
        [],
        [],
        [],
    )
    for question, facts, note in QUESTIONS:
        start = time.perf_counter()
        said, sources, begun = "", {}, None
        for event in assistant.ask(ai, question, None):
            if event["type"] == "start":
                sources = {s["number"]: notes.get(s["entity_id"]) for s in event["sources"]}
            elif event["type"] == "text":
                begun = begun or time.perf_counter() - start
                said += event["text"]
            elif event["type"] == "error":
                sys.exit(event["message"])
        first.append(begun or 0)
        whole.append(time.perf_counter() - start)
        no = said == assistant.NOTHING_FOUND or bool(DECLINED.search(said))
        if note:
            good = any(f in said.casefold() for f in facts)
            right.append(good)
            cited.append(note in {sources.get(int(n)) for n in re.findall(r"\[(\d+)\]", said)})
            invented.append(not good and not no)
        else:
            good = no
            declined.append(no)
        if not good:
            mistakes.append(f"{question} “{' '.join(said.split())[:160]}”")
    share = lambda values: sum(values) / len(values)  # noqa: E731
    return {
        "right": share(right),
        "cited": share(cited),
        "wrong": share(invented),
        "declined": share(declined),
        "first": statistics.median(first),
        "whole": statistics.median(whole),
        "mistakes": mistakes,
    }


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--write", action="store_true", help="save the report")
    write = options.parse_args().write
    with tempfile.TemporaryDirectory() as folder:
        config = Config(data_dir=Path(folder), _env_file=None)
        migrate.upgrade(config)
        embedder = ready_model(Path(os.environ.get("ORBIT_MODELS_DIR", folder)))
        ai = AiRuntime(config, Database(config.db_path), embedder)
        notes = {}
        with ai.database.write_session() as db:
            for key, (title, body) in NOTES.items():
                page = pages.create(db, title=title, content=blocks.from_markdown(body))
                notes[page.id] = key
        while ai.index_step():
            pass
        model = ai.settings().model
        got = {"By words and meaning (Orbit)": measure(ai, notes)}
        ai.active_index = lambda: None
        got["By words only"] = measure(ai, notes)
    known = sum(bool(n) for _, _, n in QUESTIONS)
    lines = [
        "# Answers from the workspace",
        "",
        f"Written by `answer_eval.py`. {known} questions that {len(NOTES)} made-up notes answer and"
        f" {len(QUESTIONS) - known} that they don't, model `{model}`, on {platform.system()}"
        f" {platform.machine()}. An answer counts as right when the fact is in it. Every run"
        " differs a little, and one question is worth several points.",
        "",
        "| Notes found | Right | Right note cited | Wrong fact | Admits it isn't there"
        " | First word | Whole answer |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for name, r in got.items():
        numbers = " | ".join(f"{r[k]:.2f}" for k in ("right", "cited", "wrong", "declined"))
        lines.append(f"| {name} | {numbers} | {r['first']:.1f} s | {r['whole']:.1f} s |")
    lines += ["", "Orbit's mistakes:", ""]
    lines += [f"- {m}" for m in next(iter(got.values()))["mistakes"]] or ["None."]
    report = "\n".join(lines) + "\n"
    print(report)
    if write:
        (HERE / "answer_results.md").write_text(report)


if __name__ == "__main__":
    main()
