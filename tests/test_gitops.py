import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def load_script(name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_existing_migrations_cannot_be_edited() -> None:
    checker = load_script("check_gitops")
    with pytest.raises(ValueError, match="immutable"):
        checker.validate_migration_changes(
            "M\tsupabase/migrations/20261202140738_test.sql"
        )
    checker.validate_migration_changes("A\tsupabase/migrations/20261203120000_next.sql")


def test_existing_migrations_cannot_be_deleted_or_renamed() -> None:
    checker = load_script("check_gitops")
    for status in ("D", "R100"):
        with pytest.raises(ValueError, match="immutable"):
            checker.validate_migration_changes(f"{status}\tsupabase/migrations/old.sql")


def test_sparse_config_checks_only_managed_fields() -> None:
    checker = load_script("check_gitops")
    checker.validate_managed_diff(
        {"changes": [{"declared": False, "class": "remote_only"}], "unmanaged": []}
    )
    with pytest.raises(ValueError, match="converged"):
        checker.validate_managed_diff({"changes": [{"declared": True}]})


def test_docs_build_does_not_copy_secrets(tmp_path: Path) -> None:
    source = tmp_path / "source"
    for directory in ("docs", "plans", "supabase"):
        (source / directory).mkdir(parents=True)
    (source / "README.md").write_text("# Project")
    (source / "docs/PROJECT.md").write_text("# Purpose")
    (source / "plans/ROADMAP.md").write_text("# Plan")
    (source / "supabase/README.md").write_text("# Supabase")
    (source / "supabase/.env").write_text("SECRET=do-not-copy")
    (source / "docs/.env").write_text("SECRET=do-not-copy")
    destination = tmp_path / "staged"
    load_script("build_docs").stage_docs(source, destination)
    assert (destination / "index.md").exists()
    assert not list(destination.rglob(".env"))
    assert len(list(destination.rglob("*.md"))) == 4


def test_docs_symlinks_are_rejected(tmp_path: Path) -> None:
    source = tmp_path / "source"
    (source / "docs").mkdir(parents=True)
    (source / "README.md").write_text("# Project")
    secret = tmp_path / "secret"
    secret.write_text("private")
    (source / "docs/leak.md").symlink_to(secret)
    with pytest.raises(ValueError, match="symlink"):
        load_script("build_docs").stage_docs(source, tmp_path / "staged")
