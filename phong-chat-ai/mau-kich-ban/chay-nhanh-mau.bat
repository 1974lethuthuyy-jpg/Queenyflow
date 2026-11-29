@echo off
chcp 65001 >nul
rem Chay nhanh mo phong "Ba AI cung nuoi server" trong Phong chat AI.
rem File nay chi MO APP kem tham so; moi lenh trong mo phong deu la gia lap. Sua duoc bang Notepad.
setlocal DisableDelayedExpansion
set "APP="
for %%A in ("%~dp0Phong chat AI.exe" "%~dp0..\Phong chat AI.exe" "%LOCALAPPDATA%\Programs\Phong chat AI\Phong chat AI.exe") do if not defined APP if exist "%%~A" set "APP=%%~A"
if not defined APP (
  echo Khong tim thay "Phong chat AI.exe" canh file nay hoac o thu muc cha.
  echo Hay chep file .bat vao thu muc co app, hoac mo no bang Notepad va sua dong start cho dung duong dan app.
  pause
  exit /b 1
)
start "" "%APP%" --mo-phong="%~dp0ba-ai-nuoi-server.kichban.json" --chay
