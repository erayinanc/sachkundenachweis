"""Build a single-file portable Windows executable (Sachkundenachweis-Ueben.exe) via PyInstaller."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    sep = ";" if os.name == "nt" else ":"
    icon_path = ROOT / "store-assets" / "icon.ico"

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--name",
        "Sachkundenachweis-Ueben",
        "--add-data",
        f"{ROOT / 'templates'}{sep}templates",
        "--add-data",
        f"{ROOT / 'static'}{sep}static",
        "--add-data",
        f"{ROOT / 'data' / 'questions.json'}{sep}data",
        "--exclude-module",
        "fitz",
        "--exclude-module",
        "pymupdf",
        "--exclude-module",
        "pytest",
    ]
    if icon_path.is_file():
        cmd.extend(["--icon", str(icon_path)])

    cmd.append(str(ROOT / "app.py"))

    print("Running:", " ".join(cmd))
    res = subprocess.run(cmd, cwd=str(ROOT))
    return res.returncode


if __name__ == "__main__":
    raise SystemExit(main())
