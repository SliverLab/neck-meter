@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel%==0 (
  echo 正在启动 neck-meter...
  start "neck-meter server" cmd /k "node scripts\serve.mjs"
  timeout /t 2 >nul
  start "" http://127.0.0.1:5173/
  exit
)

where python >nul 2>nul
if %errorlevel%==0 (
  echo 正在用 Python 启动 neck-meter...
  start "neck-meter server" cmd /k "python -m http.server 5173 --directory dist"
  timeout /t 2 >nul
  start "" http://127.0.0.1:5173/
  exit
)

echo.
echo 没有找到 Node.js 或 Python。
echo 请先安装 Node.js LTS：https://nodejs.org/
echo 安装后重新双击 start.bat。
echo.
pause
