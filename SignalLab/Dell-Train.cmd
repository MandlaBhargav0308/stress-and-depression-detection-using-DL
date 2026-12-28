@echo off
setlocal
cd /d "%~dp0"
set "P=py -3.12"
if defined VIRTUAL_ENV set "P=python"
echo Checking the three fixed splits and the CUDA installation...
%P% train_dell.py check || goto failed
%P% gpu_check.py || goto failed
%P% -m pip install -r dell-requirements.txt || goto failed
%P% gpu_smoke.py || goto failed
%P% -u train_dell.py bilstm || goto failed
%P% -u train_dell.py distilbert --micro 4
if not errorlevel 1 goto success
if not "%errorlevel%"=="42" goto failed
echo Retrying DistilBERT with one sample per step...
%P% -u train_dell.py distilbert --micro 1 || goto failed
:success
echo Done. Copy "%CD%\dell-results.json" to the SignalLab folder on the Surface.
pause
exit /b 0
:failed
echo Training stopped. Read the first error above. Rerun this file after fixing it.
pause
exit /b 1
