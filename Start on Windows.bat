@echo off
cd /d "%~dp0"
title Agent Office
where py >nul 2>nul && (py -3 office.py %* & goto end)
python --version >nul 2>nul && (python office.py %* & goto end)
echo Agent Office needs Python, which is free. Its page opens now.
echo Install it, then open this file again.
start "" https://www.python.org/downloads/
pause
exit /b
:end
if errorlevel 1 pause
