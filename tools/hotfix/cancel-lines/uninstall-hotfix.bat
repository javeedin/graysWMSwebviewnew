@echo off
rem Grays WMS - removes the Cancel Lines hotfix again
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-hotfix.ps1" -Uninstall %*
pause
