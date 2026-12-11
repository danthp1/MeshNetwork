"""Deploy the configured Supabase target using temporary CLI database credentials."""

import argparse
import json
import os
import subprocess
from pathlib import Path

from check_gitops import validate_environment, validate_managed_diff


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--migrations-only", action="store_true")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    config = json.loads((root / "infra/production/environment.json").read_text())
    validate_environment(config)
    target = config["supabase"]
    ref = target["project_ref"]
    if not os.environ.get("SUPABASE_ACCESS_TOKEN"):
        raise SystemExit("Missing production environment secret SUPABASE_ACCESS_TOKEN")
    if os.environ.get("SUPABASE_PROJECT_REF", ref) != ref:
        raise SystemExit("GitHub project reference differs from the GitOps manifest")
    cli = str(root / "scripts/supabase")

    def run(*args: str, capture: bool = False) -> subprocess.CompletedProcess:
        return subprocess.run(
            [cli, *args], cwd=root, check=True, capture_output=capture, text=True
        )

    projects = json.loads(
        run("projects", "list", "--output", "json", capture=True).stdout
    )
    project = next((item for item in projects if item["id"] == ref), None)
    if project is None or any(
        project.get(field) != target[expected]
        for field, expected in (
            ("name", "project_name"),
            ("organization_id", "organization_id"),
            ("region", "region"),
        )
    ):
        raise SystemExit(
            "Refusing deployment: cloud identity differs from the manifest"
        )

    run("link", ref, "--yes")
    run("db", "push", "--remote", "--dry-run")
    run("db", "push", "--remote", "--yes")
    if args.migrations_only:
        print("Supabase migrations deployed; production configuration left unchanged.")
        return
    production_dir = str(root / "infra/production")
    run("config", "diff", f"--remote={ref}", "--workdir", production_dir)
    run("config", "push", f"--remote={ref}", "--workdir", production_dir, "--yes")
    diff = run(
        "config",
        "diff",
        f"--remote={ref}",
        "--workdir",
        production_dir,
        "--output-format",
        "json",
        capture=True,
    )
    validate_managed_diff(json.loads(diff.stdout))
    print("Supabase migrations and declared production configuration deployed.")


if __name__ == "__main__":
    main()
