@echo off
title PulseVault PHRMS - Enable Auto-Start
setlocal EnableExtensions

cd /d "%~dp0"

echo.
echo =========================================
echo   Enable Auto-Start on Windows Restart
echo =========================================
echo.

echo "%~dp0" | findstr /i "\.zip\\" >nul
if not errorlevel 1 goto EXTRACT_FIRST
echo "%~dp0" | findstr /i "\\Temp\\Temp" >nul
if not errorlevel 1 goto EXTRACT_FIRST

set "TARGET_BAT=%~dp0start.bat"
set "WORK_DIR=%~dp0"
if "%WORK_DIR:~-1%"=="\" set "WORK_DIR=%WORK_DIR:~0,-1%"

echo [*] Creating Desktop shortcut and Windows Startup shortcut...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$desktop = [Environment]::GetFolderPath('Desktop'); " ^
  "$startup = [Environment]::GetFolderPath('Startup'); " ^
  "$s1 = $ws.CreateShortcut((Join-Path $desktop 'PulseVault PHRMS.lnk')); " ^
  "$s1.TargetPath = $env:TARGET_BAT; " ^
  "$s1.WorkingDirectory = $env:WORK_DIR; " ^
  "$s1.Description = 'Start PulseVault PHRMS on http://localhost:3000'; " ^
  "$s1.Save(); " ^
  "$s2 = $ws.CreateShortcut((Join-Path $startup 'PulseVault PHRMS.lnk')); " ^
  "$s2.TargetPath = $env:TARGET_BAT; " ^
  "$s2.WorkingDirectory = $env:WORK_DIR; " ^
  "$s2.WindowStyle = 7; " ^
  "$s2.Description = 'Auto-start PulseVault PHRMS on http://localhost:3000'; " ^
  "$s2.Save();"

if errorlevel 1 goto FAIL

echo.
echo [OK] Done! From now on:
echo      - PulseVault starts automatically every time Windows restarts.
echo      - A "PulseVault PHRMS" shortcut is also on your Desktop.
echo      - To turn off auto-start later, run Disable-AutoStart-Windows.bat.
echo.
echo [*] Launching PulseVault now...
start "" "%TARGET_BAT%"
pause
exit /b 0

:EXTRACT_FIRST
echo [!] Please extract PulseVault-PHRMS.zip to Desktop or Documents first,
echo     then run Enable-AutoStart-Windows.bat from the extracted folder.
echo.
pause
exit /b 1

:FAIL
echo.
echo [!] Could not create shortcuts automatically. You can still double-click start.bat anytime.
echo.
pause
exit /b 1
