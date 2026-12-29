"""End-to-end Flask REST API tests using an isolated temporary SQLite DB."""

from __future__ import annotations

from pathlib import Path

import pytest

from sachkunde import create_app

ROOT = Path(__file__).resolve().parent.parent
QUESTIONS_PDF = ROOT / "pdfs" / "Sachkundefragen-ab-2025-english.pdf"


@pytest.fixture
def client(tmp_path: Path):
    app = create_app(
        db_path=tmp_path / "test_sachkunde.db",
        images_dir=tmp_path / "images",
    )
    app.config["TESTING"] = True
    with app.test_client() as test_client:
        yield test_client


def test_index_and_initial_dashboard(client):
    resp = client.get("/")
    assert resp.status_code == 200
    assert b"Sachkunde NRW" in resp.data

    dash = client.get("/api/dashboard").get_json()
    overall = dash["overall"]
    assert overall["total_questions"] == 197
    assert overall["mastered_count"] == 0
    assert overall["unseen_count"] == 197
    assert overall["failed_active_count"] == 0
    assert overall["readiness_pct"] == 0.0
    assert overall["is_exam_ready"] is False
    assert len(dash["categories"]) == 20
    assert dash["images_status"]["expected"] == 7
    assert dash["images_status"]["available"] == 0


def test_full_study_fail_retry_and_reset_flow(client):
    # Fetch next question — must not leak correct_answers
    nxt = client.get("/api/study/next?mode=smart").get_json()
    assert nxt["question"] is not None
    assert "correct_answers" not in nxt["question"]
    qid = nxt["question"]["id"]

    # Invalid submissions rejected cleanly
    assert client.post("/api/study/answer", json={"question_id": qid, "selected": []}).status_code == 400
    assert client.post("/api/study/answer", json={"question_id": 9999, "selected": ["A"]}).status_code == 404

    # Submit wrong answer on Q6 (correct is ['C'])
    wrong = client.post(
        "/api/study/answer",
        json={"question_id": 6, "selected": ["A", "B"]},
    ).get_json()
    assert wrong["is_correct"] is False
    assert wrong["correct_answers"] == ["C"]
    assert wrong["progress"]["total_wrong"] == 1
    assert wrong["progress"]["needs_remediation"] is True

    # Appears in failed?scope=active with correct answer visible for review
    failed = client.get("/api/failed?scope=active").get_json()
    assert failed["active_count"] == 1
    assert failed["items"][0]["question"]["id"] == 6
    assert failed["items"][0]["question"]["correct_answers"] == ["C"]

    # Drill failed mode returns Q6
    drill = client.get("/api/study/next?mode=failed").get_json()
    assert drill["question"]["id"] == 6
    assert drill["progress"]["total_wrong"] == 1

    # Answer Q6 right twice -> cleared & mastered
    ok1 = client.post("/api/study/answer", json={"question_id": 6, "selected": ["C"]}).get_json()
    assert ok1["is_correct"] is True
    assert ok1["progress"]["consecutive_correct"] == 1
    assert ok1["cleared_from_failed"] is False

    ok2 = client.post("/api/study/answer", json={"question_id": 6, "selected": ["C"]}).get_json()
    assert ok2["is_correct"] is True
    assert ok2["progress"]["consecutive_correct"] == 2
    assert ok2["cleared_from_failed"] is True
    assert ok2["newly_mastered"] is True

    # Dashboard reflects 1 mastered, 0 active failed, 1 ever missed
    dash = client.get("/api/dashboard").get_json()["overall"]
    assert dash["mastered_count"] == 1
    assert dash["failed_active_count"] == 0
    assert dash["previously_missed_count"] == 1

    # Reset clears all progress cleanly
    reset_resp = client.post("/api/progress/reset").get_json()
    assert reset_resp["ok"] is True
    assert reset_resp["dashboard"]["overall"]["total_attempts"] == 0
    assert reset_resp["dashboard"]["overall"]["mastered_count"] == 0
    assert reset_resp["dashboard"]["overall"]["total_questions"] == 197


def test_pdf_upload_extracts_and_serves_all_seven_pictures(client):
    assert QUESTIONS_PDF.is_file()
    with QUESTIONS_PDF.open("rb") as fh:
        resp = client.post(
            "/api/import-pdf",
            data={"file": (fh, "Sachkundefragen-ab-2025-english.pdf")},
            content_type="multipart/form-data",
        )
    assert resp.status_code == 200
    payload = resp.get_json()
    assert len(payload["extracted"]) == 7
    assert payload["images_status"]["all_present"] is True

    img_resp = client.get("/images/q6.png")
    assert img_resp.status_code == 200
    assert img_resp.mimetype == "image/png"
    assert img_resp.data[:8] == b"\x89PNG\r\n\x1a\n"


def test_serve_question_image_works_without_pymupdf(tmp_path: Path, monkeypatch):
    """Portable Windows .exe excludes pymupdf; /images/<file> must still serve bundled PNGs."""
    import sys

    images_dir = tmp_path / "images"
    images_dir.mkdir()
    src_png = ROOT / "static" / "images" / "q6.png"
    (images_dir / "q6.png").write_bytes(src_png.read_bytes())

    monkeypatch.setitem(sys.modules, "pymupdf", None)
    monkeypatch.delitem(sys.modules, "sachkunde.pdf_extractor", raising=False)

    app = create_app(db_path=tmp_path / "portable.db", images_dir=images_dir)
    app.config["TESTING"] = True
    with app.test_client() as test_client:
        img_resp = test_client.get("/images/q6.png")
        assert img_resp.status_code == 200
        assert img_resp.mimetype == "image/png"
        assert img_resp.data[:8] == b"\x89PNG\r\n\x1a\n"


def test_bookmarks_and_german_translations_api(client):
    # Next question includes German prompt and German options
    nxt = client.get("/api/study/next?mode=smart").get_json()
    q = nxt["question"]
    assert q["question_text_de"]
    assert set(q["options_de"].keys()) == set(q["options"].keys())
    assert nxt["progress"]["is_bookmarked"] is False

    # Bookmark Q6
    b = client.post("/api/bookmarks/6", json={}).get_json()
    assert b["is_bookmarked"] is True
    assert b["bookmarked_count"] == 1

    # Unknown question returns 404
    assert client.post("/api/bookmarks/9999", json={}).status_code == 404

    # Saved list includes German prompt/options and correct answers
    saved = client.get("/api/bookmarks").get_json()
    assert saved["count"] == 1
    item_q = saved["items"][0]["question"]
    assert item_q["id"] == 6
    assert item_q["question_text_de"] == "Welchen Ausdruck zeigt dieser Hund?"
    assert item_q["options_de"]["C"] == "Der Hund droht sicher."
    assert item_q["correct_answers"] == ["C"]

    # Bookmarked study mode returns Q6
    drill = client.get("/api/study/next?mode=bookmarked").get_json()
    assert drill["question"]["id"] == 6
    assert drill["progress"]["is_bookmarked"] is True

    # Reset progress preserves bookmarks by default
    reset_keep = client.post("/api/progress/reset", json={}).get_json()
    assert reset_keep["dashboard"]["overall"]["bookmarked_count"] == 1

    # Unbookmark Q6
    u = client.post("/api/bookmarks/6", json={"bookmarked": False}).get_json()
    assert u["is_bookmarked"] is False
    assert u["bookmarked_count"] == 0


def test_mock_exam_start_and_grade_api(client):
    # Start 30-question 20-minute mock exam without leaking correct answers
    start = client.get("/api/exam/start?count=30").get_json()
    assert start["total_questions"] == 30
    assert start["duration_seconds"] == 1200
    assert start["pass_threshold"] == 20
    assert len(start["questions"]) == 30
    qids = [q["id"] for q in start["questions"]]
    assert len(set(qids)) == 30
    assert all("correct_answers" not in q for q in start["questions"])

    # Grade exam with 1 answered question and 29 unanswered
    grade_resp = client.post(
        "/api/exam/grade",
        json={"question_ids": qids, "answers": {str(qids[0]): ["A"]}},
    )
    assert grade_resp.status_code == 200
    graded = grade_resp.get_json()
    assert graded["total_questions"] == 30
    assert graded["unanswered_count"] == 29
    assert graded["passed"] is False
    assert len(graded["items"]) == 30
    assert graded["items"][0]["question"]["correct_answers"]

    # Smart Study progress remains untouched (0 attempts)
    dash = client.get("/api/dashboard").get_json()["overall"]
    assert dash["total_attempts"] == 0


def test_category_drill_exam_history_and_bilingual_search(client):
    # Category drill returns only questions from the requested category
    cat_res = client.get("/api/study/next?mode=category&category=15").get_json()
    assert cat_res["mode"] == "category"
    assert cat_res["category_num"] == 15
    assert cat_res["question"]["category_num"] == 15
    assert client.get("/api/study/next?mode=category&category=99").status_code == 400

    # Exam history records graded exams
    assert client.get("/api/exam/history").get_json()["total_exams"] == 0
    start = client.get("/api/exam/start?count=5").get_json()
    qids = [q["id"] for q in start["questions"]]
    client.post(
        "/api/exam/grade",
        json={"question_ids": qids, "answers": {}, "elapsed_seconds": 125, "timed_out": False},
    )
    hist = client.get("/api/exam/history").get_json()
    assert hist["total_exams"] == 1
    assert hist["items"][0]["elapsed_seconds"] == 125
    assert hist["items"][0]["passed"] is False
    assert hist["items"][0]["has_details"] is True

    # Clicking a saved exam opens its full question-by-question review
    exam_id = hist["items"][0]["id"]
    detail = client.get(f"/api/exam/history/{exam_id}").get_json()
    assert detail["id"] == exam_id
    assert detail["total_questions"] == 5
    assert [it["question"]["id"] for it in detail["items"]] == qids
    assert all(it["is_unanswered"] for it in detail["items"])
    assert client.get("/api/exam/history/999999").status_code == 404

    # Bilingual search by #ID, English keyword, and German keyword
    by_id = client.get("/api/questions/search?q=%23118").get_json()
    assert by_id["count"] == 1
    assert by_id["items"][0]["question"]["id"] == 118

    by_en = client.get("/api/questions/search?q=microchip").get_json()
    assert by_en["count"] >= 1
    assert any(it["question"]["id"] == 35 for it in by_en["items"])

    by_de = client.get("/api/questions/search?q=Maulkorb").get_json()
    assert by_de["count"] >= 1
    assert any(it["question"]["id"] == 7 for it in by_de["items"])

    # Progress reset clears exam history too
    client.post("/api/progress/reset", json={})
    assert client.get("/api/exam/history").get_json()["total_exams"] == 0


def test_settings_dynamic_mastery_and_reset_options(client):
    # Default settings
    defaults = client.get("/api/settings").get_json()
    assert defaults == {
        "mastery_target": 2,
        "show_german": True,
        "shuffle_options": True,
        "ui_language": "de",
        "exam_question_count": 30,
        "exam_duration_minutes": 20,
        "exam_pass_pct": 67,
    }

    # Invalid settings are rejected with 400
    assert client.post("/api/settings", json={"mastery_target": 0}).status_code == 400
    assert client.post("/api/settings", json={"mastery_target": 6}).status_code == 400
    assert client.post("/api/settings", json={"show_german": "yes"}).status_code == 400
    assert client.post("/api/settings", json={"shuffle_options": "yes"}).status_code == 400
    assert client.post("/api/settings", json={"ui_language": "fr"}).status_code == 400
    assert client.post("/api/settings", json={"exam_pass_pct": 40}).status_code == 400
    assert client.post("/api/settings", json={"exam_pass_pct": 101}).status_code == 400

    # Answer Q6 correctly twice -> mastered at default target=2
    for _ in range(2):
        r = client.post("/api/study/answer", json={"question_id": 6, "selected": ["C"]}).get_json()
    assert r["progress"]["is_mastered"] is True
    assert client.get("/api/dashboard").get_json()["overall"]["mastered_count"] == 1

    # Raise mastery_target to 3 -> Q6 (streak 2) dynamically drops to in_progress
    updated = client.post(
        "/api/settings",
        json={
            "mastery_target": 3,
            "show_german": False,
            "shuffle_options": False,
            "ui_language": "en",
            "exam_question_count": 10,
            "exam_duration_minutes": 15,
            "exam_pass_pct": 80,
        },
    ).get_json()
    assert updated["mastery_target"] == 3
    assert updated["show_german"] is False
    assert updated["shuffle_options"] is False
    assert updated["ui_language"] == "en"
    assert updated["exam_pass_pct"] == 80

    dash = client.get("/api/dashboard").get_json()["overall"]
    assert dash["mastery_target"] == 3
    assert dash["mastered_count"] == 0
    assert dash["in_progress_count"] == 1

    # 3rd consecutive correct answer masters Q6 at target=3
    r3 = client.post("/api/study/answer", json={"question_id": 6, "selected": ["C"]}).get_json()
    assert r3["newly_mastered"] is True
    assert r3["progress"]["is_mastered"] is True
    assert r3["progress"]["mastery_target"] == 3

    # Mock exam defaults reflect settings (10 questions, 15 minutes = 900s)
    exam = client.get("/api/exam/start").get_json()
    assert exam["total_questions"] == 10
    assert exam["duration_seconds"] == 900
    assert exam["pass_threshold"] == 8

    # Record an exam and test reset with clear_exam_history=False
    client.post(
        "/api/exam/grade",
        json={"question_ids": [q["id"] for q in exam["questions"]], "answers": {}},
    )
    assert client.get("/api/exam/history").get_json()["total_exams"] == 1

    client.post(
        "/api/progress/reset",
        json={"clear_bookmarks": False, "clear_exam_history": False},
    )
    assert client.get("/api/dashboard").get_json()["overall"]["mastered_count"] == 0
    assert client.get("/api/exam/history").get_json()["total_exams"] == 1
    # Settings persist across progress reset
    assert client.get("/api/settings").get_json()["mastery_target"] == 3


def test_backup_export_and_import_roundtrip(client):
    # Create some progress, a bookmark, a setting, and an exam history entry
    client.post("/api/settings", json={"ui_language": "de", "mastery_target": 3})
    client.post("/api/study/answer", json={"question_id": 6, "selected": ["C"]})
    client.post("/api/bookmarks/6", json={"bookmarked": True})
    exam = client.get("/api/exam/start?count=5").get_json()
    client.post(
        "/api/exam/grade",
        json={"question_ids": [q["id"] for q in exam["questions"]], "answers": {}},
    )

    exported = client.get("/api/backup/export").get_json()
    assert exported["app"] == "sachkunde-nrw"
    assert exported["version"] == 3
    assert exported["settings"]["ui_language"] == "de"
    assert exported["settings"]["mastery_target"] == 3
    assert "6" in exported["progress"]
    assert exported["progress"]["6"]["is_bookmarked"] is True
    assert len(exported["exam_history"]) == 1
    assert len(exported["exam_history"][0]["details"]) == 5

    # Wipe everything and reset settings to defaults
    client.post("/api/progress/reset", json={"clear_bookmarks": True, "clear_exam_history": True})
    client.post("/api/settings", json={"ui_language": "en", "mastery_target": 2})
    assert client.get("/api/dashboard").get_json()["overall"]["total_attempts"] == 0
    assert client.get("/api/exam/history").get_json()["total_exams"] == 0

    # Import backup and verify full restoration
    imp = client.post("/api/backup/import", json=exported)
    assert imp.status_code == 200
    imp_data = imp.get_json()
    assert imp_data["ok"] is True
    assert imp_data["settings"]["ui_language"] == "de"
    assert imp_data["settings"]["mastery_target"] == 3
    assert imp_data["dashboard"]["overall"]["total_attempts"] == 1
    assert imp_data["dashboard"]["overall"]["bookmarked_count"] == 1
    restored_hist = client.get("/api/exam/history").get_json()
    assert restored_hist["total_exams"] == 1
    assert restored_hist["items"][0]["has_details"] is True
    restored_detail = client.get(f"/api/exam/history/{restored_hist['items'][0]['id']}").get_json()
    assert len(restored_detail["items"]) == 5
