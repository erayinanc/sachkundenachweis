@echo off
setlocal
title Sachkunde NRW - Dog Owner Exam Trainer
cd /d "%~dp0"

set "VENV_PY=%~dp0.venv\Scripts\python.exe"

if not exist "%VENV_PY%" (
    echo [Setup] First-time launch detected - creating Python virtual environment...
    python -m venv "%~dp0.venv" 2>nul
    if errorlevel 1 (
        py -3 -m venv "%~dp0.venv" 2>nul
    )
    if not exist "%VENV_PY%" (
        echo.
        echo [Error] Python 3 was not found on PATH.
        echo Please install Python 3.10+ from Microsoft Store or https://www.python.org/
        echo.
        pause
        exit /b 1
    )
    echo [Setup] Installing required packages...
    "%VENV_PY%" -m pip install -r "%~dp0requirements.txt"
    if errorlevel 1 (
        echo.
        echo [Error] Failed to install dependencies from requirements.txt.
        echo.
        pause
        exit /b 1
    )
)

"%VENV_PY%" "%~dp0app.py" %*
if errorlevel 1 (
    echo.
    echo [Error] The app exited unexpectedly. See details above.
    pause
)
endlocal
