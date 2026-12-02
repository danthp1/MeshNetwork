"""Validate the explicit production target and immutable migration history."""

import argparse
import json
import re
import subprocess
from pathlib import Path


def validate_environment(config: dict) -> None:
    if config.get("name") != "production":
        raise ValueError("Expected an explicit production environment")
    supabase = config["supabase"]
    if not re.fullmatch(r"[a-z]{20}", supabase["project_ref"]):
        raise ValueError("Invalid Supabase project reference")
    for key in ("project_name", "organization_id", "region"):
        if not supabase.get(key):
            raise ValueError(f"Missing production Supabase field: {key}")
    if not config["pages"]["url"].startswith("https://"):
        raise ValueError("Production Pages URL must use HTTPS")


def validate_migration_changes(changes: str) -> None:
    for line in changes.splitlines():
        if line and not line.startswith("A\t"):
            raise ValueError(f"Existing migrations are immutable: {line}")


def validate_managed_diff(diff: dict) -> None:
    if diff.get("unmanaged") or any(
        change.get("declared") for change in diff.get("changes", [])
    ):
        raise ValueError("Declared production configuration has not converged")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    config = json.loads((root / "infra/production/environment.json").read_text())
    validate_environment(config)
    if args.base and set(args.base) != {"0"}:
        changes = subprocess.run(
            [
                "git",
                "diff",
                "--name-status",
                "--no-renames",
                args.base,
                "HEAD",
                "--",
                "supabase/migrations/",
            ],
            cwd=root,
            check=True,
            capture_output=True,
            text=True,
        ).stdout
        validate_migration_changes(changes)
    print("Production target and migration history validated.")


if __name__ == "__main__":
    main()
