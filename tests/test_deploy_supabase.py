"""Deployment scope tests: no real credentials or network calls."""

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize("migrations_only", [True, False])
def test_migration_only_preserves_production_configuration(
    monkeypatch, migrations_only
):
    root = Path(__file__).resolve().parents[1]
    monkeypatch.syspath_prepend(str(root / "scripts"))
    spec = importlib.util.spec_from_file_location(
        "deploy_under_test", root / "scripts/deploy_supabase.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    target = json.loads((root / "infra/production/environment.json").read_text())[
        "supabase"
    ]
    commands = []

    def run(command, **kwargs):
        commands.append(command)
        output = "[]"
        if "projects" in command:
            output = json.dumps(
                [
                    {
                        "id": target["project_ref"],
                        "name": target["project_name"],
                        "organization_id": target["organization_id"],
                        "region": target["region"],
                    }
                ]
            )
        return subprocess.CompletedProcess(command, 0, stdout=output)

    monkeypatch.setenv("SUPABASE_ACCESS_TOKEN", "SYNTHETIC_TEST_ONLY")
    monkeypatch.setenv("SUPABASE_PROJECT_REF", target["project_ref"])
    monkeypatch.setattr(
        sys, "argv", ["deploy"] + (["--migrations-only"] if migrations_only else [])
    )
    monkeypatch.setattr(module.subprocess, "run", run)
    monkeypatch.setattr(module, "validate_managed_diff", lambda _: None)
    module.main()
    assert any("--dry-run" in c for c in commands)
    assert any("push" in c and "--yes" in c and "db" in c for c in commands)
    assert any("config" in c for c in commands) is (not migrations_only)
