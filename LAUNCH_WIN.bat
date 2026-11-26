@echo off
rem Scanner for Windows: double-click to start. Everything it needs is prepared in the .scanner folder.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launch\bootstrap.ps1" %*
if errorlevel 1 (
  echo.
  if /i "%~1"=="--check" exit /b 1
  pause
  exit /b 1
)
