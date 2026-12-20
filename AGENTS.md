# AGENTS.md — Sachkunde NRW Study App

Repository context and working rules for AI coding agents picking up this project.

## Project Overview
Offline-first study app for the **NRW Sachkundenachweis (§ 11 LHundG NRW)** dog owner exam, covering all **197 official bilingual (EN + DE) multiple-choice questions** across **20 categories** and **7 dog-expression illustrations**.

Ships in two synchronized forms from one repo:
1. **Desktop Web App (Python / Flask / SQLite)**: Runs locally via `app.py` or 1-click Windows launcher `Start Sachkunde NRW.bat` (`http://127.0.0.1:5050`), storing progress and settings in `data/sachkunde.db`.
2. **Offline Android App (Kotlin WebView `.apk`)**: Standalone app under `android/` (`de.sachkunde.nrw`, zero permissions) with a full JS port of the study engine (`offline_engine.js`) using `localStorage`, built automatically by GitHub Actions on push/tags.

## Repository Map
- `app.py` — Flask entrypoint (`--port`, `--host`, `--no-browser`, smart already-running detection).
- `Start Sachkunde NRW.bat` — 1-click Windows launcher (auto-creates `.venv` if missing, `py -3` fallback).
- `sachkunde/`
  - `db.py` — SQLite schema (`questions`, `question_progress`, `attempt_history`, `mock_exam_history`, `app_settings`), non-destructive migrations, `get_settings`/`update_settings`, `reset_progress`.
  - `engine.py` — Weighted question selection, exact multi-select grading, dynamic `mastery_target`, Mock Exam generation/grading/history, bilingual search.
  - `routes.py` — Flask API (`/api/dashboard`, `/api/study/next`, `/api/study/answer`, `/api/failed`, `/api/bookmarks`, `/api/exam/*`, `/api/questions/search`, `/api/settings`, `/api/progress/reset`, `/api/images/import-pdf`).
  - `pdf_extractor.py` — Parses the 3 source PDFs in `pdfs/` and extracts borderless XObject PNGs for the 7 picture questions.
- `templates/index.html`, `static/css/styles.css`, `static/js/app.js` — Desktop SPA (zero external JS frameworks/CDNs).
- `data/questions.json` — Verified canonical bilingual catalog (197 questions).
- `data/sachkunde.db` — **User's live local SQLite database** (gitignored; never wipe or reset during testing).
- `static/images/q*.png` — 7 Category 1 dog illustrations (`q6`, `q16`, `q26`, `q46`, `q56`, `q65`, `q75`).
- `android/`
  - `app/build.gradle.kts` — Android `versionCode` & `versionName`, wired to deterministic `app/debug.keystore`.
  - `app/src/main/java/de/sachkunde/nrw/MainActivity.kt` — Edge-to-edge WebView shell (`WebViewAssetLoader`, `AndroidTheme.setDark` bridge, back-button bridge).
  - `app/src/main/assets/www/` — Bundled Android web UI (`index.html`, `js/app.js`, `js/offline_engine.js`, plus synced `css/styles.css`, `data/questions.json`, `images/q*.png`).
- `scripts/sync_android_assets.py` — Copies `data/questions.json`, `static/css/styles.css`, and the 7 `q*.png` files into `android/app/src/main/assets/www/`.
- `tests/` — `pytest` suite (`test_data_integrity.py`, `test_engine.py`, `test_api.py`, `test_android_assets.py`).
- `.github/workflows/build-apk.yml` — Builds `sachkunde-nrw.apk` on push/PR and auto-publishes a GitHub Release on `v*` tags.

## Common Commands (Windows PowerShell)
```powershell
# Run full test suite (always verify before committing)
.\.venv\Scripts\python.exe -m pytest -v

# Sync shared assets (questions.json, styles.css, images) into Android bundle
.\.venv\Scripts\python.exe scripts\sync_android_assets.py

# Run local desktop server without opening a browser
.\.venv\Scripts\python.exe app.py --no-browser --port 5050
```

## Critical Invariants & Pitfalls
1. **Dataset Facts**: Exactly 197 unique questions (`1..197`) across 20 categories. Category 1 has 7 picture questions (`Q6, Q16, Q26, Q46, Q56, Q65, Q75`); Categories 2–20 have 10 questions each; `Q118` has only 2 options (`A`, `B`).
2. **Option Shuffling Safety**:
   - The DB, `questions.json`, `/api/study/answer`, and `/api/exam/grade` **always** use canonical option keys (`A–D`) matching the official NRW answer sheet.
   - Frontend shuffling only reorders visual rendering: each `.option-btn` stores its canonical key in `data-letter` (used for selection/submission/grading) and its visual top-to-bottom badge in `data-display-letter` (`A.`, `B.`, `C.`, `D.`).
   - Wrong-answer feedback and keyboard shortcuts (`A–D` / `1–4`) must map through `state.currentOptionOrder` so displayed letters match highlighted buttons.
   - Mock Exam locks `examState.optionOrders[q.id]` per session so Previous/Next navigation and Results Review keep a stable order.
3. **Desktop ↔ Android Parity**:
   - Any new API route or setting in `sachkunde/{db,engine,routes}.py` must be mirrored in `android/app/src/main/assets/www/js/offline_engine.js`.
   - Any UI change in `templates/index.html` or `static/js/app.js` must be mirrored in `android/app/src/main/assets/www/{index.html,js/app.js}`.
   - `static/css/styles.css` is shared — always run `scripts/sync_android_assets.py` after editing CSS, `questions.json`, or images (enforced by `tests/test_android_assets.py`).
4. **Preserve Live User Data**: Never call `/api/progress/reset` or submit dummy answers against the live server (`data/sachkunde.db`). Always restore any temporarily toggled settings during live browser checks, and run destructive tests only in isolated `pytest` fixtures.
5. **Deterministic Android Signing**: `android/app/debug.keystore` (`androiddebugkey`/`android`) is committed intentionally so new `.apk` releases upgrade cleanly in-place on Android without wiping `localStorage`. Never delete or regenerate it.
6. **Keep It Lightweight**: No external JS frameworks, bundlers, or CDNs — keep the app 100% offline-first and avoid over-engineering.

## Release Workflow
`main` has GitHub branch protection (`GH013`: changes must be merged via Pull Request), while `v*` tags can be pushed directly to trigger APK Releases:
1. Bump `versionCode` and `versionName` in `android/app/build.gradle.kts`.
2. Run `scripts/sync_android_assets.py` and `pytest -v`.
3. Commit, tag, push the tag (triggers GitHub Release + `.apk`), and push a PR branch:
   ```powershell
   git add -A
   git commit -m "Release v0.X: <summary>"
   git tag -a v0.X -m "Sachkunde NRW v0.X"
   git push origin v0.X
   git push origin main:refs/heads/release/v0.X
   ```
