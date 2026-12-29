"""Runtime configuration. Everything has a safe local default."""

import os
import sys
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


def default_data_dir() -> Path:
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "Orbit"
    base = os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share"
    return Path(base) / "orbit"


class Config(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="ORBIT_", env_file=REPO_ROOT / ".env", extra="ignore"
    )

    data_dir: Path = Field(default_factory=default_data_dir)
    # Only the Docker image changes this, because a container has its own localhost.
    host: str = "127.0.0.1"
    port: int = Field(default=8765, ge=1024, le=65535)
    dev_port: int = 5173
    max_upload_mb: int = Field(default=50, ge=1, le=1024)
    # The default model server. Docker points this at the computer it runs on.
    ollama_url: str = "http://127.0.0.1:11434"
    models_dir: Path | None = None
    # Indexing and other work between requests. Tests run it by hand instead.
    background: bool = True
    log_level: str = "INFO"
    frontend_dist: Path = REPO_ROOT / "frontend" / "dist"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "orbit.db"

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def backups_dir(self) -> Path:
        return self.data_dir / "backups"

    @property
    def logs_dir(self) -> Path:
        return self.data_dir / "logs"

    @property
    def models_path(self) -> Path:
        return self.models_dir or self.data_dir / "models"

    @property
    def allowed_hosts(self) -> set[str]:
        ports = (self.port, self.dev_port)
        return {f"{h}:{p}" for h in ("localhost", "127.0.0.1") for p in ports}

    def ensure_dirs(self) -> None:
        for path in (self.data_dir, self.uploads_dir, self.backups_dir, self.logs_dir):
            path.mkdir(parents=True, exist_ok=True)
        # Personal data: readable by the owner only.
        self.data_dir.chmod(0o700)


@lru_cache
def get_config() -> Config:
    return Config()
