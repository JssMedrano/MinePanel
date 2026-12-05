@echo off
title MinePanel
cd /d "%~dp0"
where node >nul 2>nul || (echo Necesitas instalar Node.js desde https://nodejs.org & pause & exit /b)
if not exist node_modules\archiver (
  echo Instalando dependencias...
  call npm install
)
start "" http://localhost:8080
node server.js
pause
