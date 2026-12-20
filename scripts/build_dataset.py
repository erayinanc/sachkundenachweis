"""Parse English + German NRW Sachkundenachweis PDFs into data/questions.json and crop illustrations."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sachkunde.pdf_extractor import (
    extract_question_images,
    parse_answer_sheet_pdf,
    parse_questions_pdf,
)


def main() -> int:
    q_pdf = ROOT / "pdfs" / "Sachkundefragen-ab-2025-english.pdf"
    q_de_pdf = ROOT / "pdfs" / "Sachkundefragen_sortiert_22-1-25_ueberarbeitet_KO.pdf"
    a_pdf = ROOT / "pdfs" / "Sachkundefragen-ab-2025-Loesungen-english.pdf"
    out_json = ROOT / "data" / "questions.json"
    out_imgs = ROOT / "static" / "images"

    answers = parse_answer_sheet_pdf(a_pdf)
    print(f"Parsed {len(answers)} answer keys from {a_pdf.name}")

    questions = parse_questions_pdf(q_pdf, answers)
    print(f"Parsed {len(questions)} English questions from {q_pdf.name}")

    de_by_id: dict[int, dict] = {}
    if q_de_pdf.is_file():
        de_questions = parse_questions_pdf(q_de_pdf, answers)
        print(f"Parsed {len(de_questions)} German questions from {q_de_pdf.name}")
        de_by_id = {q["id"]: q for q in de_questions}
    else:
        print(f"Warning: German PDF not found at {q_de_pdf}; skipping German translations.")

    # Merge German variants and validate everything
    ids = [q["id"] for q in questions]
    assert len(questions) == 197, f"Expected 197 questions, got {len(questions)}"
    assert ids == list(range(1, 198)), "Missing/extra question IDs!"

    for q in questions:
        qid = q["id"]
        assert q["question_text"], f"Empty question_text for Q{qid}"
        expected_keys = ["A", "B"] if qid == 118 else ["A", "B", "C", "D"]
        assert sorted(q["options"].keys()) == expected_keys, (
            f"Q{qid} options mismatch: {list(q['options'].keys())}"
        )
        for k, v in q["options"].items():
            assert v.strip(), f"Empty option {k} for Q{qid}"
        assert q["correct_answers"], f"No correct answers for Q{qid}"
        assert set(q["correct_answers"]).issubset(q["options"].keys()), (
            f"Q{qid} correct answers {q['correct_answers']} not in {list(q['options'].keys())}"
        )

        if de_by_id:
            assert qid in de_by_id, f"Missing German question Q{qid}"
            dq = de_by_id[qid]
            assert dq["question_text"].strip(), f"Empty German question_text for Q{qid}"
            assert sorted(dq["options"].keys()) == expected_keys, (
                f"German Q{qid} options mismatch: {list(dq['options'].keys())}"
            )
            for k, v in dq["options"].items():
                assert v.strip(), f"Empty German option {k} for Q{qid}"
            q["question_text_de"] = dq["question_text"]
            q["options_de"] = dq["options"]

    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(
        json.dumps(questions, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote verified bilingual catalog to {out_json}")

    imgs = extract_question_images(q_pdf, out_imgs)
    print(f"Cropped {len(imgs)} dog-expression illustrations to {out_imgs}:")
    for item in imgs:
        print(f"  Q{item['question_id']:>2}: {item['filename']} ({item['width']}x{item['height']})")

    if (ROOT / "android").is_dir():
        from scripts.sync_android_assets import sync_assets

        sync_assets(check_only=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
