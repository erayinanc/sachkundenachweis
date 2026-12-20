"""Unit tests for multi-select grading, 2x mastery streak, remediation, and smart selection."""

from __future__ import annotations

import random
import sqlite3
from pathlib import Path

import pytest

from sachkunde.db import get_connection, init_db, reset_progress, seed_questions
from sachkunde.engine import (
    evaluate_answer,
    get_bookmarked_questions,
    get_dashboard_stats,
    get_failed_questions,
    select_next_question,
    toggle_bookmark,
)


@pytest.fixture
def sample_conn(tmp_path: Path):
    db_file = tmp_path / "test.db"
    init_db(db_file, questions_path=tmp_path / "none.json")
    conn = get_connection(db_file)
    seed_questions(
        conn,
        [
            {
                "id": 1,
                "category_num": 1,
                "category_name": "Cat One",
                "question_text": "All four correct?",
                "options": {"A": "a", "B": "b", "C": "c", "D": "d"},
                "correct_answers": ["A", "B", "C", "D"],
                "image_filename": None,
            },
            {
                "id": 2,
                "category_num": 1,
                "category_name": "Cat One",
                "question_text": "Two correct?",
                "options": {"A": "a", "B": "b", "C": "c", "D": "d"},
                "correct_answers": ["A", "C"],
                "image_filename": None,
            },
            {
                "id": 3,
                "category_num": 2,
                "category_name": "Cat Two",
                "question_text": "Yes or No?",
                "options": {"A": "Yes.", "B": "No."},
                "correct_answers": ["A"],
                "image_filename": None,
            },
            {
                "id": 4,
                "category_num": 2,
                "category_name": "Cat Two",
                "question_text": "Single answer?",
                "options": {"A": "a", "B": "b", "C": "c", "D": "d"},
                "correct_answers": ["D"],
                "image_filename": None,
            },
        ],
    )
    yield conn
    conn.close()


def test_multiselect_exact_grading(sample_conn):
    # Partial selection on all-4 question fails
    res = evaluate_answer(sample_conn, 1, ["A", "B", "C"])
    assert res["is_correct"] is False
    assert res["correct_answers"] == ["A", "B", "C", "D"]

    # Exact all-4 selection passes
    res = evaluate_answer(sample_conn, 1, ["d", "a", "C", "b"])
    assert res["is_correct"] is True

    # Extra wrong option on 2-answer question fails
    res = evaluate_answer(sample_conn, 2, ["A", "B", "C"])
    assert res["is_correct"] is False

    # Empty or invalid options raise ValueError
    with pytest.raises(ValueError):
        evaluate_answer(sample_conn, 2, [])
    with pytest.raises(ValueError):
        evaluate_answer(sample_conn, 3, ["C"])  # Only A and B exist
    with pytest.raises(LookupError):
        evaluate_answer(sample_conn, 999, ["A"])


def test_two_consecutive_mastery_and_reset_on_fail(sample_conn, tmp_path):
    # 1st right -> 1/2 in progress
    r1 = evaluate_answer(sample_conn, 2, ["A", "C"])
    assert r1["is_correct"] is True
    assert r1["progress"]["consecutive_correct"] == 1
    assert r1["newly_mastered"] is False

    stats = get_dashboard_stats(sample_conn, tmp_path)["overall"]
    assert stats["in_progress_count"] == 1
    assert stats["mastered_count"] == 0

    # Wrong resets streak from 1 -> 0, increments total_wrong, flags remediation
    r2 = evaluate_answer(sample_conn, 2, ["A"])
    assert r2["is_correct"] is False
    assert r2["progress"]["consecutive_correct"] == 0
    assert r2["progress"]["total_wrong"] == 1
    assert r2["progress"]["needs_remediation"] is True

    # Miss a second time -> total_wrong == 2
    r3 = evaluate_answer(sample_conn, 2, ["B"])
    assert r3["progress"]["total_wrong"] == 2
    assert r3["progress"]["consecutive_correct"] == 0

    # Right once -> streak 1/2, STILL needs remediation
    r4 = evaluate_answer(sample_conn, 2, ["A", "C"])
    assert r4["is_correct"] is True
    assert r4["progress"]["consecutive_correct"] == 1
    assert r4["progress"]["needs_remediation"] is True
    assert r4["cleared_from_failed"] is False
    assert len(get_failed_questions(sample_conn, tmp_path, scope="active")["items"]) == 1

    # Right second consecutive time -> mastered & cleared from active failed, total_wrong preserved!
    r5 = evaluate_answer(sample_conn, 2, ["A", "C"])
    assert r5["is_correct"] is True
    assert r5["progress"]["consecutive_correct"] == 2
    assert r5["progress"]["is_mastered"] is True
    assert r5["progress"]["needs_remediation"] is False
    assert r5["progress"]["total_wrong"] == 2
    assert r5["newly_mastered"] is True
    assert r5["cleared_from_failed"] is True

    active_failed = get_failed_questions(sample_conn, tmp_path, scope="active")
    all_failed = get_failed_questions(sample_conn, tmp_path, scope="all")
    assert active_failed["active_count"] == 0
    assert active_failed["items"] == []
    assert all_failed["all_count"] == 1
    assert all_failed["items"][0]["question"]["id"] == 2
    assert all_failed["items"][0]["progress"]["total_wrong"] == 2


def test_smart_selection_excludes_mastered_and_respects_cooldown(sample_conn, tmp_path):
    # Master Q1 and Q2
    for qid, ans in [(1, ["A", "B", "C", "D"]), (2, ["A", "C"])]:
        evaluate_answer(sample_conn, qid, ans)
        evaluate_answer(sample_conn, qid, ans)

    rng = random.Random(42)
    # Only Q3 and Q4 remain unmastered; excluding Q3 must pick Q4
    picked = select_next_question(sample_conn, tmp_path, mode="smart", exclude_ids=[3], rng=rng)
    assert picked["question"]["id"] == 4
    assert picked["pool_remaining"] == 2
    assert "correct_answers" not in picked["question"]

    # Master Q3 and Q4 -> all_mastered bonus review mode
    for qid, ans in [(3, ["A"]), (4, ["D"])]:
        evaluate_answer(sample_conn, qid, ans)
        evaluate_answer(sample_conn, qid, ans)

    bonus = select_next_question(sample_conn, tmp_path, mode="smart", rng=rng)
    assert bonus["all_mastered"] is True
    assert bonus["pool_remaining"] == 0
    assert bonus["question"] is not None


def test_failed_mode_and_priority_weighting(sample_conn, tmp_path):
    # Initially failed mode is empty
    empty = select_next_question(sample_conn, tmp_path, mode="failed")
    assert empty["question"] is None
    assert empty["all_cleared"] is True

    # Fail Q4 -> failed mode returns only Q4
    evaluate_answer(sample_conn, 4, ["A"])
    only_failed = select_next_question(sample_conn, tmp_path, mode="failed")
    assert only_failed["question"]["id"] == 4
    assert only_failed["failed_remaining"] == 1

    # In smart mode, Q4 (weight 4) should be picked noticeably more often than Q1/Q2/Q3 (weight 2 each)
    rng = random.Random(123)
    picks = [
        select_next_question(sample_conn, tmp_path, mode="smart", rng=rng)["question"]["id"]
        for _ in range(400)
    ]
    assert picks.count(4) > picks.count(1)
    assert picks.count(4) > picks.count(2)


def test_bookmark_toggle_list_drill_and_reset_preservation(sample_conn, tmp_path):
    # Initially no bookmarks
    assert get_bookmarked_questions(sample_conn, tmp_path)["count"] == 0
    empty_drill = select_next_question(sample_conn, tmp_path, mode="bookmarked")
    assert empty_drill["question"] is None
    assert empty_drill["bookmarked_remaining"] == 0

    # Toggle bookmark on Q2
    b1 = toggle_bookmark(sample_conn, 2)
    assert b1["is_bookmarked"] is True
    assert b1["bookmarked_count"] == 1

    # Submitting an answer preserves bookmark flag
    ans_res = evaluate_answer(sample_conn, 2, ["A", "C"])
    assert ans_res["progress"]["is_bookmarked"] is True

    # Dashboard & list & bookmarked drill reflect Q2
    assert get_dashboard_stats(sample_conn, tmp_path)["overall"]["bookmarked_count"] == 1
    saved = get_bookmarked_questions(sample_conn, tmp_path)
    assert saved["count"] == 1
    assert saved["items"][0]["question"]["id"] == 2

    drill = select_next_question(sample_conn, tmp_path, mode="bookmarked")
    assert drill["question"]["id"] == 2
    assert drill["bookmarked_remaining"] == 1

    # Default reset preserves bookmarks while clearing streaks
    reset_progress(sample_conn, clear_bookmarks=False)
    assert get_dashboard_stats(sample_conn, tmp_path)["overall"]["bookmarked_count"] == 1
    assert get_dashboard_stats(sample_conn, tmp_path)["overall"]["total_attempts"] == 0

    # Reset with clear_bookmarks=True clears them
    reset_progress(sample_conn, clear_bookmarks=True)
    assert get_dashboard_stats(sample_conn, tmp_path)["overall"]["bookmarked_count"] == 0


def test_non_destructive_schema_migration_preserves_progress(tmp_path):
    """Simulate an existing pre-upgrade SQLite DB and verify migration keeps user progress."""
    db_file = tmp_path / "legacy.db"
    conn = sqlite3.connect(str(db_file))
    conn.executescript(
        """
        CREATE TABLE questions (
            id INTEGER PRIMARY KEY,
            category_num INTEGER NOT NULL,
            category_name TEXT NOT NULL,
            question_text TEXT NOT NULL,
            options_json TEXT NOT NULL,
            correct_answers_json TEXT NOT NULL,
            image_filename TEXT
        );
        CREATE TABLE question_progress (
            question_id INTEGER PRIMARY KEY REFERENCES questions(id),
            consecutive_correct INTEGER NOT NULL DEFAULT 0,
            total_attempts INTEGER NOT NULL DEFAULT 0,
            total_correct INTEGER NOT NULL DEFAULT 0,
            total_wrong INTEGER NOT NULL DEFAULT 0,
            needs_remediation INTEGER NOT NULL DEFAULT 0,
            last_result TEXT,
            last_answered_at TEXT,
            mastered_at TEXT
        );
        CREATE TABLE attempt_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            question_id INTEGER NOT NULL,
            selected_answers_json TEXT NOT NULL,
            is_correct INTEGER NOT NULL,
            answered_at TEXT NOT NULL
        );
        INSERT INTO questions VALUES (6, 1, 'Pictures', 'Old EN', '{"A":"a","C":"c"}', '["C"]', 'q6.png');
        INSERT INTO question_progress VALUES (6, 1, 3, 1, 2, 1, 'correct', '2026-01-01T00:00:00+00:00', NULL);
        """
    )
    conn.commit()
    conn.close()

    # Run init_db with full bilingual catalog
    init_db(db_file)
    migrated = get_connection(db_file)
    try:
        q6 = migrated.execute("SELECT * FROM questions WHERE id = 6").fetchone()
        p6 = migrated.execute("SELECT * FROM question_progress WHERE question_id = 6").fetchone()
        assert q6["question_text_de"] == "Welchen Ausdruck zeigt dieser Hund?"
        assert p6["consecutive_correct"] == 1
        assert p6["total_wrong"] == 2
        assert p6["needs_remediation"] == 1
        assert p6["is_bookmarked"] == 0
    finally:
        migrated.close()
