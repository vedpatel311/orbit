from collections import namedtuple
from datetime import UTC, datetime, timedelta

import pytest

from app.models import Setting
from app.services import backup_schedule, backups


@pytest.fixture
def step(client, config):
    return lambda: backup_schedule.step(client.app.state.database, config)


def age(config, days):
    """Makes the latest scheduled backup look older."""
    when, path = backup_schedule.made(config)[0]
    path.rename(path.with_name(f"orbit-{when - timedelta(days=days):%Y%m%d-%H%M%S}-scheduled.zip"))


def test_a_backup_is_made_when_due_and_can_be_switched_off(client, config, step):
    def every(value):
        response = client.patch("/api/v1/settings", json={"backup_every": value})
        assert response.status_code == 200, response.text

    assert step() and not step()
    assert backups.validate(backup_schedule.made(config)[0][1])["pages"] >= 0
    age(config, 2)
    every("weekly")
    assert not step()
    every("off")
    age(config, 30)
    assert not step()
    every("daily")
    assert step()


def test_only_old_scheduled_backups_are_cleared_away(config, step):
    config.backups_dir.mkdir(exist_ok=True)
    now = datetime.now(UTC)
    for days in range(1, 60):
        for label in ("scheduled", "automation"):
            name = f"orbit-{now - timedelta(days=days):%Y%m%d-%H%M%S}-{label}.zip"
            (config.backups_dir / name).write_bytes(b"x")
    assert step()
    kept = [round((now - when) / timedelta(days=1)) for when, _ in backup_schedule.made(config)]
    assert kept[:7] == list(range(7)) and len(kept) == 11
    assert max(kept) <= 35
    assert len(list(config.backups_dir.glob("*-automation.zip"))) == 59


def test_a_problem_is_shown_and_tried_again_later(client, config, step, monkeypatch):
    usage = namedtuple("usage", "total used free")
    monkeypatch.setattr(backup_schedule.shutil, "disk_usage", lambda _: usage(1, 1, 0))
    assert not step()
    assert "too little space" in client.get("/api/v1/backups/schedule").json()["problem"]
    monkeypatch.undo()
    assert not step()  # Not every second.
    with client.app.state.database.write_session() as db:
        row = db.get(Setting, backup_schedule.KEY)
        early = datetime.now(UTC) - timedelta(hours=2)
        row.value = {**row.value, "at": early.isoformat()}
        db.commit()
    assert step()
    assert client.get("/api/v1/backups/schedule").json()["problem"] is None
