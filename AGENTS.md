# AGENTS.md — Sachkundenachweis Üben (NRW Study App)

Repository context and working rules for AI coding agents picking up this project.

## Project Overview
Offline-first study app for the **NRW Sachkundenachweis (§ 11 LHundG NRW)** dog owner exam, covering all **197 official bilingual (DE + EN) multiple-choice questions** across **20 categories** and **7 dog-expression illustrations**. Defaults to **German (`de`)** with live switching to **English (`en`)**.

Ships in three synchronized forms from one repo:
1. **Desktop Web App (Python / Flask / SQLite)**: Runs locally via `app.py` or 1-click Windows launcher `Start Sachkunde NRW.bat` (`http://127.0.0.1:5050`), storing progress and settings in `data/sachkunde.db`.
2. **Portable Windows Executable (`Sachkundenachweis-Ueben.exe`)**: Single-file PyInstaller build (`scripts/build_windows_exe.py`, icon `store-assets/icon.ico`, excluding PyMuPDF), storing progress safely in `%APPDATA%\SachkundenachweisUeben\sachkunde.db`. Built & smoke-tested automatically on `windows-latest` in GitHub Actions.
3. **Offline Android App (Kotlin WebView `.apk` + Google Play `.aab`)**: Standalone app under `android/` (`applicationId = "com.sachkundenachweis.ueben"`, app name `Sachkundenachweis Üben`, `compileSdk`/`targetSdk = 36`, AGP `8.9.1`, zero permissions) with a full JS port of the study engine (`offline_engine.js`) using `localStorage`, built automatically by GitHub Actions on push/tags.

## Repository Map
- `app.py` — Flask entrypoint (`--port`, `--host`, `--no-browser`, smart already-running detection).
- `Start Sachkunde NRW.bat` — 1-click Windows launcher (auto-creates `.venv` if missing, `py -3` fallback).
- `sachkunde/`
  - `db.py` — SQLite schema (`questions`, `question_progress`, `attempt_history`, `mock_exam_history`, `app_settings`), non-destructive migrations, `get_settings`/`update_settings`, `reset_progress`, `export_backup`/`import_backup` (portable v3 JSON schema shared with Android).
  - `engine.py` — Weighted question selection, exact multi-select grading, dynamic `mastery_target`, Mock Exam generation/grading/history (configurable `exam_question_count`, `exam_duration_minutes`, `exam_pass_pct` defaulting to `67` → `20/30`), bilingual search.
  - `routes.py` — Flask API (`/api/dashboard`, `/api/study/next`, `/api/study/answer`, `/api/failed`, `/api/bookmarks`, `/api/exam/*`, `/api/questions/search`, `/api/settings`, `/api/backup/export`, `/api/backup/import`, `/api/progress/reset`, `/api/images/import-pdf`).
  - `pdf_extractor.py` — Parses the 3 source PDFs in `pdfs/` and extracts borderless XObject PNGs for the 7 picture questions.
- `templates/index.html`, `static/css/styles.css`, `static/js/i18n.js`, `static/js/app.js` — Desktop SPA (zero external JS frameworks/CDNs; includes Dashboard, Smart Study, Mock Exam, Failed, Saved, Settings, and Info views).
- `data/questions.json` — Verified canonical bilingual catalog (197 questions).
- `data/sachkunde.db` — **User's live local SQLite database** (gitignored; never wipe or reset during testing).
- `static/images/q*.png` — 7 Category 1 dog illustrations (`q6`, `q16`, `q26`, `q46`, `q56`, `q65`, `q75`).
- `android/`
  - `app/build.gradle.kts` — Android `applicationId = "com.sachkundenachweis.ueben"`, `versionCode` & `versionName`, wired to deterministic `app/debug.keystore` (for direct APK sideloads) and optional release signing via `keystore.properties` or CI env vars (`UPLOAD_KEYSTORE_*`) for Google Play `.aab`.
  - `app/src/main/java/de/sachkunde/nrw/MainActivity.kt` — Edge-to-edge WebView shell (`WebViewAssetLoader`, `WebChromeClient`, `AndroidTheme.setDark`, `AndroidBackup.saveToFile`/`loadFromFile` via zero-permission SAF `CreateDocument`/`OpenDocument`, whitelisted external official source links via `ACTION_VIEW`, and back-button bridge).
  - `app/src/main/assets/www/` — Bundled Android web UI (`index.html`, `js/app.js`, `js/offline_engine.js`, plus synced `js/i18n.js`, `css/styles.css`, `data/questions.json`, `images/q*.png`).
- `scripts/sync_android_assets.py` — Copies `data/questions.json`, `static/css/styles.css`, `static/js/i18n.js`, and the 7 `q*.png` files into `android/app/src/main/assets/www/` (10 synced assets).
- `scripts/build_windows_exe.py` — Builds single-file portable `dist/Sachkundenachweis-Ueben.exe` via PyInstaller (bundles `templates/`, `static/`, `data/questions.json`, `store-assets/icon.ico`; excludes `pymupdf`/`pytest`).
- `docs/privacy.html`, `docs/terms.html`, `PRIVACY.md` — Hosted GitHub Pages Privacy Policy & Terms of Service (`https://erayinanc.github.io/sachkundenachweis/{privacy,terms}.html`).
- `store-assets/` — Google Play Store `icon-512.png`, `icon.ico`, `feature-graphic-1024x500.png`, and `play-store-listing.md`.
- `play-keystore/` — **Gitignored local private Google Play upload keystore** (`sachkunde-upload.p12` + `GITHUB_SECRETS_READY.txt`). Never commit or delete.
- `tests/` — `pytest` suite (`test_data_integrity.py`, `test_engine.py`, `test_api.py`, `test_android_assets.py`).
- `.github/workflows/build-apk.yml` — Workflow **`Build Release (Android + Windows)`**: builds `sachkunde-nrw.apk` + portable `Sachkundenachweis-Ueben.exe` (both attached to GitHub Releases on `v*` tags) and signed `sachkundenachweis-ueben-release.aab` (uploaded strictly as a GitHub Actions artifact for Play Console).

## Common Commands (Windows PowerShell)
```powershell
# Run full test suite (always verify before committing)
.\.venv\Scripts\python.exe -m pytest -v

# Sync shared assets (questions.json, styles.css, i18n.js, images) into Android bundle
.\.venv\Scripts\python.exe scripts\sync_android_assets.py

# Run local desktop server without opening a browser
.\.venv\Scripts\python.exe app.py --no-browser --port 5050

# GitHub CLI (installed at full path, authenticated as erayinanc)
& "C:\Program Files\GitHub CLI\gh.exe" pr create --head <branch> --base main
& "C:\Program Files\GitHub CLI\gh.exe" pr merge <num> --merge --delete-branch
```

## Critical Invariants & Pitfalls
1. **Dataset Facts**: Exactly 197 unique questions (`1..197`) across 20 categories. Category 1 has 7 picture questions (`Q6, Q16, Q26, Q46, Q56, Q65, Q75`); Categories 2–20 have 10 questions each; `Q118` has only 2 options (`A`, `B`).
2. **Settings Schema** (`app_settings` / `sachkunde_nrw_settings_v1`):
   - `mastery_target` (`1..5`, default `2`)
   - `show_german` (`bool`, default `true` — controls visibility of whichever secondary language sits underneath the primary language)
   - `shuffle_options` (`bool`, default `true`)
   - `ui_language` (`"de" | "en"`, default `"de"` — swaps UI labels + primary/secondary question & option languages via `static/js/i18n.js`)
   - `exam_question_count` (`5..197`, default `30`)
   - `exam_duration_minutes` (`5..120`, default `20`)
   - `exam_pass_pct` (`50..100`, default `67` → `20/30`; computed identically in Python & JS as `floor(total * pass_pct / 100 + 0.5)`)
3. **Option Shuffling Safety**:
   - The DB, `questions.json`, `/api/study/answer`, and `/api/exam/grade` **always** use canonical option keys (`A–D`) matching the official NRW answer sheet.
   - Frontend shuffling only reorders visual rendering: each `.option-btn` stores its canonical key in `data-letter` (used for selection/submission/grading) and its visual top-to-bottom badge in `data-display-letter` (`A.`, `B.`, `C.`, `D.`).
   - Wrong-answer feedback and keyboard shortcuts (`A–D` / `1–4`) map through `state.currentOptionOrder` so displayed letters match highlighted buttons.
   - Mock Exam locks `examState.optionOrders[q.id]` per session so Previous/Next navigation and Results Review keep a stable order.
4. **Desktop ↔ Android Parity & WebView Gotchas**:
   - Any new API route or setting in `sachkunde/{db,engine,routes}.py` must be mirrored in `android/app/src/main/assets/www/js/offline_engine.js`.
   - Any UI change in `templates/index.html` or `static/js/app.js` must be mirrored in `android/app/src/main/assets/www/{index.html,js/app.js}`.
   - Always run `scripts/sync_android_assets.py` after editing `styles.css`, `i18n.js`, `questions.json`, or images (enforced by `tests/test_android_assets.py`).
   - Prefer in-DOM modals (like `#modal-reset`) over `window.confirm` in Android WebView (though `WebChromeClient` is attached in `MainActivity.kt`).
5. **Preserve Live User Data**: Never call `/api/progress/reset` or submit dummy answers against the live server (`data/sachkunde.db`). Always restore any temporarily toggled settings during live browser checks, and run destructive tests only in isolated `pytest` fixtures.
6. **Signing Keys**:
   - `android/app/debug.keystore` (`androiddebugkey`/`android`) is committed intentionally for direct `.apk` upgrades.
   - `play-keystore/sachkunde-upload.p12` is gitignored and stored in GitHub Actions Secrets (`UPLOAD_KEYSTORE_BASE64`, `UPLOAD_KEYSTORE_PASSWORD`, `UPLOAD_KEY_ALIAS`, `UPLOAD_KEY_PASSWORD`) for Google Play `.aab` builds. Never reference `secrets.*` directly in GitHub Actions step `if:` expressions — pass via `env:` instead.
7. **Keep It Lightweight**: No external JS frameworks, bundlers, or CDNs — keep the app 100% offline-first and avoid over-engineering.

## Release Workflow
`main` has GitHub branch protection (`GH013`: changes must be merged via Pull Request), while `v*` tags can be pushed directly to trigger APK + AAB Releases:
1. Bump `versionCode` and `versionName` in `android/app/build.gradle.kts` (and version label in `#view-info`).
2. Run `scripts/sync_android_assets.py` and `pytest -v`.
3. Commit, tag, push the tag (triggers GitHub Release with `sachkunde-nrw.apk` + `sachkundenachweis-ueben-release.aab`), and push a PR branch:
   ```powershell
   git add -A
   git commit -m "Release vX.Y.Z: <summary>"
   git tag -a vX.Y.Z -m "Sachkundenachweis Ueben vX.Y.Z"
   git push origin vX.Y.Z
   git push origin HEAD:refs/heads/release/vX.Y.Z
   ```
