@echo off
cd /d "%~dp0"
python -m pip install --target lib -r requirements.txt
if errorlevel 1 goto end
python companion.py --bootstrap
:end
pause
