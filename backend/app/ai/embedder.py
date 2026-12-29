"""Turns text into vectors, in this process, with a small Sentence Transformers model."""

import logging
import os
import threading
from importlib.util import find_spec
from pathlib import Path
from typing import Literal, Protocol

import numpy as np

log = logging.getLogger("orbit")

REPO = "sentence-transformers/all-MiniLM-L6-v2"
# Pinned, so the files can't change under us. Only data files are fetched, never code or pickles.
REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
FILES = ["*.json", "*.txt", "model.safetensors", "1_Pooling/*"]
NAME = "all-MiniLM-L6-v2"

State = Literal["not_installed", "missing", "downloading", "ready", "failed"]


class Embedder(Protocol):
    name: str
    state: State

    def warm(self) -> bool:
        """Whether vectors can be made right now. Starts loading if they can't."""
        ...

    def encode(self, texts: list[str]) -> np.ndarray:
        """One normalised row per text."""
        ...


class LocalEmbedder:
    name = NAME

    def __init__(self, models_dir: Path):
        self.models_dir = models_dir
        self._model = None
        self._lock = threading.Lock()
        self._busy: Literal["downloading", "loading"] | None = None
        self._failed = False

    @property
    def state(self) -> State:
        if find_spec("sentence_transformers") is None:
            return "not_installed"
        if self._busy == "downloading":
            return "downloading"
        if self._failed:
            return "failed"
        return "ready" if self._path() else "missing"

    def _path(self) -> Path | None:
        folder = self.models_dir / f"models--{REPO.replace('/', '--')}" / "snapshots" / REVISION
        return folder if (folder / "model.safetensors").exists() else None

    def _start(self, what: Literal["downloading", "loading"], work) -> None:
        with self._lock:
            if self._busy:
                return
            self._busy, self._failed = what, False

        def run():
            try:
                work()
            except Exception:
                self._failed = True
                log.exception("The search model failed while %s", what)
            finally:
                self._busy = None

        threading.Thread(target=run, name=f"embedder-{what}", daemon=True).start()

    def download(self) -> None:
        """Fetch the model from Hugging Face. Only ever called when the user asks for it."""

        def work():
            os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
            from huggingface_hub import snapshot_download

            self.models_dir.mkdir(parents=True, exist_ok=True)
            snapshot_download(
                REPO,
                revision=REVISION,
                cache_dir=self.models_dir,
                allow_patterns=FILES,
                token=False,
            )
            self._load()

        self._start("downloading", work)

    def _load(self) -> None:
        # Importing PyTorch takes seconds, so it happens here and not when Orbit starts.
        from sentence_transformers import SentenceTransformer

        self._model = SentenceTransformer(
            str(self._path()), device="cpu", local_files_only=True, trust_remote_code=False
        )

    def warm(self) -> bool:
        if self._model is None and self.state == "ready":
            self._start("loading", self._load)
        return self._model is not None

    def encode(self, texts: list[str]) -> np.ndarray:
        vectors = self._model.encode(
            texts, batch_size=32, normalize_embeddings=True, show_progress_bar=False
        )
        return np.asarray(vectors, dtype=np.float32)
