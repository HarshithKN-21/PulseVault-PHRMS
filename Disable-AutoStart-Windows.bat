@echo off
title PulseVault PHRMS - Disable Auto-Start
setlocal EnableExtensions

echo.
echo =========================================
echo   Disable Auto-Start on Windows Restart
echo =========================================
echo.

set "STARTUP_LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\PulseVault PHRMS.lnk"
if exist "%STARTUP_LNK%" (
  del /f /q "%STARTUP_LNK%"
  echo [OK] Removed PulseVault PHRMS from Windows Startup.
) else (
  echo [*] Auto-start was already disabled.
)

echo.
pause
exit /b 0
