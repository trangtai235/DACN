@echo off
setlocal
cd /d "%~dp0"
title AnnotaFlow - Gmail
if not exist ".venv\Scripts\python.exe" (
  echo Hay chay RUN_NATIVE_WINDOWS.bat de khoi tao du an truoc.
  pause
  exit /b 1
)
".venv\Scripts\python.exe" -B -X utf8 -u scripts\online_email.py
pause
