"""Smoke-test the generated documentation at its actual GitHub Pages prefix."""

import functools
import http.server
import os
import shutil
import subprocess
import tempfile
import threading
import tomllib
from pathlib import Path
from urllib.parse import urlparse


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    config = tomllib.loads((root / "zensical.toml").read_text())
    prefix = urlparse(config["project"]["site_url"]).path
    relative = Path(prefix.lstrip("/"))
    if ".." in relative.parts:
        raise ValueError("Documentation prefix must not traverse directories")
    npm = shutil.which("npm")
    if not npm:
        raise SystemExit("Node/npm is required for documentation smoke tests")
    parent = root / ".build"
    parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="docs-host-", dir=parent) as temporary:
        directory = Path(temporary)
        shutil.copytree(root / "site/docs", directory / relative)
        handler = functools.partial(QuietHandler, directory=str(directory))
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        env = os.environ.copy()
        env["E2E_DOCS_URL"] = f"http://127.0.0.1:{server.server_port}{prefix}"
        try:
            subprocess.run(
                [npm, "run", "test:docs"], cwd=root / "apps/web", env=env, check=True
            )
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


if __name__ == "__main__":
    main()
