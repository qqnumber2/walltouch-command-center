@echo off
setlocal
set "app=%~dp0"
start "" "%app%WallTouch Command Center.exe"
set "python=%app%resources\voice-runtime\python\python.exe"
set "enhanced=%LOCALAPPDATA%\WallTouch\voice-runtime\assistant-v1\enhanced-v1"
if not exist "%python%" set "python=%LOCALAPPDATA%\WallTouch\voice-runtime\assistant-v1\python\python.exe"
if not exist "%python%" exit /b 0
if exist "%enhanced%\kokoro\READY" if exist "%enhanced%\small.en\READY" exit /b 0
echo WallTouch is starting. The bundled wake listener works while the optional models download.
echo Setting up the local Kokoro voices and Whisper small.en.
"%python%" -B -u "%app%resources\resources\voice\install_enhanced.py" "%enhanced%"
if not errorlevel 1 exit /b 0
echo WallTouch can keep listening. To retry the downloads later, choose Install enhanced voice and recognition in JARVIS.
pause
exit /b 1
