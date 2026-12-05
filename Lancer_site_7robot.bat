@echo off
chcp 65001 >nul
title 7robot - Suivi CDFR (Serveur local)
cd /d "%~dp0"

echo ========================================================
echo   7robot - Suivi CDFR 2026-2027
echo   Demarrage du serveur local sur http://localhost:8000
echo ========================================================
echo.
echo   Le site va s'ouvrir automatiquement dans votre navigateur.
echo   Laissez cette fenetre ouverte pendant l'utilisation.
echo   Fermez cette fenetre (ou Ctrl+C) pour arreter le serveur.
echo.

start "" "http://localhost:8000"
python -m http.server 8000

if errorlevel 1 (
  echo.
  echo [ERREUR] Impossible de lancer Python. Verifiez que Python est installe.
  pause
)
