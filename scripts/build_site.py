"""Combine the tested Vite application and project documentation for Pages."""

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    parent = root / ".build"
    parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="pages-", dir=parent) as temporary:
        staging = Path(temporary)
        shutil.copytree(root / "apps/web/dist", staging, dirs_exist_ok=True)
        subprocess.run(
            [
                sys.executable,
                str(root / "scripts/build_docs.py"),
                "--output",
                str(staging / "docs"),
            ],
            check=True,
        )
        shutil.copytree(staging, root / "site", dirs_exist_ok=True)


if __name__ == "__main__":
    main()
