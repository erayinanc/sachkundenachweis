"""Core study engine: multi-select grading, 2x mastery streak, bookmarks, and smart selection."""

from __future__ import annotations

import json
import random
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Sequence

from .db import get_settings

MASTERY_STREAK_TARGET = 2
PICTURE_QUESTION_IDS: tuple[int, ...] = (6, 16, 26, 46, 56, 65, 75)

MOCK_EXAM_QUESTION_COUNT = 30
MOCK_EXAM_DURATION_SECONDS = 20 * 60  # 20 minutes

WEIGHT_FAILED = 4
WEIGHT_IN_PROGRESS = 2
WEIGHT_UNSEEN = 2
DEFAULT_COOLDOWN = 3


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def get_images_status(images_dir: Path) -> dict[str, Any]:
    """Check which of the 7 cropped dog-expression pictures are present on disk."""
    missing: list[int] = []
    for qid in PICTURE_QUESTION_IDS:
        img_path = images_dir / f"q{qid}.png"
        if not img_path.is_file() or img_path.stat().st_size == 0:
            missing.append(qid)
    expected = len(PICTURE_QUESTION_IDS)
    available = expected - len(missing)
    return {
        "expected": expected,
        "available": available,
        "missing_ids": missing,
        "all_present": len(missing) == 0,
    }


def _row_to_question_dict(
    row: sqlite3.Row,
    images_dir: Path,
    include_answers: bool = False,
) -> dict[str, Any]:
    options = json.loads(row["options_json"])
    options_de_raw = row["options_de_json"]
    options_de = json.loads(options_de_raw) if options_de_raw else {}
    image_filename = row["image_filename"]
    image_url = f"/images/{image_filename}" if image_filename else None
    image_available = bool(
        image_filename
        and (images_dir / image_filename).is_file()
        and (images_dir / image_filename).stat().st_size > 0
    )
    payload: dict[str, Any] = {
        "id": row["id"],
        "category_num": row["category_num"],
        "category_name": row["category_name"],
        "question_text": row["question_text"],
        "question_text_de": row["question_text_de"],
        "options": options,
        "options_de": options_de,
        "image_filename": image_filename,
        "image_url": image_url,
        "image_available": image_available,
    }
    if include_answers:
        payload["correct_answers"] = json.loads(row["correct_answers_json"])
    return payload


def _row_to_progress_dict(
    row: sqlite3.Row,
    mastery_target: int = MASTERY_STREAK_TARGET,
) -> dict[str, Any]:
    consecutive = int(row["consecutive_correct"])
    return {
        "consecutive_correct": consecutive,
        "mastery_target": mastery_target,
        "is_mastered": consecutive >= mastery_target,
        "total_attempts": int(row["total_attempts"]),
        "total_correct": int(row["total_correct"]),
        "total_wrong": int(row["total_wrong"]),
        "needs_remediation": bool(row["needs_remediation"]) and consecutive < mastery_target,
        "last_result": row["last_result"],
        "last_answered_at": row["last_answered_at"],
        "mastered_at": row["mastered_at"],
        "is_bookmarked": bool(row["is_bookmarked"]),
        "bookmarked_at": row["bookmarked_at"],
    }


def get_dashboard_stats(
    conn: sqlite3.Connection,
    images_dir: Path,
) -> dict[str, Any]:
    """Compute overall exam readiness, KPI totals, and 20-category breakdown."""
    settings = get_settings(conn)
    mastery_target = int(settings["mastery_target"])
    rows = conn.execute(
        """
        SELECT q.id, q.category_num, q.category_name,
               p.consecutive_correct, p.total_attempts, p.total_correct,
               p.total_wrong, p.needs_remediation, p.is_bookmarked
        FROM questions q
        JOIN question_progress p ON q.id = p.question_id
        ORDER BY q.category_num ASC, q.id ASC
        """
    ).fetchall()

    total_questions = len(rows)
    mastered_count = 0
    failed_active_count = 0
    in_progress_count = 0
    unseen_count = 0
    previously_missed_count = 0
    bookmarked_count = 0
    total_attempts = 0
    total_correct = 0
    total_wrong = 0

    cat_map: dict[int, dict[str, Any]] = {}

    for r in rows:
        cnum = int(r["category_num"])
        if cnum not in cat_map:
            cat_map[cnum] = {
                "category_num": cnum,
                "category_name": r["category_name"],
                "total": 0,
                "mastered": 0,
                "in_progress": 0,
                "failed_active": 0,
                "unseen": 0,
            }
        cat = cat_map[cnum]
        cat["total"] += 1

        streak = int(r["consecutive_correct"])
        needs_rem = bool(r["needs_remediation"])
        attempts = int(r["total_attempts"])
        correct = int(r["total_correct"])
        wrong = int(r["total_wrong"])

        total_attempts += attempts
        total_correct += correct
        total_wrong += wrong
        if wrong > 0:
            previously_missed_count += 1
        if bool(r["is_bookmarked"]):
            bookmarked_count += 1

        if streak >= mastery_target:
            mastered_count += 1
            cat["mastered"] += 1
        elif needs_rem:
            failed_active_count += 1
            cat["failed_active"] += 1
        elif streak > 0:
            in_progress_count += 1
            cat["in_progress"] += 1
        else:
            unseen_count += 1
            cat["unseen"] += 1

    readiness_pct = (
        round((mastered_count / total_questions) * 100, 1) if total_questions else 0.0
    )
    accuracy_pct = (
        round((total_correct / total_attempts) * 100, 1) if total_attempts else 0.0
    )

    categories: list[dict[str, Any]] = []
    for cnum in sorted(cat_map):
        cat = cat_map[cnum]
        cat["readiness_pct"] = (
            round((cat["mastered"] / cat["total"]) * 100, 1) if cat["total"] else 0.0
        )
        categories.append(cat)

    return {
        "overall": {
            "total_questions": total_questions,
            "mastery_target": mastery_target,
            "mastered_count": mastered_count,
            "in_progress_count": in_progress_count,
            "failed_active_count": failed_active_count,
            "unseen_count": unseen_count,
            "previously_missed_count": previously_missed_count,
            "bookmarked_count": bookmarked_count,
            "readiness_pct": readiness_pct,
            "total_attempts": total_attempts,
            "total_correct": total_correct,
            "total_wrong": total_wrong,
            "accuracy_pct": accuracy_pct,
            "is_exam_ready": total_questions > 0 and mastered_count == total_questions,
        },
        "categories": categories,
        "images_status": get_images_status(images_dir),
    }


def _apply_cooldown(
    rows: list[sqlite3.Row],
    exclude_ids: Sequence[int],
    max_cooldown: int = DEFAULT_COOLDOWN,
) -> list[sqlite3.Row]:
    """Filter out recently asked question IDs while always leaving >= 1 candidate."""
    if len(rows) <= 1 or not exclude_ids:
        return rows

    k = min(max_cooldown, len(rows) - 1)
    recent = set(exclude_ids[-k:])
    filtered = [r for r in rows if int(r["id"]) not in recent]
    if filtered:
        return filtered

    # Fallback: at least avoid repeating the immediately previous question.
    last_id = exclude_ids[-1]
    fallback = [r for r in rows if int(r["id"]) != last_id]
    return fallback if fallback else rows


def select_next_question(
    conn: sqlite3.Connection,
    images_dir: Path,
    mode: str = "smart",
    exclude_ids: Sequence[int] = (),
    rng: random.Random | None = None,
    category_num: int | None = None,
) -> dict[str, Any]:
    """Pick the next question using smart, failed, bookmarked, or category drill."""
    if mode not in ("smart", "failed", "bookmarked", "category"):
        raise ValueError(f"Unsupported study mode: {mode!r}")

    chooser = rng if rng is not None else random.Random()
    mastery_target = int(get_settings(conn)["mastery_target"])

    all_rows = conn.execute(
        """
        SELECT q.id, q.category_num, q.category_name, q.question_text, q.question_text_de,
               q.options_json, q.options_de_json, q.correct_answers_json, q.image_filename,
               p.consecutive_correct, p.total_attempts, p.total_correct,
               p.total_wrong, p.needs_remediation, p.last_result,
               p.last_answered_at, p.mastered_at, p.is_bookmarked, p.bookmarked_at
        FROM questions q
        JOIN question_progress p ON q.id = p.question_id
        ORDER BY q.id ASC
        """
    ).fetchall()

    unmastered = [
        r for r in all_rows if int(r["consecutive_correct"]) < mastery_target
    ]
    active_failed = [r for r in unmastered if bool(r["needs_remediation"])]
    bookmarked = [r for r in all_rows if bool(r["is_bookmarked"])]

    if mode == "category":
        if category_num is None:
            raise ValueError("category parameter is required for category study mode.")
        cat_rows = [r for r in all_rows if int(r["category_num"]) == int(category_num)]
        if not cat_rows:
            raise ValueError(f"Unknown category: {category_num}")
        cat_name = str(cat_rows[0]["category_name"])
        cat_unmastered = [
            r for r in cat_rows if int(r["consecutive_correct"]) < mastery_target
        ]
        pool = cat_unmastered if cat_unmastered else cat_rows
        candidates = _apply_cooldown(pool, exclude_ids)
        if cat_unmastered:
            weights = [
                WEIGHT_FAILED
                if bool(r["needs_remediation"])
                else (WEIGHT_IN_PROGRESS if int(r["consecutive_correct"]) > 0 else WEIGHT_UNSEEN)
                for r in candidates
            ]
        else:
            weights = [3 if int(r["total_wrong"]) > 0 else 1 for r in candidates]
        chosen = chooser.choices(candidates, weights=weights, k=1)[0]
        return {
            "mode": "category",
            "category_num": int(category_num),
            "category_name": cat_name,
            "question": _row_to_question_dict(chosen, images_dir, include_answers=False),
            "progress": _row_to_progress_dict(chosen, mastery_target),
            "pool_remaining": len(cat_unmastered),
            "failed_remaining": len(active_failed),
            "bookmarked_remaining": len(bookmarked),
            "all_mastered": len(cat_unmastered) == 0,
            "all_cleared": len(active_failed) == 0,
        }

    if mode == "bookmarked":
        if not bookmarked:
            return {
                "mode": "bookmarked",
                "question": None,
                "progress": None,
                "pool_remaining": 0,
                "failed_remaining": len(active_failed),
                "bookmarked_remaining": 0,
                "all_mastered": len(unmastered) == 0 and len(all_rows) > 0,
                "all_cleared": True,
            }
        candidates = _apply_cooldown(bookmarked, exclude_ids)
        weights = [
            2 if int(r["consecutive_correct"]) < mastery_target else 1
            for r in candidates
        ]
        chosen = chooser.choices(candidates, weights=weights, k=1)[0]
        return {
            "mode": "bookmarked",
            "question": _row_to_question_dict(chosen, images_dir, include_answers=False),
            "progress": _row_to_progress_dict(chosen, mastery_target),
            "pool_remaining": len(bookmarked),
            "failed_remaining": len(active_failed),
            "bookmarked_remaining": len(bookmarked),
            "all_mastered": len(unmastered) == 0 and len(all_rows) > 0,
            "all_cleared": False,
        }

    if mode == "failed":
        if not active_failed:
            return {
                "mode": "failed",
                "question": None,
                "progress": None,
                "pool_remaining": 0,
                "failed_remaining": 0,
                "bookmarked_remaining": len(bookmarked),
                "all_mastered": len(unmastered) == 0 and len(all_rows) > 0,
                "all_cleared": True,
            }
        candidates = _apply_cooldown(active_failed, exclude_ids)
        weights = [1 + min(int(r["total_wrong"]), 5) for r in candidates]
        chosen = chooser.choices(candidates, weights=weights, k=1)[0]
        return {
            "mode": "failed",
            "question": _row_to_question_dict(chosen, images_dir, include_answers=False),
            "progress": _row_to_progress_dict(chosen, mastery_target),
            "pool_remaining": len(active_failed),
            "failed_remaining": len(active_failed),
            "bookmarked_remaining": len(bookmarked),
            "all_mastered": False,
            "all_cleared": False,
        }

    # Smart mode
    if not unmastered:
        if not all_rows:
            return {
                "mode": "smart",
                "question": None,
                "progress": None,
                "pool_remaining": 0,
                "failed_remaining": 0,
                "bookmarked_remaining": 0,
                "all_mastered": False,
                "all_cleared": True,
            }
        # All 197 mastered -> Bonus review weighted toward historically missed items
        candidates = _apply_cooldown(all_rows, exclude_ids)
        weights = [3 if int(r["total_wrong"]) > 0 else 1 for r in candidates]
        chosen = chooser.choices(candidates, weights=weights, k=1)[0]
        return {
            "mode": "smart",
            "question": _row_to_question_dict(chosen, images_dir, include_answers=False),
            "progress": _row_to_progress_dict(chosen, mastery_target),
            "pool_remaining": 0,
            "failed_remaining": 0,
            "bookmarked_remaining": len(bookmarked),
            "all_mastered": True,
            "all_cleared": True,
        }

    candidates = _apply_cooldown(unmastered, exclude_ids)
    weights = []
    for r in candidates:
        if bool(r["needs_remediation"]):
            weights.append(WEIGHT_FAILED)
        elif int(r["consecutive_correct"]) > 0:
            weights.append(WEIGHT_IN_PROGRESS)
        else:
            weights.append(WEIGHT_UNSEEN)

    chosen = chooser.choices(candidates, weights=weights, k=1)[0]
    return {
        "mode": "smart",
        "question": _row_to_question_dict(chosen, images_dir, include_answers=False),
        "progress": _row_to_progress_dict(chosen, mastery_target),
        "pool_remaining": len(unmastered),
        "failed_remaining": len(active_failed),
        "bookmarked_remaining": len(bookmarked),
        "all_mastered": False,
        "all_cleared": len(active_failed) == 0,
    }


def evaluate_answer(
    conn: sqlite3.Connection,
    question_id: int,
    selected_options: Sequence[str],
) -> dict[str, Any]:
    """Grade a multi-select submission and update mastery/mistake tracking atomically."""
    row = conn.execute(
        """
        SELECT q.id, q.options_json, q.correct_answers_json,
               p.consecutive_correct, p.total_attempts, p.total_correct,
               p.total_wrong, p.needs_remediation, p.last_result,
               p.last_answered_at, p.mastered_at, p.is_bookmarked, p.bookmarked_at
        FROM questions q
        JOIN question_progress p ON q.id = p.question_id
        WHERE q.id = ?
        """,
        (int(question_id),),
    ).fetchone()

    if row is None:
        raise LookupError(f"Question {question_id} not found")

    options: dict[str, str] = json.loads(row["options_json"])
    correct_answers: list[str] = sorted(json.loads(row["correct_answers_json"]))

    normalized = sorted({str(opt).strip().upper() for opt in selected_options if str(opt).strip()})
    if not normalized:
        raise ValueError("Please select at least one answer option.")
    invalid = [opt for opt in normalized if opt not in options]
    if invalid:
        raise ValueError(f"Invalid option(s) for question {question_id}: {invalid}")

    is_correct = normalized == correct_answers
    now = _utc_now_iso()
    mastery_target = int(get_settings(conn)["mastery_target"])

    prev_streak = int(row["consecutive_correct"])
    prev_attempts = int(row["total_attempts"])
    prev_correct = int(row["total_correct"])
    prev_wrong = int(row["total_wrong"])
    was_failed = bool(row["needs_remediation"]) and prev_streak < mastery_target
    was_mastered = prev_streak >= mastery_target

    new_attempts = prev_attempts + 1
    if is_correct:
        new_streak = prev_streak + 1
        new_correct = prev_correct + 1
        new_wrong = prev_wrong
        newly_mastered = (not was_mastered) and (new_streak >= mastery_target)
        new_needs_remediation = 0 if new_streak >= mastery_target else int(was_failed)
        cleared_from_failed = was_failed and (new_needs_remediation == 0)
        new_mastered_at = now if newly_mastered else row["mastered_at"]
        last_result = "correct"
    else:
        new_streak = 0
        new_correct = prev_correct
        new_wrong = prev_wrong + 1
        newly_mastered = False
        new_needs_remediation = 1
        cleared_from_failed = False
        new_mastered_at = None
        last_result = "wrong"

    with conn:
        conn.execute(
            """
            UPDATE question_progress
            SET consecutive_correct = ?,
                total_attempts = ?,
                total_correct = ?,
                total_wrong = ?,
                needs_remediation = ?,
                last_result = ?,
                last_answered_at = ?,
                mastered_at = ?
            WHERE question_id = ?
            """,
            (
                new_streak,
                new_attempts,
                new_correct,
                new_wrong,
                new_needs_remediation,
                last_result,
                now,
                new_mastered_at,
                int(question_id),
            ),
        )
        conn.execute(
            """
            INSERT INTO attempt_history (question_id, selected_answers_json, is_correct, answered_at)
            VALUES (?, ?, ?, ?)
            """,
            (
                int(question_id),
                json.dumps(normalized, ensure_ascii=False),
                1 if is_correct else 0,
                now,
            ),
        )

    return {
        "question_id": int(question_id),
        "is_correct": is_correct,
        "selected": normalized,
        "correct_answers": correct_answers,
        "newly_mastered": newly_mastered,
        "cleared_from_failed": cleared_from_failed,
        "progress": {
            "consecutive_correct": new_streak,
            "mastery_target": mastery_target,
            "is_mastered": new_streak >= mastery_target,
            "total_attempts": new_attempts,
            "total_correct": new_correct,
            "total_wrong": new_wrong,
            "needs_remediation": bool(new_needs_remediation),
            "last_result": last_result,
            "last_answered_at": now,
            "mastered_at": new_mastered_at,
            "is_bookmarked": bool(row["is_bookmarked"]),
            "bookmarked_at": row["bookmarked_at"],
        },
    }


def toggle_bookmark(
    conn: sqlite3.Connection,
    question_id: int,
    bookmarked: bool | None = None,
) -> dict[str, Any]:
    """Bookmark or unbookmark a question for later review."""
    row = conn.execute(
        "SELECT question_id, is_bookmarked FROM question_progress WHERE question_id = ?",
        (int(question_id),),
    ).fetchone()
    if row is None:
        raise LookupError(f"Question {question_id} not found")

    target_state = (not bool(row["is_bookmarked"])) if bookmarked is None else bool(bookmarked)
    ts = _utc_now_iso() if target_state else None

    with conn:
        conn.execute(
            """
            UPDATE question_progress
            SET is_bookmarked = ?,
                bookmarked_at = ?
            WHERE question_id = ?
            """,
            (1 if target_state else 0, ts, int(question_id)),
        )

    total_bookmarked = int(
        conn.execute(
            "SELECT COUNT(*) FROM question_progress WHERE is_bookmarked = 1"
        ).fetchone()[0]
    )

    return {
        "question_id": int(question_id),
        "is_bookmarked": target_state,
        "bookmarked_at": ts,
        "bookmarked_count": total_bookmarked,
    }


def get_bookmarked_questions(
    conn: sqlite3.Connection,
    images_dir: Path,
) -> dict[str, Any]:
    """Return all bookmarked questions ordered most-recently-saved first."""
    mastery_target = int(get_settings(conn)["mastery_target"])
    rows = conn.execute(
        """
        SELECT q.id, q.category_num, q.category_name, q.question_text, q.question_text_de,
               q.options_json, q.options_de_json, q.correct_answers_json, q.image_filename,
               p.consecutive_correct, p.total_attempts, p.total_correct,
               p.total_wrong, p.needs_remediation, p.last_result,
               p.last_answered_at, p.mastered_at, p.is_bookmarked, p.bookmarked_at
        FROM questions q
        JOIN question_progress p ON q.id = p.question_id
        WHERE p.is_bookmarked = 1
        ORDER BY p.bookmarked_at DESC, q.id ASC
        """
    ).fetchall()

    items = [
        {
            "question": _row_to_question_dict(r, images_dir, include_answers=True),
            "progress": _row_to_progress_dict(r, mastery_target),
        }
        for r in rows
    ]
    return {
        "count": len(items),
        "items": items,
    }


def get_failed_questions(
    conn: sqlite3.Connection,
    images_dir: Path,
    scope: str = "active",
) -> dict[str, Any]:
    """Return active failed questions (needs_remediation=1 and below mastery target) or all ever-missed questions."""
    if scope not in ("active", "all"):
        raise ValueError(f"Unsupported scope: {scope!r}")

    mastery_target = int(get_settings(conn)["mastery_target"])
    active_count = int(
        conn.execute(
            "SELECT COUNT(*) FROM question_progress WHERE needs_remediation = 1 AND consecutive_correct < ?",
            (mastery_target,),
        ).fetchone()[0]
    )
    all_count = int(
        conn.execute(
            "SELECT COUNT(*) FROM question_progress WHERE total_wrong > 0"
        ).fetchone()[0]
    )

    if scope == "active":
        rows = conn.execute(
            """
            SELECT q.id, q.category_num, q.category_name, q.question_text, q.question_text_de,
                   q.options_json, q.options_de_json, q.correct_answers_json, q.image_filename,
                   p.consecutive_correct, p.total_attempts, p.total_correct,
                   p.total_wrong, p.needs_remediation, p.last_result,
                   p.last_answered_at, p.mastered_at, p.is_bookmarked, p.bookmarked_at
            FROM questions q
            JOIN question_progress p ON q.id = p.question_id
            WHERE p.needs_remediation = 1 AND p.consecutive_correct < ?
            ORDER BY p.total_wrong DESC, p.last_answered_at DESC, q.id ASC
            """,
            (mastery_target,),
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT q.id, q.category_num, q.category_name, q.question_text, q.question_text_de,
                   q.options_json, q.options_de_json, q.correct_answers_json, q.image_filename,
                   p.consecutive_correct, p.total_attempts, p.total_correct,
                   p.total_wrong, p.needs_remediation, p.last_result,
                   p.last_answered_at, p.mastered_at, p.is_bookmarked, p.bookmarked_at
            FROM questions q
            JOIN question_progress p ON q.id = p.question_id
            WHERE p.total_wrong > 0
            ORDER BY p.needs_remediation DESC, p.total_wrong DESC,
                     p.last_answered_at DESC, q.id ASC
            """
        ).fetchall()

    items = [
        {
            "question": _row_to_question_dict(r, images_dir, include_answers=True),
            "progress": _row_to_progress_dict(r, mastery_target),
        }
        for r in rows
    ]
    return {
        "scope": scope,
        "active_count": active_count,
        "all_count": all_count,
        "items": items,
    }


def generate_mock_exam(
    conn: sqlite3.Connection,
    images_dir: Path,
    count: int | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    """Sample `count` unique random questions for a timed mock exam (without answer keys)."""
    settings = get_settings(conn)
    requested_count = int(settings["exam_question_count"]) if count is None else int(count)
    duration_seconds = int(settings["exam_duration_minutes"]) * 60
    chooser = rng if rng is not None else random.Random()
    rows = conn.execute(
        """
        SELECT q.id, q.category_num, q.category_name, q.question_text, q.question_text_de,
               q.options_json, q.options_de_json, q.correct_answers_json, q.image_filename
        FROM questions q
        ORDER BY q.id ASC
        """
    ).fetchall()

    sample_size = min(max(1, requested_count), len(rows))
    chosen_rows = chooser.sample(rows, sample_size) if rows else []
    pass_pct = int(settings["exam_pass_pct"])
    pass_threshold = max(1, min(sample_size, int(sample_size * pass_pct / 100 + 0.5)))

    return {
        "total_questions": sample_size,
        "duration_seconds": duration_seconds,
        "pass_threshold": pass_threshold,
        "pass_pct": pass_pct,
        "questions": [
            _row_to_question_dict(r, images_dir, include_answers=False)
            for r in chosen_rows
        ],
    }


def grade_mock_exam(
    conn: sqlite3.Connection,
    images_dir: Path,
    question_ids: Sequence[int],
    answers_map: dict[str, Sequence[str]],
    elapsed_seconds: int = 0,
    timed_out: bool = False,
) -> dict[str, Any]:
    """Grade a completed mock exam, log score history, and leave Smart Study streaks untouched."""
    clean_ids = [int(qid) for qid in question_ids]
    if not clean_ids:
        raise ValueError("question_ids must not be empty.")

    placeholders = ",".join("?" for _ in clean_ids)
    rows = conn.execute(
        f"""
        SELECT q.id, q.category_num, q.category_name, q.question_text, q.question_text_de,
               q.options_json, q.options_de_json, q.correct_answers_json, q.image_filename,
               p.is_bookmarked
        FROM questions q
        JOIN question_progress p ON q.id = p.question_id
        WHERE q.id IN ({placeholders})
        """,
        clean_ids,
    ).fetchall()

    by_id = {int(r["id"]): r for r in rows}
    items: list[dict[str, Any]] = []
    correct_count = 0
    unanswered_count = 0

    for qid in clean_ids:
        row = by_id.get(qid)
        if row is None:
            raise LookupError(f"Question {qid} not found")

        q_dict = _row_to_question_dict(row, images_dir, include_answers=True)
        valid_keys = set(q_dict["options"].keys())
        raw_sel = answers_map.get(str(qid)) or answers_map.get(qid) or []  # type: ignore[arg-type]
        selected = sorted(
            {
                str(opt).strip().upper()
                for opt in raw_sel
                if str(opt).strip().upper() in valid_keys
            }
        )
        correct_answers = q_dict["correct_answers"]
        is_unanswered = len(selected) == 0
        is_correct = (not is_unanswered) and (selected == correct_answers)

        if is_unanswered:
            unanswered_count += 1
        if is_correct:
            correct_count += 1

        items.append(
            {
                "question": q_dict,
                "selected": selected,
                "is_correct": is_correct,
                "is_unanswered": is_unanswered,
                "is_bookmarked": bool(row["is_bookmarked"]),
            }
        )

    total = len(items)
    wrong_count = total - correct_count
    pass_pct = int(get_settings(conn)["exam_pass_pct"])
    pass_threshold = max(1, min(total, int(total * pass_pct / 100 + 0.5)))
    score_pct = round((correct_count / total) * 100, 1) if total else 0.0
    passed = correct_count >= pass_threshold
    safe_elapsed = max(0, int(elapsed_seconds))
    now = _utc_now_iso()
    details_json = json.dumps(
        [{"id": it["question"]["id"], "selected": it["selected"]} for it in items],
        ensure_ascii=False,
    )

    with conn:
        cur = conn.execute(
            """
            INSERT INTO mock_exam_history (
                total_questions, correct_count, unanswered_count, pass_threshold,
                score_pct, passed, elapsed_seconds, timed_out, completed_at, details_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                total,
                correct_count,
                unanswered_count,
                pass_threshold,
                score_pct,
                1 if passed else 0,
                safe_elapsed,
                1 if timed_out else 0,
                now,
                details_json,
            ),
        )
        exam_id = int(cur.lastrowid) if cur.lastrowid is not None else None

    return {
        "id": exam_id,
        "total_questions": total,
        "correct_count": correct_count,
        "wrong_count": wrong_count,
        "unanswered_count": unanswered_count,
        "pass_threshold": pass_threshold,
        "score_pct": score_pct,
        "passed": passed,
        "elapsed_seconds": safe_elapsed,
        "timed_out": bool(timed_out),
        "completed_at": now,
        "items": items,
    }


def get_mock_exam_history(
    conn: sqlite3.Connection,
    limit: int = 10,
) -> dict[str, Any]:
    """Return recent mock exam scores and summary metrics."""
    rows = conn.execute(
        """
        SELECT id, total_questions, correct_count, unanswered_count, pass_threshold,
               score_pct, passed, elapsed_seconds, timed_out, completed_at, details_json
        FROM mock_exam_history
        ORDER BY id DESC
        LIMIT ?
        """,
        (max(1, int(limit)),),
    ).fetchall()

    totals = conn.execute(
        """
        SELECT COUNT(*) AS total_exams,
               COALESCE(SUM(passed), 0) AS passed_count,
               COALESCE(MAX(score_pct), 0.0) AS best_score_pct
        FROM mock_exam_history
        """
    ).fetchone()

    return {
        "total_exams": int(totals["total_exams"]),
        "passed_count": int(totals["passed_count"]),
        "best_score_pct": float(totals["best_score_pct"]),
        "items": [
            {
                "id": int(r["id"]),
                "total_questions": int(r["total_questions"]),
                "correct_count": int(r["correct_count"]),
                "unanswered_count": int(r["unanswered_count"]),
                "pass_threshold": int(r["pass_threshold"]),
                "score_pct": float(r["score_pct"]),
                "passed": bool(r["passed"]),
                "elapsed_seconds": int(r["elapsed_seconds"]),
                "timed_out": bool(r["timed_out"]),
                "completed_at": r["completed_at"],
                "has_details": bool(r["details_json"]),
            }
            for r in rows
        ],
    }


def get_mock_exam_detail(
    conn: sqlite3.Connection,
    images_dir: Path,
    exam_id: int,
) -> dict[str, Any]:
    """Reconstruct the full question-by-question review for a saved mock exam."""
    row = conn.execute(
        """
        SELECT id, total_questions, correct_count, unanswered_count, pass_threshold,
               score_pct, passed, elapsed_seconds, timed_out, completed_at, details_json
        FROM mock_exam_history
        WHERE id = ?
        """,
        (int(exam_id),),
    ).fetchone()
    if row is None:
        raise LookupError(f"Mock exam {exam_id} not found")

    raw_details = row["details_json"]
    if not raw_details:
        raise ValueError("Detailed answers were not saved for this older exam.")

    try:
        entries = json.loads(raw_details)
    except ValueError as exc:
        raise ValueError("Stored exam details are corrupted.") from exc

    if not isinstance(entries, list) or not entries:
        raise ValueError("Detailed answers were not saved for this exam.")

    qids = [int(e["id"]) for e in entries if isinstance(e, dict) and "id" in e]
    if not qids:
        raise ValueError("Detailed answers were not saved for this exam.")

    placeholders = ",".join("?" for _ in qids)
    q_rows = conn.execute(
        f"""
        SELECT q.id, q.category_num, q.category_name, q.question_text, q.question_text_de,
               q.options_json, q.options_de_json, q.correct_answers_json, q.image_filename,
               p.is_bookmarked
        FROM questions q
        JOIN question_progress p ON q.id = p.question_id
        WHERE q.id IN ({placeholders})
        """,
        qids,
    ).fetchall()
    by_id = {int(r["id"]): r for r in q_rows}

    items: list[dict[str, Any]] = []
    for entry in entries:
        if not isinstance(entry, dict) or "id" not in entry:
            continue
        qid = int(entry["id"])
        q_row = by_id.get(qid)
        if q_row is None:
            continue
        q_dict = _row_to_question_dict(q_row, images_dir, include_answers=True)
        valid_keys = set(q_dict["options"].keys())
        raw_sel = entry.get("selected") or []
        selected = sorted(
            {
                str(opt).strip().upper()
                for opt in raw_sel
                if str(opt).strip().upper() in valid_keys
            }
        )
        correct_answers = q_dict["correct_answers"]
        is_unanswered = len(selected) == 0
        is_correct = (not is_unanswered) and (selected == correct_answers)
        items.append(
            {
                "question": q_dict,
                "selected": selected,
                "is_correct": is_correct,
                "is_unanswered": is_unanswered,
                "is_bookmarked": bool(q_row["is_bookmarked"]),
            }
        )

    total = int(row["total_questions"])
    correct_count = int(row["correct_count"])
    return {
        "id": int(row["id"]),
        "total_questions": total,
        "correct_count": correct_count,
        "wrong_count": max(0, total - correct_count),
        "unanswered_count": int(row["unanswered_count"]),
        "pass_threshold": int(row["pass_threshold"]),
        "score_pct": float(row["score_pct"]),
        "passed": bool(row["passed"]),
        "elapsed_seconds": int(row["elapsed_seconds"]),
        "timed_out": bool(row["timed_out"]),
        "completed_at": row["completed_at"],
        "items": items,
    }


def search_questions(
    conn: sqlite3.Connection,
    images_dir: Path,
    query: str,
) -> dict[str, Any]:
    """Search all 197 questions by #ID, English/German question text, options, or category."""
    cleaned = query.strip()
    if not cleaned:
        return {"query": "", "count": 0, "items": []}

    id_query: int | None = None
    id_str = cleaned.lstrip("#qQ").strip()
    if id_str.isdigit():
        id_query = int(id_str)
    needle = cleaned.lower()

    rows = conn.execute(
        """
        SELECT q.id, q.category_num, q.category_name, q.question_text, q.question_text_de,
               q.options_json, q.options_de_json, q.correct_answers_json, q.image_filename,
               p.consecutive_correct, p.total_attempts, p.total_correct,
               p.total_wrong, p.needs_remediation, p.last_result,
               p.last_answered_at, p.mastered_at, p.is_bookmarked, p.bookmarked_at
        FROM questions q
        JOIN question_progress p ON q.id = p.question_id
        ORDER BY q.id ASC
        """
    ).fetchall()

    mastery_target = int(get_settings(conn)["mastery_target"])
    matched: list[dict[str, Any]] = []
    for r in rows:
        q_dict = _row_to_question_dict(r, images_dir, include_answers=True)
        hit = False
        if id_query is not None and int(r["id"]) == id_query:
            hit = True
        else:
            haystack_parts = [
                q_dict["category_name"],
                q_dict["question_text"],
                q_dict["question_text_de"] or "",
                *q_dict["options"].values(),
                *q_dict["options_de"].values(),
            ]
            if any(needle in part.lower() for part in haystack_parts):
                hit = True

        if hit:
            matched.append(
                {
                    "question": q_dict,
                    "progress": _row_to_progress_dict(r, mastery_target),
                }
            )

    return {
        "query": cleaned,
        "count": len(matched),
        "items": matched,
    }
