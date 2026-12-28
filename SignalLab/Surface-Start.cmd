@echo off
setlocal
cd /d "%~dp0"
set "P=py"
if defined VIRTUAL_ENV set "P=python"
%P% -m pip install -r requirements.txt || goto failed
%P% study.py || goto failed
%P% launch.py --open
if not errorlevel 1 exit /b 0
:failed
echo Check the error above. Use the Python environment that trained the SVM.
pause
exit /b 1
