"""Minimal CLI demonstrating an internal workspace dependency."""

import argparse
from collections.abc import Sequence

from meshnetwork_core import __version__


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="meshnetwork",
        description="MeshNetwork command-line application.",
    )
    parser.add_argument("--version", action="version", version=__version__)
    parser.parse_args(argv)
    print(f"MeshNetwork {__version__}")
    return 0
