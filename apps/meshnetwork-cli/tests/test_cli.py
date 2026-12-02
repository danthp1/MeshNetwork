import pytest

from meshnetwork_cli.main import main
from meshnetwork_core import __version__


def test_main(capsys: pytest.CaptureFixture[str]) -> None:
    assert main([]) == 0
    assert capsys.readouterr().out == f"MeshNetwork {__version__}\n"


def test_version(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        main(["--version"])
    assert exc.value.code == 0
    assert capsys.readouterr().out.strip() == __version__


def test_help(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc:
        main(["--help"])
    assert exc.value.code == 0
    assert "--version" in capsys.readouterr().out


def test_unknown_argument() -> None:
    with pytest.raises(SystemExit) as exc:
        main(["--unknown"])
    assert exc.value.code == 2
