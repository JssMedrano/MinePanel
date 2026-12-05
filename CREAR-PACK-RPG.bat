@echo off
title Pack RPG Medieval - MinePanel
cd /d "%~dp0"
echo ==========================================================
echo   Creando el pack RPG Medieval (Forge 1.20.1)
echo   Tus otros servidores NO se tocan.
echo ==========================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0crear-pack-rpg.ps1"
echo.
pause
