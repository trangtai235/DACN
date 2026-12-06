@echo off
setlocal
set PYTHONUTF8=1
title AnnotaFlow Studio
cd /d "%~dp0"

set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" (
  echo Khoi tao moi truong Python 3.12 lan dau...
  py -3.12 -m venv .venv
  if errorlevel 1 (
    echo Can cai Python 3.12: https://www.python.org/downloads/windows/
    echo Can PostgreSQL 15-18: https://www.postgresql.org/download/windows/
    echo Khong can Docker, WSL hoac Redis.
    pause
    exit /b 1
  )
)

"%PY%" scripts\bootstrap_native.py %*
if errorlevel 1 (
  echo.
  echo [LOI] Khong khoi dong duoc AnnotaFlow. Xem thong bao ben tren.
  pause
  exit /b 1
)
exit /b 0
