"""CLI utility to crop the 7 dog-expression pictures from the NRW Questions PDF."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sachkunde.pdf_extractor import extract_question_images


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Crop the 7 dog-expression illustrations from the NRW Questions PDF."
    )
    parser.add_argument(
        "pdf_path",
        nargs="?",
        default=str(ROOT / "pdfs" / "Sachkundefragen-ab-2025-english.pdf"),
        help="Path to the NRW Sachkundenachweis Questions PDF",
    )
    parser.add_argument(
        "--out",
        default=str(ROOT / "static" / "images"),
        help="Output directory for cropped PNG images",
    )
    args = parser.parse_args()

    results = extract_question_images(args.pdf_path, args.out)
    print(f"Extracted {len(results)} illustrations into {args.out}:")
    for item in results:
        print(
            f"  Q{item['question_id']:>2} -> {item['filename']} "
            f"({item['width']}x{item['height']} px)"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
