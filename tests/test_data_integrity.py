"""Integrity tests for the parsed 197-question NRW Sachkundenachweis catalog and 7 pictures."""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUESTIONS_JSON = ROOT / "data" / "questions.json"
IMAGES_DIR = ROOT / "static" / "images"
PICTURE_IDS = {6, 16, 26, 46, 56, 65, 75}


def _load_questions() -> list[dict]:
    return json.loads(QUESTIONS_JSON.read_text(encoding="utf-8"))


def test_exact_197_unique_questions():
    questions = _load_questions()
    assert len(questions) == 197
    ids = [q["id"] for q in questions]
    assert ids == list(range(1, 198))


def test_20_categories_expected_counts():
    questions = _load_questions()
    counts = Counter(q["category_num"] for q in questions)
    assert set(counts.keys()) == set(range(1, 21))
    assert counts[1] == 7
    for cnum in range(2, 21):
        assert counts[cnum] == 10, f"Category {cnum} expected 10 questions, got {counts[cnum]}"


def test_options_and_correct_answers_valid():
    questions = _load_questions()
    for q in questions:
        qid = q["id"]
        assert q["question_text"].strip()
        expected_opts = ["A", "B"] if qid == 118 else ["A", "B", "C", "D"]
        assert sorted(q["options"].keys()) == expected_opts
        for opt_text in q["options"].values():
            assert opt_text.strip()
        assert len(q["correct_answers"]) >= 1
        assert set(q["correct_answers"]).issubset(q["options"].keys())
        # German translation completeness
        assert q.get("question_text_de", "").strip(), f"Missing German prompt for Q{qid}"
        assert sorted(q.get("options_de", {}).keys()) == expected_opts
        for opt_de in q["options_de"].values():
            assert opt_de.strip()


def test_known_edge_cases_from_pdfs():
    by_id = {q["id"]: q for q in _load_questions()}
    assert by_id[1]["correct_answers"] == ["A", "B", "C", "D"]
    assert by_id[6]["correct_answers"] == ["C"]
    assert by_id[6]["question_text_de"] == "Welchen Ausdruck zeigt dieser Hund?"
    assert by_id[6]["options_de"]["C"] == "Der Hund droht sicher."
    # Q85 had typo "A, B. C" in the answer sheet PDF
    assert by_id[85]["correct_answers"] == ["A", "B", "C"]
    # Q114 missed period after "B" in the questions PDF
    assert by_id[114]["options"]["B"].startswith("A dog only defends")
    assert by_id[114]["correct_answers"] == ["A", "D"]
    # Q118 is a Yes/No 2-option question
    assert list(by_id[118]["options"].keys()) == ["A", "B"]
    assert by_id[118]["options_de"] == {"A": "Ja.", "B": "Nein."}
    assert by_id[118]["correct_answers"] == ["A"]
    # Q32 soft hyphen normalized cleanly
    assert "species-appropriate" in by_id[32]["question_text"]
    assert by_id[197]["correct_answers"] == ["B", "C"]


def test_seven_cropped_pictures_exist_and_are_valid_pngs():
    questions = _load_questions()
    flagged = {q["id"] for q in questions if q["image_filename"] is not None}
    assert flagged == PICTURE_IDS

    for qid in PICTURE_IDS:
        img_path = IMAGES_DIR / f"q{qid}.png"
        assert img_path.is_file(), f"Missing cropped illustration {img_path}"
        raw = img_path.read_bytes()
        assert raw[:8] == b"\x89PNG\r\n\x1a\n", f"{img_path} is not a valid PNG"
        assert len(raw) > 2000
