@echo off
title PulseVault PHRMS - Local Server
setlocal EnableExtensions

cd /d "%~dp0"

echo.
echo =========================================
echo   PulseVault PHRMS - Windows Launcher
echo =========================================
echo.

REM Block running directly inside an unextracted ZIP preview
echo "%~dp0" | findstr /i "\.zip\\" >nul
if not errorlevel 1 goto EXTRACT_FIRST
echo "%~dp0" | findstr /i "\\Temp\\Temp" >nul
if not errorlevel 1 goto EXTRACT_FIRST

REM Gentle tip if extracted inside OneDrive
echo "%~dp0" | findstr /i "\\OneDrive\\" >nul
if not errorlevel 1 echo [Tip] Moving this folder to C:\PulseVault-PHRMS avoids OneDrive file locking.

REM If PulseVault is already running on localhost:3000, open browser and exit
where curl.exe >nul 2>nul
if errorlevel 1 goto FIND_NODE
curl.exe -fsS --max-time 2 http://127.0.0.1:3000/api/system/status >nul 2>nul
if not errorlevel 1 goto ALREADY_RUNNING

:FIND_NODE
set "NODE_EXE="
for /f "delims=" %%i in ('where node.exe 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%i"
call :CHECK_NODE "%ProgramFiles%\nodejs\node.exe"
call :CHECK_NODE "%ProgramFiles(x86)%\nodejs\node.exe"
call :CHECK_NODE "%LOCALAPPDATA%\Programs\nodejs\node.exe"
if defined NVM_SYMLINK call :CHECK_NODE "%NVM_SYMLINK%\node.exe"
if not defined NODE_EXE goto NONODE

set "NODE_DIR="
for %%i in ("%NODE_EXE%") do set "NODE_DIR=%%~dpi"

REM Check if packages are already installed
if exist "node_modules\tsx\dist\cli.mjs" goto RUN

:FIND_NPM
set "NPM_CLI_JS="
call :CHECK_NPM "%NODE_DIR%node_modules\npm\bin\npm-cli.js"
call :CHECK_NPM "%ProgramFiles%\nodejs\node_modules\npm\bin\npm-cli.js"
call :CHECK_NPM "%ProgramFiles(x86)%\nodejs\node_modules\npm\bin\npm-cli.js"
call :CHECK_NPM "%LOCALAPPDATA%\Programs\nodejs\node_modules\npm\bin\npm-cli.js"
call :CHECK_NPM "%APPDATA%\npm\node_modules\npm\bin\npm-cli.js"
if not defined NPM_CLI_JS goto NONPM

:INSTALL
echo [*] Using Node: "%NODE_EXE%"
echo [*] First-time setup: installing packages. Please wait 1-2 minutes...
echo.
"%NODE_EXE%" "%NPM_CLI_JS%" install --no-audit --no-fund
if errorlevel 1 goto INSTALL_RETRY
echo.
echo [*] Setup complete!
echo.
goto VERIFY_TSX

:INSTALL_RETRY
echo.
echo [*] Retrying package setup with legacy compatibility mode...
echo.
"%NODE_EXE%" "%NPM_CLI_JS%" install --no-audit --no-fund --legacy-peer-deps
if errorlevel 1 goto FAIL
echo.
echo [*] Setup complete!
echo.

:VERIFY_TSX
if not exist "node_modules\tsx\dist\cli.mjs" goto FAIL

:RUN
REM Bind strictly to localhost to avoid Windows Firewall prompts
set "HOST=127.0.0.1"
set "PORT=3000"

echo [*] Starting PulseVault at http://localhost:3000
echo [*] Your browser will open automatically as soon as it is ready.
echo [*] Keep this window open while using PulseVault.
echo.

REM Open browser only after localhost:3000/api/system/status responds HTTP 200
start "" powershell.exe -NoProfile -WindowStyle Hidden -Command "$url='http://127.0.0.1:3000/api/system/status'; for($i=0; $i -lt 180; $i++){ try { $r = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2; if($r.StatusCode -eq 200){ Start-Process 'http://localhost:3000'; break } } catch {}; Start-Sleep -Milliseconds 500 }"

"%NODE_EXE%" "node_modules\tsx\dist\cli.mjs" server.ts
if errorlevel 1 goto FAIL
goto END

:CHECK_NODE
if not defined NODE_EXE if exist "%~1" set "NODE_EXE=%~1"
exit /b 0

:CHECK_NPM
if not defined NPM_CLI_JS if exist "%~1" set "NPM_CLI_JS=%~1"
exit /b 0

:ALREADY_RUNNING
echo [*] PulseVault is already running at http://localhost:3000
echo [*] Opening your browser now...
start "" "http://localhost:3000"
exit /b 0

:EXTRACT_FIRST
echo [!] Please extract the ZIP file first before running start.bat.
echo.
echo     1. Right-click PulseVault-PHRMS.zip
echo     2. Click "Extract All..." and choose C:\PulseVault-PHRMS
echo     3. Open the extracted folder and double-click start.bat
echo.
pause
exit /b 1

:NONODE
echo [!] Node.js was not found on this laptop.
echo.
echo     1. Download and install Node.js LTS from https://nodejs.org
echo     2. Restart your laptop once after installing
echo     3. Double-click start.bat again
echo.
pause
exit /b 1

:NONPM
echo [!] Node.js was found, but npm-cli.js could not be located.
echo     Node path: "%NODE_EXE%"
echo.
echo     Please reinstall Node.js LTS from https://nodejs.org and leave
echo     "npm package manager" and "Add to PATH" checked.
echo.
pause
exit /b 1

:FAIL
echo.
echo [!] PulseVault stopped with an error. Read the message above for details.
echo     Tip: If your folder is inside OneDrive, move it to C:\PulseVault-PHRMS
echo     and double-click start.bat again.
echo.
pause
exit /b 1

:END
pause
