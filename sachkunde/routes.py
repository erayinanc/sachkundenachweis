"""Flask HTTP routes and JSON REST API for the NRW Sachkundenachweis study app."""

from __future__ import annotations

import tempfile
from pathlib import Path

from flask import (
    Blueprint,
    current_app,
    g,
    jsonify,
    render_template,
    request,
    send_from_directory,
)

from .db import (
    export_backup,
    get_settings,
    import_backup,
    reset_progress,
    update_settings,
)
from .engine import (
    evaluate_answer,
    generate_mock_exam,
    get_bookmarked_questions,
    get_dashboard_stats,
    get_failed_questions,
    get_images_status,
    get_mock_exam_detail,
    get_mock_exam_history,
    grade_mock_exam,
    search_questions,
    select_next_question,
    toggle_bookmark,
)

bp = Blueprint("main", __name__)


@bp.get("/")
def index() -> str:
    return render_template("index.html")


@bp.get("/images/<path:filename>")
def serve_question_image(filename: str):
    images_dir: Path = current_app.config["IMAGES_DIR"]
    return send_from_directory(str(images_dir), filename)


@bp.get("/api/dashboard")
def api_dashboard():
    stats = get_dashboard_stats(g.db, current_app.config["IMAGES_DIR"])
    return jsonify(stats)


@bp.get("/api/study/next")
def api_study_next():
    mode = request.args.get("mode", "smart").strip().lower()
    raw_exclude = request.args.get("exclude", "")
    raw_cat = request.args.get("category", "").strip()
    category_num = int(raw_cat) if raw_cat.isdigit() else None
    exclude_ids: list[int] = []
    for token in raw_exclude.split(","):
        token = token.strip()
        if token.isdigit():
            exclude_ids.append(int(token))

    try:
        payload = select_next_question(
            g.db,
            current_app.config["IMAGES_DIR"],
            mode=mode,
            exclude_ids=exclude_ids,
            category_num=category_num,
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    return jsonify(payload)


@bp.post("/api/study/answer")
def api_study_answer():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Invalid JSON body."}), 400

    question_id = body.get("question_id")
    selected = body.get("selected")

    if not isinstance(question_id, int) or isinstance(question_id, bool):
        return jsonify({"error": "question_id must be an integer."}), 400
    if not isinstance(selected, list):
        return jsonify({"error": "selected must be a list of option letters."}), 400

    try:
        result = evaluate_answer(g.db, question_id, selected)
    except LookupError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    return jsonify(result)


@bp.get("/api/failed")
def api_failed():
    scope = request.args.get("scope", "active").strip().lower()
    try:
        payload = get_failed_questions(
            g.db,
            current_app.config["IMAGES_DIR"],
            scope=scope,
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify(payload)


@bp.get("/api/bookmarks")
def api_bookmarks():
    payload = get_bookmarked_questions(g.db, current_app.config["IMAGES_DIR"])
    return jsonify(payload)


@bp.post("/api/bookmarks/<int:question_id>")
def api_toggle_bookmark(question_id: int):
    body = request.get_json(silent=True)
    explicit: bool | None = None
    if isinstance(body, dict) and "bookmarked" in body:
        if not isinstance(body["bookmarked"], bool):
            return jsonify({"error": "bookmarked must be a boolean."}), 400
        explicit = body["bookmarked"]

    try:
        result = toggle_bookmark(g.db, question_id, bookmarked=explicit)
    except LookupError as exc:
        return jsonify({"error": str(exc)}), 404

    return jsonify(result)


@bp.post("/api/import-pdf")
def api_import_pdf():
    uploaded = request.files.get("file")
    if uploaded is None or not uploaded.filename:
        return jsonify({"error": "Please choose a PDF file to upload."}), 400

    if not uploaded.filename.lower().endswith(".pdf"):
        return jsonify({"error": "File must be a .pdf document."}), 400

    try:
        from .pdf_extractor import extract_question_images
    except ImportError:
        return jsonify(
            {"error": "PDF extraction is not included in the portable build (all 7 illustrations are already bundled)."}
        ), 501

    images_dir: Path = current_app.config["IMAGES_DIR"]
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_pdf = Path(tmpdir) / "questions.pdf"
        uploaded.save(str(tmp_pdf))
        try:
            extracted = extract_question_images(tmp_pdf, images_dir)
        except Exception as exc:
            return jsonify({"error": str(exc)}), 400

    return jsonify(
        {
            "extracted": extracted,
            "images_status": get_images_status(images_dir),
        }
    )


@bp.get("/api/exam/start")
def api_exam_start():
    raw_count = request.args.get("count", "").strip()
    count = int(raw_count) if raw_count.isdigit() else None
    if count is not None:
        count = max(1, min(count, 197))
    payload = generate_mock_exam(g.db, current_app.config["IMAGES_DIR"], count=count)
    return jsonify(payload)


@bp.post("/api/exam/grade")
def api_exam_grade():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Invalid JSON body."}), 400
    question_ids = body.get("question_ids")
    answers = body.get("answers", {})
    elapsed_seconds = body.get("elapsed_seconds", 0)
    timed_out = bool(body.get("timed_out", False))
    if not isinstance(question_ids, list) or not all(
        isinstance(qid, int) and not isinstance(qid, bool) for qid in question_ids
    ):
        return jsonify({"error": "question_ids must be a list of integers."}), 400
    if not isinstance(answers, dict):
        return jsonify({"error": "answers must be an object mapping question IDs to selected options."}), 400

    try:
        result = grade_mock_exam(
            g.db,
            current_app.config["IMAGES_DIR"],
            question_ids,
            answers,
            elapsed_seconds=elapsed_seconds if isinstance(elapsed_seconds, int) else 0,
            timed_out=timed_out,
        )
    except LookupError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify(result)


@bp.get("/api/exam/history")
def api_exam_history():
    return jsonify(get_mock_exam_history(g.db))


@bp.get("/api/exam/history/<int:exam_id>")
def api_exam_history_detail(exam_id: int):
    try:
        detail = get_mock_exam_detail(g.db, current_app.config["IMAGES_DIR"], exam_id)
    except LookupError as exc:
        return jsonify({"error": str(exc)}), 404
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify(detail)


@bp.get("/api/questions/search")
def api_search_questions():
    q = request.args.get("q", "")
    return jsonify(search_questions(g.db, current_app.config["IMAGES_DIR"], q))


@bp.get("/api/settings")
def api_get_settings():
    return jsonify(get_settings(g.db))


@bp.post("/api/settings")
def api_update_settings():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Invalid JSON body."}), 400
    try:
        updated = update_settings(g.db, body)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    return jsonify(updated)


@bp.get("/api/backup/export")
def api_backup_export():
    return jsonify(export_backup(g.db))


@bp.post("/api/backup/import")
def api_backup_import():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Invalid backup JSON file."}), 400
    try:
        info = import_backup(g.db, body)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    stats = get_dashboard_stats(g.db, current_app.config["IMAGES_DIR"])
    settings = get_settings(g.db)
    return jsonify({**info, "dashboard": stats, "settings": settings})


@bp.post("/api/progress/reset")
def api_progress_reset():
    body = request.get_json(silent=True)
    clear_bookmarks = bool(isinstance(body, dict) and body.get("clear_bookmarks"))
    clear_exam_history = (
        bool(body.get("clear_exam_history"))
        if isinstance(body, dict) and "clear_exam_history" in body
        else True
    )
    reset_progress(
        g.db,
        clear_bookmarks=clear_bookmarks,
        clear_exam_history=clear_exam_history,
    )
    stats = get_dashboard_stats(g.db, current_app.config["IMAGES_DIR"])
    return jsonify({"ok": True, "dashboard": stats})
