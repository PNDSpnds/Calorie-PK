@echo off
chcp 65001 >nul
setlocal EnableExtensions
title ReliangPK Backend - AI Setup
cd /d "%~dp0"

rem Open the configuration menu (AI provider / API key / model / port / admin contact),
rem then start the backend after saving. All Chinese messages are printed by the Node launcher.
set "NODE_EXE="
if defined NODE22_EXE if exist "%NODE22_EXE%" set "NODE_EXE=%NODE22_EXE%"
if not defined NODE_EXE if defined RELIANG_PK_NODE if exist "%RELIANG_PK_NODE%" set "NODE_EXE=%RELIANG_PK_NODE%"
if not defined NODE_EXE if exist "%~dp0node\node.exe" set "NODE_EXE=%~dp0node\node.exe"
if not defined NODE_EXE if exist "C:\oc-build\node-v22.24.0-win-x64\node.exe" set "NODE_EXE=C:\oc-build\node-v22.24.0-win-x64\node.exe"
if not defined NODE_EXE if exist "%LocalAppData%\Programs\nodejs\node.exe" set "NODE_EXE=%LocalAppData%\Programs\nodejs\node.exe"
if not defined NODE_EXE for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%i"
if not defined NODE_EXE (
  echo.
  echo [ERROR] Node.js 22 not found.
  echo         Install Node 22 LTS from https://nodejs.org and run this file again,
  echo         or set NODE22_EXE to the full path of node.exe.
  echo.
  pause
  exit /b 1
)

"%NODE_EXE%" "%~dp0scripts\start-backend.mjs" --setup %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo [ERROR] Setup exited with code %EXIT_CODE%. Press any key to close...
  pause >nul
)
exit /b %EXIT_CODE%