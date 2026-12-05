@echo off
title Servidor Crossplay PC + Movil - MinePanel
cd /d "%~dp0"
echo ==========================================================
echo   Creando servidor Crossplay (Paper + Geyser + Floodgate)
echo   El servidor rpg-medieval NO se toca.
echo ==========================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0crear-crossplay.ps1"
echo.
pause
