@echo off
chcp 65001 >nul
echo 「00活动与用量」一键更新并同步 GitHub
echo 流程：界面测试 -^> 后端测试 -^> 密钥/路径扫描 -^> 通过才提交并推送
echo 可选：更新并同步.cmd -Tag v1.1.0 ^(打标签、生成发布包并发布到 GitHub Releases^)
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\sync.ps1" %*
if errorlevel 1 (echo. & echo 同步未完成，请看上面的原因；没有通过检查的内容不会上传。 & pause & exit /b 1)
echo.
pause
exit /b 0
