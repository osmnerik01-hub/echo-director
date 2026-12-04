@echo off
setlocal
cd /d "%~dp0"

if /I "%~1"=="--dev" goto auto
if /I "%~1"=="--source" goto auto
if /I "%~1"=="--live" goto auto
if /I "%~1"=="--vite" goto vite

rem Surum numarasina gore en guncel kabul edilmis release klasorunu sec.
set "APP="
for /f "usebackq delims=" %%D in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\find-latest-release.ps1"`) do set "APP=%%D"

if defined APP (
  echo En guncel release aciliyor. Kaynaktan otomatik paketlemek icin: Start-Echo-Director.cmd --dev
  start "ECHO DIRECTOR" "%APP%\ECHO DIRECTOR.exe"
  exit /b 0
)

:auto
rem Kaynak derlenir, gercek Electron paketi olusturulur ve uygulama acilir. Link kullanilmaz.
echo Kaynak derlenip otomatik paketleniyor. Bu bir kac saniye surebilir.
call node scripts\auto-package.mjs
exit /b %ERRORLEVEL%

:vite
rem Ileri seviye: Vite canli arayuz. Tarayici linki tek basina calismaz; Electron acilir.
echo Vite gelistirme oturumu baslatiliyor. Kapatmak icin CTRL+C.
call npm.cmd run dev:electron
exit /b %ERRORLEVEL%
