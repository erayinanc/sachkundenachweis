"""Serverless local SQLite database management for NRW Sachkundenachweis."""

from __future__ import annotations

import json
import os
import sqlite3
import sys
from pathlib import Path
from typing import Any

if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
    BASE_DIR = Path(sys._MEIPASS)
    _USER_DATA_DIR = (
        Path(os.environ["APPDATA"]) / "SachkundenachweisUeben"
        if os.environ.get("APPDATA")
        else Path.home() / ".sachkundenachweis_ueben"
    )
    DEFAULT_DB_PATH = _USER_DATA_DIR / "sachkunde.db"
else:
    BASE_DIR = Path(__file__).resolve().parent.parent
    DEFAULT_DB_PATH = BASE_DIR / "data" / "sachkunde.db"

DEFAULT_QUESTIONS_PATH = BASE_DIR / "data" / "questions.json"

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS questions (
    id                   INTEGER PRIMARY KEY,
    category_num         INTEGER NOT NULL,
    category_name        TEXT NOT NULL,
    question_text        TEXT NOT NULL,
    question_text_de     TEXT,
    options_json         TEXT NOT NULL,
    options_de_json      TEXT,
    correct_answers_json TEXT NOT NULL,
    image_filename       TEXT
);

CREATE TABLE IF NOT EXISTS question_progress (
    question_id          INTEGER PRIMARY KEY REFERENCES questions(id),
    consecutive_correct  INTEGER NOT NULL DEFAULT 0,
    total_attempts       INTEGER NOT NULL DEFAULT 0,
    total_correct        INTEGER NOT NULL DEFAULT 0,
    total_wrong          INTEGER NOT NULL DEFAULT 0,
    needs_remediation    INTEGER NOT NULL DEFAULT 0,
    last_result          TEXT,
    last_answered_at     TEXT,
    mastered_at          TEXT,
    is_bookmarked        INTEGER NOT NULL DEFAULT 0,
    bookmarked_at        TEXT
);

CREATE TABLE IF NOT EXISTS attempt_history (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id           INTEGER NOT NULL REFERENCES questions(id),
    selected_answers_json TEXT NOT NULL,
    is_correct            INTEGER NOT NULL,
    answered_at           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mock_exam_history (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    total_questions  INTEGER NOT NULL,
    correct_count    INTEGER NOT NULL,
    unanswered_count INTEGER NOT NULL,
    pass_threshold   INTEGER NOT NULL,
    score_pct        REAL NOT NULL,
    passed           INTEGER NOT NULL,
    elapsed_seconds  INTEGER NOT NULL DEFAULT 0,
    timed_out        INTEGER NOT NULL DEFAULT 0,
    completed_at     TEXT NOT NULL,
    details_json     TEXT
);

CREATE TABLE IF NOT EXISTS app_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_progress_remediation
    ON question_progress(needs_remediation, consecutive_correct);

CREATE INDEX IF NOT EXISTS idx_attempt_history_qid
    ON attempt_history(question_id, answered_at);
"""


def get_connection(db_path: str | Path = DEFAULT_DB_PATH) -> sqlite3.Connection:
    """Open a configured SQLite connection."""
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


def _migrate_schema(conn: sqlite3.Connection) -> None:
    """Non-destructively add new columns/indexes to existing databases."""
    q_cols = {
        row["name"] for row in conn.execute("PRAGMA table_info(questions)").fetchall()
    }
    p_cols = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(question_progress)").fetchall()
    }
    e_cols = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(mock_exam_history)").fetchall()
    }

    with conn:
        if "question_text_de" not in q_cols:
            conn.execute("ALTER TABLE questions ADD COLUMN question_text_de TEXT")
        if "options_de_json" not in q_cols:
            conn.execute("ALTER TABLE questions ADD COLUMN options_de_json TEXT")
        if "is_bookmarked" not in p_cols:
            conn.execute(
                "ALTER TABLE question_progress ADD COLUMN is_bookmarked INTEGER NOT NULL DEFAULT 0"
            )
        if "bookmarked_at" not in p_cols:
            conn.execute(
                "ALTER TABLE question_progress ADD COLUMN bookmarked_at TEXT"
            )
        if "details_json" not in e_cols:
            conn.execute("ALTER TABLE mock_exam_history ADD COLUMN details_json TEXT")
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_progress_bookmarked
                ON question_progress(is_bookmarked, bookmarked_at)
            """
        )


def seed_questions(
    conn: sqlite3.Connection,
    questions: list[dict[str, Any]],
) -> int:
    """Idempotently upsert questions (EN + DE) and ensure progress rows exist."""
    with conn:
        for q in questions:
            qid = int(q["id"])
            options_json = json.dumps(q["options"], ensure_ascii=False)
            options_de = q.get("options_de")
            options_de_json = (
                json.dumps(options_de, ensure_ascii=False) if options_de else None
            )
            correct_json = json.dumps(sorted(q["correct_answers"]), ensure_ascii=False)
            conn.execute(
                """
                INSERT INTO questions (
                    id, category_num, category_name, question_text, question_text_de,
                    options_json, options_de_json, correct_answers_json, image_filename
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    category_num = excluded.category_num,
                    category_name = excluded.category_name,
                    question_text = excluded.question_text,
                    question_text_de = excluded.question_text_de,
                    options_json = excluded.options_json,
                    options_de_json = excluded.options_de_json,
                    correct_answers_json = excluded.correct_answers_json,
                    image_filename = excluded.image_filename
                """,
                (
                    qid,
                    int(q["category_num"]),
                    str(q["category_name"]),
                    str(q["question_text"]),
                    q.get("question_text_de"),
                    options_json,
                    options_de_json,
                    correct_json,
                    q.get("image_filename"),
                ),
            )
            conn.execute(
                "INSERT OR IGNORE INTO question_progress (question_id) VALUES (?)",
                (qid,),
            )
    return len(questions)


def init_db(
    db_path: str | Path = DEFAULT_DB_PATH,
    questions_path: str | Path = DEFAULT_QUESTIONS_PATH,
) -> None:
    """Create/migrate database tables and seed questions from JSON if available."""
    db_file = Path(db_path)
    db_file.parent.mkdir(parents=True, exist_ok=True)

    conn = get_connection(db_file)
    try:
        conn.executescript(SCHEMA_SQL)
        _migrate_schema(conn)
        q_file = Path(questions_path)
        if q_file.exists():
            data = json.loads(q_file.read_text(encoding="utf-8"))
            seed_questions(conn, data)
    finally:
        conn.close()


DEFAULT_SETTINGS: dict[str, Any] = {
    "mastery_target": 2,
    "show_german": True,
    "shuffle_options": True,
    "ui_language": "de",
    "exam_question_count": 30,
    "exam_duration_minutes": 20,
    "exam_pass_pct": 67,
}


def get_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    """Return user settings merged with defaults."""
    settings = dict(DEFAULT_SETTINGS)
    rows = conn.execute("SELECT key, value FROM app_settings").fetchall()
    for row in rows:
        k = row["key"]
        if k not in DEFAULT_SETTINGS:
            continue
        try:
            parsed = json.loads(row["value"])
        except ValueError:
            continue
        settings[k] = parsed
    # Clamp numeric values safely
    settings["mastery_target"] = max(1, min(5, int(settings["mastery_target"])))
    settings["show_german"] = bool(settings["show_german"])
    settings["shuffle_options"] = bool(settings["shuffle_options"])
    settings["ui_language"] = "en" if settings.get("ui_language") == "en" else "de"
    settings["exam_question_count"] = max(5, min(197, int(settings["exam_question_count"])))
    settings["exam_duration_minutes"] = max(5, min(120, int(settings["exam_duration_minutes"])))
    settings["exam_pass_pct"] = max(50, min(100, int(settings["exam_pass_pct"])))
    return settings


def update_settings(conn: sqlite3.Connection, updates: dict[str, Any]) -> dict[str, Any]:
    """Validate and persist partial settings updates."""
    current = get_settings(conn)
    to_save: dict[str, Any] = {}

    if "mastery_target" in updates:
        val = updates["mastery_target"]
        if isinstance(val, bool) or not isinstance(val, int) or not (1 <= val <= 5):
            raise ValueError("mastery_target must be an integer between 1 and 5.")
        to_save["mastery_target"] = val

    if "show_german" in updates:
        val = updates["show_german"]
        if not isinstance(val, bool):
            raise ValueError("show_german must be a boolean.")
        to_save["show_german"] = val

    if "shuffle_options" in updates:
        val = updates["shuffle_options"]
        if not isinstance(val, bool):
            raise ValueError("shuffle_options must be a boolean.")
        to_save["shuffle_options"] = val

    if "ui_language" in updates:
        val = updates["ui_language"]
        if val not in ("en", "de"):
            raise ValueError("ui_language must be 'en' or 'de'.")
        to_save["ui_language"] = val

    if "exam_question_count" in updates:
        val = updates["exam_question_count"]
        if isinstance(val, bool) or not isinstance(val, int) or not (5 <= val <= 197):
            raise ValueError("exam_question_count must be an integer between 5 and 197.")
        to_save["exam_question_count"] = val

    if "exam_duration_minutes" in updates:
        val = updates["exam_duration_minutes"]
        if isinstance(val, bool) or not isinstance(val, int) or not (5 <= val <= 120):
            raise ValueError("exam_duration_minutes must be an integer between 5 and 120.")
        to_save["exam_duration_minutes"] = val

    if "exam_pass_pct" in updates:
        val = updates["exam_pass_pct"]
        if isinstance(val, bool) or not isinstance(val, int) or not (50 <= val <= 100):
            raise ValueError("exam_pass_pct must be an integer between 50 and 100.")
        to_save["exam_pass_pct"] = val

    if to_save:
        with conn:
            for k, v in to_save.items():
                conn.execute(
                    """
                    INSERT INTO app_settings (key, value) VALUES (?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value
                    """,
                    (k, json.dumps(v)),
                )
        current.update(to_save)

    return current


def reset_progress(
    conn: sqlite3.Connection,
    clear_bookmarks: bool = False,
    clear_exam_history: bool = True,
) -> None:
    """Clear study progress and attempt logs while preserving questions (and optionally bookmarks/exam history)."""
    with conn:
        if clear_bookmarks:
            conn.execute(
                """
                UPDATE question_progress
                SET consecutive_correct = 0,
                    total_attempts = 0,
                    total_correct = 0,
                    total_wrong = 0,
                    needs_remediation = 0,
                    last_result = NULL,
                    last_answered_at = NULL,
                    mastered_at = NULL,
                    is_bookmarked = 0,
                    bookmarked_at = NULL
                """
            )
        else:
            conn.execute(
                """
                UPDATE question_progress
                SET consecutive_correct = 0,
                    total_attempts = 0,
                    total_correct = 0,
                    total_wrong = 0,
                    needs_remediation = 0,
                    last_result = NULL,
                    last_answered_at = NULL,
                    mastered_at = NULL
                """
            )
        conn.execute("DELETE FROM attempt_history")
        if clear_exam_history:
            conn.execute("DELETE FROM mock_exam_history")


def export_backup(conn: sqlite3.Connection) -> dict[str, Any]:
    """Export progress, bookmarks, settings, and mock exam history in Android-compatible JSON format."""
    from datetime import datetime, timezone

    prog_rows = conn.execute(
        """
        SELECT question_id, consecutive_correct, total_attempts, total_correct,
               total_wrong, needs_remediation, last_result, last_answered_at,
               mastered_at, is_bookmarked, bookmarked_at
        FROM question_progress
        WHERE total_attempts > 0 OR is_bookmarked = 1
        """
    ).fetchall()
    progress: dict[str, Any] = {}
    for r in prog_rows:
        progress[str(r["question_id"])] = {
            "consecutive_correct": int(r["consecutive_correct"]),
            "total_attempts": int(r["total_attempts"]),
            "total_correct": int(r["total_correct"]),
            "total_wrong": int(r["total_wrong"]),
            "needs_remediation": bool(r["needs_remediation"]),
            "last_result": r["last_result"],
            "last_answered_at": r["last_answered_at"],
            "mastered_at": r["mastered_at"],
            "is_bookmarked": bool(r["is_bookmarked"]),
            "bookmarked_at": r["bookmarked_at"],
        }

    exam_rows = conn.execute(
        """
        SELECT id, total_questions, correct_count, unanswered_count,
               pass_threshold, score_pct, passed, elapsed_seconds,
               timed_out, completed_at, details_json
        FROM mock_exam_history
        ORDER BY id DESC
        LIMIT 50
        """
    ).fetchall()
    exam_history = []
    for r in exam_rows:
        entry: dict[str, Any] = {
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
        }
        if r["details_json"]:
            try:
                parsed_details = json.loads(r["details_json"])
                if isinstance(parsed_details, list):
                    entry["details"] = parsed_details
            except ValueError:
                pass
        exam_history.append(entry)

    return {
        "app": "sachkunde-nrw",
        "version": 3,
        "exported_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "settings": get_settings(conn),
        "progress": progress,
        "exam_history": exam_history,
    }


def import_backup(conn: sqlite3.Connection, payload: Any) -> dict[str, Any]:
    """Restore progress, bookmarks, settings, and mock exam history from a backup JSON payload."""
    if not isinstance(payload, dict):
        raise ValueError("Invalid backup JSON format.")

    incoming_progress = (
        payload["progress"]
        if payload.get("app") == "sachkunde-nrw" and isinstance(payload.get("progress"), dict)
        else payload
    )
    if not isinstance(incoming_progress, dict):
        raise ValueError("Invalid backup JSON format.")

    valid_ids = {
        int(row["id"]) for row in conn.execute("SELECT id FROM questions").fetchall()
    }

    if isinstance(payload.get("settings"), dict):
        safe_settings = {
            k: v for k, v in payload["settings"].items() if k in DEFAULT_SETTINGS
        }
        try:
            update_settings(conn, safe_settings)
        except ValueError:
            pass

    mastery_target = get_settings(conn)["mastery_target"]

    with conn:
        # Reset existing progress rows first so restored state is exact
        conn.execute(
            """
            UPDATE question_progress
            SET consecutive_correct = 0,
                total_attempts = 0,
                total_correct = 0,
                total_wrong = 0,
                needs_remediation = 0,
                last_result = NULL,
                last_answered_at = NULL,
                mastered_at = NULL,
                is_bookmarked = 0,
                bookmarked_at = NULL
            """
        )
        conn.execute("DELETE FROM attempt_history")

        restored_count = 0
        for raw_key, val in incoming_progress.items():
            try:
                qid = int(raw_key)
            except (TypeError, ValueError):
                continue
            if qid not in valid_ids or not isinstance(val, dict):
                continue
            streak = max(0, int(val.get("consecutive_correct", 0) or 0))
            needs_rem = 0 if streak >= mastery_target else (1 if val.get("needs_remediation") else 0)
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
                    mastered_at = ?,
                    is_bookmarked = ?,
                    bookmarked_at = ?
                WHERE question_id = ?
                """,
                (
                    streak,
                    max(0, int(val.get("total_attempts", 0) or 0)),
                    max(0, int(val.get("total_correct", 0) or 0)),
                    max(0, int(val.get("total_wrong", 0) or 0)),
                    needs_rem,
                    val.get("last_result") if val.get("last_result") in ("correct", "wrong") else None,
                    val.get("last_answered_at"),
                    val.get("mastered_at"),
                    1 if val.get("is_bookmarked") else 0,
                    val.get("bookmarked_at"),
                    qid,
                ),
            )
            restored_count += 1

        if isinstance(payload.get("exam_history"), list):
            conn.execute("DELETE FROM mock_exam_history")
            # Insert oldest first so newest gets highest autoincrement id
            for item in reversed(payload["exam_history"][:50]):
                if not isinstance(item, dict):
                    continue
                total_q = max(1, int(item.get("total_questions", 30) or 30))
                correct_c = max(0, int(item.get("correct_count", 0) or 0))
                unans_c = max(0, int(item.get("unanswered_count", 0) or 0))
                default_pass = max(1, min(total_q, int(total_q * 67 / 100 + 0.5)))
                pass_t = max(1, int(item.get("pass_threshold", default_pass) or default_pass))
                score_p = float(item.get("score_pct", 0.0) or 0.0)
                raw_details = item.get("details")
                details_json = None
                if isinstance(raw_details, list):
                    clean_details = []
                    for d in raw_details:
                        if not isinstance(d, dict):
                            continue
                        try:
                            dqid = int(d.get("id"))  # type: ignore[arg-type]
                        except (TypeError, ValueError):
                            continue
                        if dqid not in valid_ids:
                            continue
                        raw_sel = d.get("selected")
                        sel_list = (
                            sorted({str(opt).strip().upper() for opt in raw_sel if str(opt).strip()})
                            if isinstance(raw_sel, list)
                            else []
                        )
                        clean_details.append({"id": dqid, "selected": sel_list})
                    if clean_details:
                        details_json = json.dumps(clean_details, ensure_ascii=False)
                conn.execute(
                    """
                    INSERT INTO mock_exam_history (
                        total_questions, correct_count, unanswered_count,
                        pass_threshold, score_pct, passed, elapsed_seconds,
                        timed_out, completed_at, details_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        total_q,
                        correct_c,
                        unans_c,
                        pass_t,
                        score_p,
                        1 if item.get("passed") else 0,
                        max(0, int(item.get("elapsed_seconds", 0) or 0)),
                        1 if item.get("timed_out") else 0,
                        str(item.get("completed_at") or ""),
                        details_json,
                    ),
                )

    return {"ok": True, "restored_questions": restored_count}
