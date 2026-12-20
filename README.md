# Sachkunde NRW — Dog Owner Exam Trainer

A lightweight, offline-first Python web application for studying the **NRW Sachkundenachweis (§ 11 LHundG NRW)** dog owner exam. Includes all **197 official multiple-choice questions** across **20 categories** in **English with German translations underneath** and all **7 auto-cropped dog-expression illustrations**.

---

## 1-Click Start on Windows

Double-click **[Start Sachkunde NRW.bat](Start%20Sachkunde%20NRW.bat)** in this folder.

What it does automatically:
1. Uses the local virtual environment (`.venv`) — or creates it and installs `requirements.txt` automatically on a fresh machine.
2. Starts the local Flask server and opens **http://127.0.0.1:5050** in your default browser.
3. If the app is already running, it simply opens your browser to the running app without errors.
4. Keep the small terminal window open while studying; close it (or press `Ctrl+C`) to stop the server.

> **Tip — Desktop Shortcut:** Right-click `Start Sachkunde NRW.bat` → **Show more options** → **Send to** → **Desktop (create shortcut)** for a 1-click icon on your Desktop.

---

## Android App (`.apk` — 100% Offline)

An offline standalone Android app lives in `android/` (Kotlin WebView shell bundling all 197 bilingual EN/DE questions, all 7 dog illustrations, `localStorage` persistence, bookmarks, failed-question remediation, and JSON backup/restore — requires **zero** permissions, not even Internet!).

### Downloading the Pre-Built `.apk`
Download **`sachkunde-nrw.apk`** directly from the **[GitHub Releases](https://github.com/erayinanc/sachkundenachweis/releases)** page on your Android phone and tap it to install (enable *Install unknown apps* if prompted).

Every push to `main` also builds a fresh `sachkunde-nrw-apk` artifact under the **Actions** tab, and pushing any `v*` tag (e.g., `git tag v0.1 && git push origin v0.1`) automatically creates a GitHub Release with `sachkunde-nrw.apk` attached.

### Syncing Changes into the Android Bundle
If you ever update `data/questions.json`, `static/css/styles.css`, or the 7 illustrations, sync them into `android/app/src/main/assets/www/` before pushing:

```powershell
.\.venv\Scripts\python.exe scripts\sync_android_assets.py
```

---

## Features

- **Bilingual EN / DE Questions & Answers**: Displays the official German question and every German answer option directly underneath the English text in smaller, softer gray font.
- **Multi-Select Exam Grading**: Questions can have 1, 2, 3, or all 4 answers correct (exact match required, matching the real exam). Immediately highlights correct, missed, and wrongly selected choices after submission.
- **2× Consecutive Mastery**: Every question must be answered correctly **twice in a row** (`2/2`) to be marked mastered. Any mistake resets its streak to `0/2` while permanently tracking your lifetime miss count.
- **Smart Study & Failed Remediation**: Randomizes unmastered questions while prioritizing failed questions (with a short cooldown so they return naturally until cleared `2/2`). Previously missed questions show a clear warning banner telling you **how many times** you missed them.
- **Failed Questions Review & Drill**: View *Needs Retry* vs. *All Previously Missed*, inspect bilingual answers inline, or launch a focused **Drill Failed Questions** session.
- **Mock Exam Mode (30 Q · 20 min) & Score History**: Timed 30-question random exam simulation with a 20-minute countdown, clickable 1–30 navigator, 24/30 (80%) pass mark, full bilingual results review, and persistent score history (without altering your Smart Study streaks).
- **Practice by Topic & Quick Search**: Click any of the 20 exam topic cards on the Dashboard to drill that topic specifically, or use Quick Search to look up any of the 197 questions by English keyword, German keyword, or `#ID`.
- **Dark & Light Theme**: Instant theme toggle in the top bar (defaults to your OS theme, persists automatically, and syncs Android status/navigation bars).
- **Settings & Reset Page**: Customize how many consecutive correct answers count as mastered (`1×`–`5×`, default `2×`), toggle German translations on/off, toggle answer option shuffling on/off (default ON, always graded against the official answer key), configure Mock Exam question count and time limit, and reset study progress cleanly to practice all 197 questions again.
- **Bookmarks ("Saved" Tab)**: Click **Save** (or press `S`) on any question to bookmark it for later review or launch **Drill Saved Questions**.
- **Start Dashboard**: Circular Exam Readiness ring (`mastered / 197`), 4 KPI stat cards, mastery distribution bar, and 20-category progress breakdown.
- **Serverless Local SQLite Database**: Progress, streaks, attempt history, and bookmarks persist automatically in `data/sachkunde.db` — zero database server required.
- **Cropped Dog Illustrations**: All 7 picture questions (Category 1: Q6, Q16, Q26, Q46, Q56, Q65, Q75) are cleanly cropped into `static/images/q*.png` with lightbox zoom on click.

---

## Keyboard Shortcuts (During Study)

| Key | Action |
| :--- | :--- |
| `A`–`D` or `1`–`4` | Toggle answer options |
| `S` | Bookmark / unbookmark (Save) current question |
| `Enter` | Submit answer, then press again for Next Question |
| `Esc` | Close open modal or enlarged image lightbox |

---

## Manual Command-Line Usage

```powershell
# Run from the project directory
.\.venv\Scripts\python.exe app.py

# Optional flags
.\.venv\Scripts\python.exe app.py --port 8080       # Use a custom port
.\.venv\Scripts\python.exe app.py --no-browser      # Start server without opening browser
```

---

## Project Structure

```text
huefind/
├── Start Sachkunde NRW.bat    # 1-click Windows launcher
├── app.py                     # Flask entry point with smart port detection
├── requirements.txt           # flask, pymupdf, pytest
├── sachkunde/
│   ├── __init__.py            # Flask app factory
│   ├── db.py                  # Serverless SQLite schema, safe migrations, seeding
│   ├── engine.py              # Multi-select grading, 2x mastery, bookmarks, smart selector
│   ├── pdf_extractor.py       # PyMuPDF parser & borderless dog illustration cropper
│   └── routes.py              # REST API endpoints & static image serving
├── data/
│   ├── questions.json         # Verified bilingual catalog of all 197 EN + DE questions
│   └── sachkunde.db           # Auto-created local SQLite database (your progress)
├── pdfs/                      # Local copies of the official EN, DE, and Answer Sheet PDFs
├── scripts/
│   ├── build_dataset.py       # Rebuilds data/questions.json & crops all 7 images from PDFs
│   └── extract_images.py      # Re-crops only the 7 dog illustrations from a Questions PDF
├── static/
│   ├── css/styles.css         # Responsive offline-first styling
│   ├── js/app.js              # Dashboard, Study Quiz, Failed, and Saved views
│   └── images/q*.png          # 7 cropped dog-expression illustrations
├── templates/
│   └── index.html             # Single-page web app shell
└── tests/
    ├── test_data_integrity.py # Validates all 197 EN + DE questions, categories & 7 PNGs
    ├── test_engine.py         # Unit tests for grading, 2x streaks, bookmarks & DB migration
    └── test_api.py            # End-to-end Flask API tests on isolated temp SQLite DBs
```

---

## Rebuilding Data or Re-cropping Pictures

All 197 bilingual questions and 7 pictures are already built. If you ever want to regenerate them from updated PDFs:

```powershell
# Rebuild bilingual data/questions.json and re-crop all 7 dog illustrations
.\.venv\Scripts\python.exe scripts\build_dataset.py

# Re-crop only the 7 illustrations from a Questions PDF
.\.venv\Scripts\python.exe scripts\extract_images.py pdfs\Sachkundefragen-ab-2025-english.pdf
```

You can also click **Re-import PDF Pictures** at the bottom of the Dashboard to upload a Questions PDF directly from the browser.

---

## Backing Up Your Progress

All study streaks, mistake counts, attempt history, and saved bookmarks live inside a single file:

```text
data\sachkunde.db
```

Copy that file to back up or transfer your progress. You can also reset streaks anytime via **Reset Progress** at the bottom of the Dashboard (your saved bookmarks stay intact unless you check *"Also clear all saved bookmarks"*).

---

## Running Automated Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

---

## License & Attribution

- **Software**: Released under the [MIT License](LICENSE).
- **Exam Content**: The official NRW Sachkundenachweis (§ 11 LHundG NRW) question catalog (English & German), answer key, and dog-expression illustrations are published by the Tierärztekammer Nordrhein / Tierärztekammer Westfalen-Lippe for dog owner exam preparation and remain subject to their respective rights. The MIT License applies solely to the software code in this repository.
