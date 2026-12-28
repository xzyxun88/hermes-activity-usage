@echo off
chcp 65001 >nul
echo 正在安装「00活动与用量」到本机 Hermes（只复制程序，不改对话、历史与密钥）...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1" %*
if errorlevel 1 (echo. & echo 安装失败，请看上面的原因。 & pause & exit /b 1)
echo.
pause
exit /b 0
