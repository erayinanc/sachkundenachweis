"""Verify the Android offline asset bundle and Gradle project files stay in sync."""

from __future__ import annotations

from pathlib import Path

from scripts.sync_android_assets import sync_assets

ROOT = Path(__file__).resolve().parent.parent
ANDROID = ROOT / "android"


def test_android_assets_in_sync():
    assert sync_assets(check_only=True) == 0


def test_android_project_structure_complete():
    required_files = [
        ANDROID / "settings.gradle.kts",
        ANDROID / "build.gradle.kts",
        ANDROID / "gradle.properties",
        ANDROID / "app" / "build.gradle.kts",
        ANDROID / "app" / "debug.keystore",
        ANDROID / "app" / "src" / "main" / "AndroidManifest.xml",
        ANDROID / "app" / "src" / "main" / "java" / "de" / "sachkunde" / "nrw" / "MainActivity.kt",
        ANDROID / "app" / "src" / "main" / "assets" / "www" / "index.html",
        ANDROID / "app" / "src" / "main" / "assets" / "www" / "js" / "offline_engine.js",
        ANDROID / "app" / "src" / "main" / "assets" / "www" / "js" / "app.js",
        ANDROID / "app" / "src" / "main" / "assets" / "www" / "data" / "questions.json",
        ANDROID / "app" / "src" / "main" / "res" / "mipmap-anydpi-v26" / "ic_launcher.xml",
        ANDROID / "app" / "src" / "main" / "res" / "mipmap-xxxhdpi" / "ic_launcher.png",
        ROOT / ".github" / "workflows" / "build-apk.yml",
    ]
    for path in required_files:
        assert path.is_file(), f"Missing required Android project file: {path}"
