@echo off
setlocal
cd /d "%~dp0"
title AnnotaFlow Online
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" (
  echo Hay chay RUN_NATIVE_WINDOWS.bat de khoi tao du an truoc.
  pause
  exit /b 1
)
"%PY%" -B -X utf8 -u scripts\online.py
if errorlevel 1 (
  pause
  exit /b 1
)
