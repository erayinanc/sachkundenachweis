"""Sync verified bilingual catalog, 7 dog illustrations, and CSS into the Android assets bundle."""

from __future__ import annotations

import argparse
import hashlib
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANDROID_WWW = ROOT / "android" / "app" / "src" / "main" / "assets" / "www"

PICTURE_IDS = (6, 16, 26, 46, 56, 65, 75)


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _asset_pairs() -> list[tuple[Path, Path]]:
    pairs: list[tuple[Path, Path]] = [
        (ROOT / "data" / "questions.json", ANDROID_WWW / "data" / "questions.json"),
        (ROOT / "static" / "css" / "styles.css", ANDROID_WWW / "css" / "styles.css"),
        (ROOT / "static" / "js" / "i18n.js", ANDROID_WWW / "js" / "i18n.js"),
    ]
    for qid in PICTURE_IDS:
        pairs.append(
            (
                ROOT / "static" / "images" / f"q{qid}.png",
                ANDROID_WWW / "images" / f"q{qid}.png",
            )
        )
    return pairs


def sync_assets(check_only: bool = False) -> int:
    pairs = _asset_pairs()
    mismatches: list[str] = []

    for src, dst in pairs:
        if not src.is_file():
            print(f"[Error] Missing source asset: {src}", file=sys.stderr)
            return 1

        if check_only:
            if not dst.is_file() or _sha256(src) != _sha256(dst):
                mismatches.append(f"{dst.relative_to(ROOT)} out of sync with {src.relative_to(ROOT)}")
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)

    if check_only:
        if mismatches:
            print("Android assets are out of sync:", file=sys.stderr)
            for m in mismatches:
                print(f"  - {m}", file=sys.stderr)
            print("Run: python scripts/sync_android_assets.py", file=sys.stderr)
            return 1
        print(f"OK: All {len(pairs)} Android assets are in sync.")
        return 0

    print(f"Synced {len(pairs)} assets into {ANDROID_WWW}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync shared assets into the Android app bundle.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify Android assets match source files without modifying anything",
    )
    args = parser.parse_args()
    return sync_assets(check_only=args.check)


if __name__ == "__main__":
    raise SystemExit(main())
