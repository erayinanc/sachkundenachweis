# Sachkunde NRW — Lern-App für den Sachkundenachweis (§ 11 LHundG NRW)

> **Sprache / Language:** **Deutsch** (unten: [English version](#english))

Eine schlanke, vollständig offline nutzbare Lern-App (Desktop-Web-App & eigenständige Android-`.apk`) zur Vorbereitung auf den **Sachkundenachweis für Hundehalter in NRW (§ 11 LHundG NRW)**. Enthält alle **197 offiziellen Multiple-Choice-Fragen** aus **20 Themengebieten** auf **Deutsch** (Standard) mit **englischer Übersetzung darunter** sowie alle **7 Bilder zum Ausdrucksverhalten von Hunden**.

---

## Deutsch

### 1-Klick-Start unter Windows
- **Ohne Python (Portable `.exe`):** Lade **`Sachkundenachweis-Ueben.exe`** direkt von den **[GitHub Releases](https://github.com/erayinanc/sachkundenachweis/releases)** herunter und starte die Datei per Doppelklick. Dein Fortschritt wird automatisch unter `%APPDATA%\SachkundenachweisUeben\sachkunde.db` gespeichert.
- **Aus dem Quellcode:** Doppelklicke einfach auf **[Start Sachkunde NRW.bat](Start%20Sachkunde%20NRW.bat)** in diesem Ordner.

Was automatisch passiert:
1. Nutzt die lokale Python-Umgebung (`.venv`) — oder legt sie auf einem neuen PC automatisch an und installiert `requirements.txt`.
2. Startet den lokalen Flask-Server und öffnet **http://127.0.0.1:5050** im Browser.
3. Falls die App bereits läuft, wird einfach das Browserfenster geöffnet.
4. Lass das kleine Konsolenfenster während des Lernens offen; schließen (oder `Strg+C`) beendet den Server.

> **Tipp — Desktop-Verknüpfung:** Rechtsklick auf `Start Sachkunde NRW.bat` → **Weitere Optionen anzeigen** → **Senden an** → **Desktop (Verknüpfung erstellen)**.

---

### Android-App (`.apk` — 100 % Offline)
Eine eigenständige Android-App liegt in `android/` (Kotlin-WebView mit allen 197 zweisprachigen Fragen, allen 7 Bildern, lokalem Speicher und JSON-Dateisicherung — benötigt **keinerlei Berechtigungen**, nicht einmal Internet).

- **Fertige `.apk` herunterladen:** Lade **`sachkunde-nrw.apk`** direkt von der **[GitHub Releases](https://github.com/erayinanc/sachkundenachweis/releases)**-Seite auf dein Android-Smartphone herunter und tippe darauf zum Installieren (ggf. *Unbekannte Apps installieren* erlauben).
- Updates ab `v0.2+` installieren sich sauber über bestehende Versionen, ohne deinen Lernfortschritt zu löschen.

---

### Funktionen (DE / EN)
- **Zweisprachige Oberfläche (Deutsch als Standard, Englisch umschaltbar):** Wechsle per `DE` / `EN`-Button in der oberen Leiste oder in den **Einstellungen** jederzeit zwischen Deutsch und Englisch. Im deutschen Modus stehen deutsche Fragen und Antworten im Vordergrund und die englische Übersetzung darunter (und umgekehrt im englischen Modus). Die Zweitsprache lässt sich in den Einstellungen ein- oder ausblenden.
- **Sicheres Mischen der Antwortoptionen:** Antwortmöglichkeiten werden bei jeder Frage zufällig gemischt (in den Einstellungen an-/abschaltbar); die Auswertung erfolgt immer zuverlässig anhand des offiziellen Lösungsschlüssels.
- **Mehrfachauswahl wie in der echten Prüfung:** 1, 2, 3 oder alle 4 Antworten können richtig sein (exakte Übereinstimmung erforderlich). Nach dem Prüfen werden richtige, fehlende und falsche Antworten sofort farblich markiert.
- **Konfigurierbares Meisterschaftsziel (Standard: 2× in Folge):** Wähle in den Einstellungen `1×` bis `5×` richtige Antworten hintereinander. Ein Fehler setzt die Serie zurück und merkt sich dauerhaft die Fehleranzahl.
- **Lernmodus & Fehlerfragen-Training:** Priorisiert falsch beantwortete Fragen mit kurzer Abkühlphase, zeigt an, wie oft du eine Frage falsch hattest, und bietet gezieltes **Fehlerfragen üben**.
- **Probeprüfung (Standard: 30 Fragen · 20 Min. · 20/30 zum Bestehen) & Verlauf der letzten 10 Prüfungen:** Zeitgesteuerte Prüfungssimulation mit einstellbarer Fragenanzahl, Zeitlimit (ab 5 Min.) und Bestehensgrenze (Standard: 67 % = 20/30), ohne deine Lernserien zu verändern.
- **Themengebiete & Schnellsuche:** Klicke eines der 20 Themengebiete an, um gezielt zu üben, oder durchsuche alle 197 Fragen nach deutschen Begriffen, englischen Begriffen oder `#Nummer`.
- **Backup & Wiederherstellung als `.json`-Datei:** Speichere deinen kompletten Lernfortschritt, gemerkte Fragen, Prüfungsverlauf und Einstellungen direkt als `.json`-Datei auf deinem Gerät (Android-Dateiauswahl ohne Extra-Berechtigungen oder Desktop-Download) — portabel zwischen Desktop und Android!
- **Dunkles & Helles Design** sowie **Fortschritt zurücksetzen** direkt auf der Einstellungsseite.

---

<a id="english"></a>

## English

A lightweight, offline-first Python web application and standalone Android `.apk` for studying the **NRW Sachkundenachweis (§ 11 LHundG NRW)** dog owner exam. Includes all **197 official multiple-choice questions** across **20 categories** in **German (default) & English** and all **7 auto-cropped dog-expression illustrations**.

---

### 1-Click Start on Windows

- **No Python Required (Portable `.exe`):** Download **`Sachkundenachweis-Ueben.exe`** directly from **[GitHub Releases](https://github.com/erayinanc/sachkundenachweis/releases)** and double-click to run. Progress persists automatically in `%APPDATA%\SachkundenachweisUeben\sachkunde.db`.
- **From Source:** Double-click **[Start Sachkunde NRW.bat](Start%20Sachkunde%20NRW.bat)** in this folder.

What it does automatically:
1. Uses the local virtual environment (`.venv`) — or creates it and installs `requirements.txt` automatically on a fresh machine.
2. Starts the local Flask server and opens **http://127.0.0.1:5050** in your default browser.
3. If the app is already running, it simply opens your browser to the running app without errors.
4. Keep the small terminal window open while studying; close it (or press `Ctrl+C`) to stop the server.

> **Tip — Desktop Shortcut:** Right-click `Start Sachkunde NRW.bat` → **Show more options** → **Send to** → **Desktop (create shortcut)** for a 1-click icon on your Desktop.

---

### Android App (`.apk` — 100% Offline)

An offline standalone Android app lives in `android/` (Kotlin WebView shell bundling all 197 bilingual DE/EN questions, all 7 dog illustrations, `localStorage` persistence, bookmarks, failed-question remediation, and native `.json` file backup/restore — requires **zero** permissions, not even Internet!).

#### Downloading the Pre-Built `.apk`
Download **`sachkunde-nrw.apk`** directly from the **[GitHub Releases](https://github.com/erayinanc/sachkundenachweis/releases)** page on your Android phone and tap it to install (enable *Install unknown apps* if prompted).

Every push to `main` also builds a fresh `sachkunde-nrw-apk` artifact under the **Actions** tab, and pushing any `v*` tag (e.g., `git tag v0.7 && git push origin v0.7`) automatically creates a GitHub Release with `sachkunde-nrw.apk` attached.

#### Syncing Changes into the Android Bundle
If you ever update `data/questions.json`, `static/css/styles.css`, `static/js/i18n.js`, or the 7 illustrations, sync them into `android/app/src/main/assets/www/` before pushing:

```powershell
.\.venv\Scripts\python.exe scripts\sync_android_assets.py
```

---

### Features

- **Bilingual DE / EN UI & Language Swap (German Default)**: Switch the entire interface and primary question/answer language between **German** (default) and **English** (`DE` / `EN` button in the top bar or in Settings). In German mode, German questions and answers appear as the main text with English underneath; in English mode, English is primary with German underneath. The secondary-language toggle hides/shows whichever translation is underneath.
- **Portable `.json` File Backup & Restore**: Save your progress, bookmarks, exam history, and settings directly to a `.json` file on your device (Android native file picker with zero extra permissions, or Desktop download) and restore it anytime — even across Desktop and Android.
- **Safe Answer Option Shuffling**: Randomizes answer option order each time a question appears (toggleable in Settings, ON by default) while always grading against the official canonical answer key.
- **Multi-Select Exam Grading**: Questions can have 1, 2, 3, or all 4 answers correct (exact match required, matching the real exam). Immediately highlights correct, missed, and wrongly selected choices after submission.
- **Configurable Mastery Target (Default: 2× in a Row)**: Choose `1×`–`5×` consecutive correct answers in Settings. Any mistake resets its streak to `0` while permanently tracking your lifetime miss count.
- **Smart Study & Failed Remediation**: Randomizes unmastered questions while prioritizing failed questions (with a short cooldown so they return naturally until cleared). Previously missed questions show a clear warning banner telling you **how many times** you missed them.
- **Failed Questions Review & Drill**: View *Needs Retry* vs. *All Previously Missed*, inspect bilingual answers inline, or launch a focused **Drill Failed Questions** session.
- **Mock Exam Mode (Default: 30 Q · 20 min · 20/30 Pass Mark) & Last-10 History**: Timed random exam simulation with configurable question count, time limit (from 5 min), and passing grade (default 67% = 20/30), clickable navigator, full bilingual results review, and persistent history of your last 10 exams (without altering your Smart Study streaks).
- **Practice by Topic & Quick Search**: Click any of the 20 exam topic cards on the Dashboard to drill that topic specifically, or use Quick Search to look up any of the 197 questions by German keyword, English keyword, or `#ID`.
- **Dark & Light Theme**: Instant theme toggle in the top bar (defaults to your OS theme, persists automatically, and syncs Android status/navigation bars).
- **Settings & Reset Page**: Configure language, mastery target, secondary translations, option shuffling, mock exam defaults, `.json` file backup/restore, and reset study progress cleanly to practice all 197 questions again.
- **Bookmarks ("Saved" Tab)**: Click **Save** (or press `S`) on any question to bookmark it for later review or launch **Drill Saved Questions**.
- **Serverless Local SQLite Database**: Progress, streaks, attempt history, settings, and bookmarks persist automatically in `data/sachkunde.db` — zero database server required.
- **Cropped Dog Illustrations**: All 7 picture questions (Category 1: Q6, Q16, Q26, Q46, Q56, Q65, Q75) are cleanly cropped into `static/images/q*.png` with lightbox zoom on click.

---

### Keyboard Shortcuts (During Study)

| Key | Action |
| :--- | :--- |
| `A`–`D` or `1`–`4` | Toggle displayed answer options |
| `S` | Bookmark / unbookmark (Save) current question |
| `Enter` | Submit answer, then press again for Next Question |
| `Esc` | Close open modal or enlarged image lightbox |

---

### Manual Command-Line Usage & Tests

```powershell
# Run desktop app from the project directory
.\.venv\Scripts\python.exe app.py

# Optional flags
.\.venv\Scripts\python.exe app.py --port 8080       # Use a custom port
.\.venv\Scripts\python.exe app.py --no-browser      # Start server without opening browser

# Run automated test suite
.\.venv\Scripts\python.exe -m pytest -v
```

---

### License & Attribution

- **Software**: Released under the [MIT License](LICENSE).
- **Exam Content**: The official NRW Sachkundenachweis (§ 11 LHundG NRW) question catalog (German & English), answer key, and dog-expression illustrations are published by the Tierärztekammer Nordrhein / Tierärztekammer Westfalen-Lippe for dog owner exam preparation and remain subject to their respective rights. The MIT License applies solely to the software code in this repository.
