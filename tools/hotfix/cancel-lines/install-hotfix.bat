@echo off
rem Grays WMS - Cancel Lines hotfix: copies cancel-lines-hotfix.js into the installed WMS (no new release needed)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-hotfix.ps1" %*
pause
