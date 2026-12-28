@echo off
setlocal
cd /d "%~dp0"
set "P=py -3.12"
if defined VIRTUAL_ENV set "P=python"
%P% -m pip install -r requirements.txt || goto failed
%P% preview_dell.py
if not errorlevel 1 exit /b 0
:failed
echo Train on the Dell first and check the errors above.
pause
exit /b 1
