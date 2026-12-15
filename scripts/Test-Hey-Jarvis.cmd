@echo off
setlocal
set "app=%~dp0"
set "runtime=%app%resources\voice-runtime"
if not exist "%runtime%\python\python.exe" set "runtime=%LOCALAPPDATA%\WallTouch\voice-runtime\assistant-v1"
if not exist "%runtime%\python\python.exe" (
  echo Install the local speech runtime from JARVIS first.
  pause
  exit /b 1
)
echo This checks your wake word three times. Audio stays on this PC and no commands run.
"%runtime%\python\python.exe" -B -u "%app%resources\resources\voice\assistant.py" --runtime "%runtime%" --check-wake
pause
