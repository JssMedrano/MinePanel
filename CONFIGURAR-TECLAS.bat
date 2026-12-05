@echo off
title Teclas del pack RPG Medieval
cd /d "%~dp0"
echo ==========================================================
echo   Configurando teclas sin choques (pack RPG Medieval)
echo   Antes: abre el juego una vez con los mods y cierralo.
echo ==========================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0configurar-teclas.ps1" %1
echo.
pause
