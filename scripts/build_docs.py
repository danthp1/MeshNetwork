"""Build only whitelisted project documentation, never credentials/local state."""

import shutil
import tempfile
from pathlib import Path


def stage_docs(root: Path, destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(root / "README.md", destination / "index.md")
    for directory in ("docs", "plans"):
        for source in (root / directory).rglob("*.md"):
            if source.is_symlink():
                raise ValueError(f"Documentation symlink is not allowed: {source}")
            target = destination / source.relative_to(root)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
    (destination / "supabase").mkdir()
    shutil.copyfile(root / "supabase" / "README.md", destination / "supabase/README.md")


def main() -> None:
    from mkdocs.commands.build import build
    from mkdocs.config import load_config

    root = Path(__file__).resolve().parent.parent
    staging_parent = root / ".build"
    staging_parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="docs-", dir=staging_parent) as staging:
        stage_docs(root, Path(staging))
        config = load_config(
            config_file=str(root / "mkdocs.yml"),
            docs_dir=staging,
            strict=True,
        )
        build(config)


if __name__ == "__main__":
    main()
