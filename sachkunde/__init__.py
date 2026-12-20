"""NRW Sachkundenachweis Study App."""

from __future__ import annotations

from pathlib import Path
from flask import Flask, g

from .db import DEFAULT_DB_PATH, DEFAULT_QUESTIONS_PATH, get_connection, init_db

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_IMAGES_DIR = BASE_DIR / "static" / "images"


def create_app(
    db_path: str | Path | None = None,
    questions_path: str | Path | None = None,
    images_dir: str | Path | None = None,
) -> Flask:
    """Create and configure the Flask application."""
    app = Flask(
        __name__,
        template_folder=str(BASE_DIR / "templates"),
        static_folder=str(BASE_DIR / "static"),
    )

    resolved_db = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
    resolved_questions = (
        Path(questions_path) if questions_path is not None else DEFAULT_QUESTIONS_PATH
    )
    resolved_images = (
        Path(images_dir) if images_dir is not None else DEFAULT_IMAGES_DIR
    )

    app.config["DB_PATH"] = resolved_db
    app.config["QUESTIONS_PATH"] = resolved_questions
    app.config["IMAGES_DIR"] = resolved_images
    app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024  # 25 MB max PDF upload

    resolved_images.mkdir(parents=True, exist_ok=True)
    init_db(resolved_db, resolved_questions)

    @app.before_request
    def _open_db() -> None:
        g.db = get_connection(app.config["DB_PATH"])

    @app.teardown_request
    def _close_db(_exc: BaseException | None) -> None:
        conn = g.pop("db", None)
        if conn is not None:
            conn.close()

    from .routes import bp

    app.register_blueprint(bp)
    return app
