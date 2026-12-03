"""Build only whitelisted project documentation, never credentials/local state."""

import argparse
import shutil
import subprocess
import tempfile
import tomllib
from pathlib import Path


def stage_docs(root: Path, destination: Path) -> None:
    def copy_public_file(source: Path) -> None:
        relative = source.relative_to(root)
        if any(part.startswith(".") for part in relative.parts):
            return
        if source.is_symlink() or any(
            (root / Path(*relative.parts[:index])).is_symlink()
            for index in range(1, len(relative.parts))
        ):
            raise ValueError(f"Documentation symlink is not allowed: {source}")
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)

    destination.mkdir(parents=True, exist_ok=True)
    if (root / "README.md").is_symlink():
        raise ValueError("Documentation symlink is not allowed: README.md")
    shutil.copyfile(root / "README.md", destination / "index.md")
    for directory in ("docs", "plans"):
        if (root / directory).is_symlink():
            raise ValueError(f"Documentation symlink is not allowed: {directory}")
        for source in (root / directory).rglob("*.md"):
            copy_public_file(source)
    copy_public_file(root / "supabase/README.md")
    allowed_assets = {
        ".css",
        ".svg",
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".woff2",
        ".txt",
    }
    for directory in (root / "docs/assets", root / "docs/stylesheets"):
        if directory.is_symlink():
            raise ValueError(f"Documentation symlink is not allowed: {directory}")
        if directory.exists():
            for source in directory.rglob("*"):
                if source.is_file() and source.suffix.lower() in allowed_assets:
                    copy_public_file(source)


def prepare_build_config(
    root: Path, config_dir: Path, content: Path, output: Path, site_url: str
) -> dict:
    config_dir = config_dir.resolve()
    content = content.resolve()
    output = output.resolve()
    if not content.is_relative_to(config_dir) or not output.is_relative_to(config_dir):
        raise ValueError("Zensical build paths must stay within the isolated project")
    if content == config_dir or output.is_relative_to(content):
        raise ValueError("Zensical requires separate content and output directories")
    config = tomllib.loads((root / "zensical.toml").read_text(encoding="utf-8"))
    project = config["project"]
    project["docs_dir"] = content.relative_to(config_dir).as_posix()
    project["site_dir"] = output.relative_to(config_dir).as_posix()
    project["site_url"] = site_url
    return config


def main() -> None:
    import tomli_w

    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=str(root / "site"))
    parser.add_argument(
        "--site-url", default="https://danthp1.github.io/MeshNetwork/docs/"
    )
    args = parser.parse_args()
    staging_parent = root / ".build"
    staging_parent.mkdir(exist_ok=True)
    executable = shutil.which("zensical")
    if not executable:
        raise SystemExit("Zensical fehlt. Mit uv run --group docs ausführen.")
    with tempfile.TemporaryDirectory(prefix="docs-", dir=staging_parent) as staging:
        config_dir = Path(staging)
        content = config_dir / "content"
        stage_docs(root, content)
        generated_site = config_dir / "site"
        config = prepare_build_config(
            root, config_dir, content, generated_site, args.site_url
        )
        config_file = config_dir / "zensical.toml"
        config_file.write_text(tomli_w.dumps(config), encoding="utf-8")
        subprocess.run(
            [executable, "build", "--config-file", str(config_file), "--strict"],
            cwd=config_dir,
            check=True,
        )
        shutil.copytree(generated_site, Path(args.output).resolve(), dirs_exist_ok=True)


if __name__ == "__main__":
    main()
