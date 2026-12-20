@echo off
title NIFTY Terminal
cd /d "%~dp0"
rem Starts the local server (serve.ps1) and opens http://localhost:51800/ in your browser.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
if errorlevel 1 (
  echo.
  echo The local server could not start. Opening the offline version instead.
  echo Data saved in the offline version is kept separately from the local-server version.
  start "" "%~dp0dist\index.html"
  pause
)
