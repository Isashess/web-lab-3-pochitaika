@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22.22 or newer & pause & exit /b 1)
if not exist node_modules\express (
  call npm ci --no-fund || (pause & exit /b 1)
)
curl.exe -fsS http://127.0.0.1:8874/login >nul 2>nul
if not errorlevel 1 (
  start "" http://127.0.0.1:8874/
  exit /b
)
set OPEN_SHOP=1
call npm start
pause