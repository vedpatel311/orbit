"""Work done between requests, on one background thread."""

import logging
import threading
from collections.abc import Callable

log = logging.getLogger("orbit")

IDLE_SECONDS = 3
AFTER_ERROR_SECONDS = 60


class Worker:
    """Runs each step in turn. A step does a little and says whether there is more to do."""

    def __init__(self, steps: list[Callable[[], bool]], idle: float = IDLE_SECONDS):
        self.steps = steps
        self.idle = idle
        self._stop = self.closing = threading.Event()
        self._thread = threading.Thread(target=self._run, name="orbit-worker", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread.is_alive():
            self._thread.join(timeout=10)

    def _run(self) -> None:
        pause = 0.0
        while not self._stop.wait(pause):
            pause = self.idle
            for step in self.steps:
                try:
                    if step():
                        pause = 0.05
                except Exception:
                    log.exception("Background work failed; trying again later")
                    pause = AFTER_ERROR_SECONDS
                    break
