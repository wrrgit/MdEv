@echo off
setlocal EnableExtensions

rem Sync mobile/web/dist to both native resource directories.
rem Windows batch. ASCII only on purpose (Windows encoding safety).
rem Paths are resolved relative to this script, so it can be run
rem from any working directory.
rem Usage: mobile\scripts\sync-web.bat

set "SCRIPT_DIR=%~dp0"
set "MOBILE_DIR=%SCRIPT_DIR%.."
set "SRC_DIR=%MOBILE_DIR%\web\dist"

if not exist "%SRC_DIR%\" (
  echo Error: "%SRC_DIR%" not found.
  echo Run "npm run build" in mobile\web first.
  exit /b 1
)

call :sync "%MOBILE_DIR%\android\app\src\main\assets"
if errorlevel 1 exit /b 1
call :sync "%MOBILE_DIR%\harmony\entry\src\main\resources\rawfile"
if errorlevel 1 exit /b 1

echo Done.
exit /b 0

:sync
set "TARGET=%~1"
if not exist "%TARGET%\" mkdir "%TARGET%"
if errorlevel 1 goto :sync_fail

rem Keep README.txt while removing all other old H5 files.
set "BACKUP=%TEMP%\mdev_readme_backup_%RANDOM%.txt"
if exist "%TARGET%\README.txt" copy /y "%TARGET%\README.txt" "%BACKUP%" >nul

for /f "delims=" %%F in ('dir /b /a "%TARGET%" 2^>nul') do (
  if /i not "%%F"=="." if /i not "%%F"==".." if /i not "%%F"=="README.txt" (
    if exist "%TARGET%\%%F\" (
      rd /s /q "%TARGET%\%%F"
    ) else (
      del /f /q "%TARGET%\%%F"
    )
  )
)

xcopy /e /y /q /h "%SRC_DIR%\*" "%TARGET%\" >nul
if errorlevel 1 goto :sync_fail

if exist "%BACKUP%" (
  copy /y "%BACKUP%" "%TARGET%\README.txt" >nul
  del /f /q "%BACKUP%"
)

echo Synced: %TARGET%
exit /b 0

:sync_fail
if exist "%BACKUP%" del /f /q "%BACKUP%"
echo Failed to sync: %TARGET%
exit /b 1
