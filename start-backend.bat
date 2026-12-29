@echo off
title LearnLayer backend
cd /d "%~dp0backend"
echo Keep this window open while you use LearnLayer. Close it to stop.
echo.
".venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
echo.
echo The backend stopped. If it says the port is in use, it is already running in another window.
pause
