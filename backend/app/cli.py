"""Maintenance commands: python -m app.cli serve|backup|verify|restore|health"""

import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

from app.core.config import get_config
from app.core.errors import OrbitError
from app.services import backups


def running_health() -> dict | None:
    config = get_config()
    url = f"http://127.0.0.1:{config.port}/api/v1/health"
    try:
        with urllib.request.urlopen(url, timeout=3) as response:  # noqa: S310 (fixed local URL)
            return json.load(response)
    except (urllib.error.URLError, OSError, ValueError):
        return None


def main() -> int:
    parser = argparse.ArgumentParser(prog="orbit")
    sub = parser.add_subparsers(dest="command", required=True)
    serve = sub.add_parser("serve")
    serve.add_argument("--reload", action="store_true")
    sub.add_parser("backup")
    sub.add_parser("health")
    sub.add_parser("verify").add_argument("archive", type=Path)
    restore = sub.add_parser("restore")
    restore.add_argument("archive", type=Path)
    restore.add_argument("--yes", action="store_true", help="skip the confirmation question")
    args = parser.parse_args()
    config = get_config()

    try:
        if args.command == "serve":
            import uvicorn

            uvicorn.run(
                "app.main:create_app",
                factory=True,
                host=config.host,
                port=config.port,
                reload=args.reload,
                log_level="warning",
                server_header=False,
            )
        elif args.command == "backup":
            print(f"Backup saved and verified: {backups.create(config)}")
        elif args.command == "verify":
            info = backups.validate(args.archive)
            print(
                f"Backup is valid: {info['pages']} pages, "
                f"{len(info['entries']) - 1} files, made {info['created_at']}"
            )
        elif args.command == "health":
            info = running_health()
            if info is None:
                print(f"Orbit is not responding on http://localhost:{config.port}")
                return 1
            print(
                f"Orbit {info['version']} is running at http://localhost:{config.port} "
                f"with {info['pages']} pages. Data: {info['data_dir']}"
            )
        elif args.command == "restore":
            if running_health():
                print("Stop Orbit first with ./scripts/stop.sh")
                return 1
            info = backups.validate(args.archive)
            print(f"This backup has {info['pages']} pages and was made {info['created_at']}.")
            print(f"It will replace the data in {config.data_dir}. Current data is kept aside.")
            if not args.yes and input("Type 'restore' to continue: ").strip() != "restore":
                print("Nothing was changed.")
                return 1
            aside = backups.restore(config, args.archive)
            print("Restored." + (f" Your previous data is in {aside}" if aside else ""))
    except OrbitError as exc:
        print(f"Error: {exc.message}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
