@echo off
chcp 65001 >nul
echo 将卸载「00活动与用量」程序副本；不会删除对话、活动原始记录、Token 数据或密钥。
set /p yes=确定卸载？输入 Y 回车继续：
if /I not "%yes%"=="Y" (echo 已取消。 & pause & exit /b 0)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\uninstall.ps1" %*
if errorlevel 1 (echo. & echo 卸载失败，请看上面的原因。 & pause & exit /b 1)
echo.
pause
exit /b 0
