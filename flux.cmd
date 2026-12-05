@echo off
rem FLUX launcher (Windows). Double-click = development. Use "flux start" for production.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20.19+ is required. Install it from https://nodejs.org and run this again.
  pause
  exit /b 1
)
node "%~dp0flux.js" %*
if errorlevel 1 pause
