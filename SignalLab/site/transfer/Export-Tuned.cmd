@echo off
setlocal
cd /d "%~dp0"
set "PYEXE=%LOCALAPPDATA%\SignalLab\surface-py313\Scripts\python.exe"
if not exist "%PYEXE%" (
  echo The Signal Lab Surface environment is missing. Use your original Surface account.
  pause
  exit /b 1
)
echo Preparing your tuned classifiers for private mobile use.
echo This works offline. Choose the resulting file in the private site to upload.
"%PYEXE%" -u "%~dp0export_lab.py"
if errorlevel 1 (
 echo Export stopped. Keep this error visible for troubleshooting.
 pause
 exit /b 1
)
start "" "https://signal-lab-neurons.hillybeach512.chatgpt.site/#manage"
pause
