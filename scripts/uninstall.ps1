#requires -Version 5.1
param([string]$HermesHome = "")
$ErrorActionPreference = "Stop"
$id = 'h00-activity-usage'
if (-not $HermesHome) { $HermesHome = Join-Path $env:LOCALAPPDATA 'hermes' }
if (-not (Test-Path (Join-Path $HermesHome 'config.yaml'))) { throw "未找到 Hermes：$HermesHome" }
$targets = @($HermesHome)
$profRoot = Join-Path $HermesHome 'profiles'
if (Test-Path $profRoot) { $targets += @(Get-ChildItem $profRoot -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'config.yaml') } | ForEach-Object { $_.FullName }) }
foreach ($t in $targets) {
    $d = Join-Path $t "desktop-plugins\$id"
    if (Test-Path $d) { Remove-Item -Recurse -Force $d }
    $b = Join-Path $t "plugins\$id"
    if (Test-Path $b) { Remove-Item -Recurse -Force $b }
}
$cli = Get-Command hermes -ErrorAction SilentlyContinue
if ($cli) {
    & hermes plugins disable $id | Out-Null
    foreach ($t in $targets | Select-Object -Skip 1) {
        $n = Split-Path $t -Leaf
        & hermes -p $n plugins disable $id | Out-Null
    }
}
Write-Host '已卸载程序副本（桌面插件 + 后台）。活动原始记录、对话、Token 数据与密钥没有被删除。'
Write-Host '若 Hermes 仍显示旧标签，请执行 Reload desktop plugins 或重开窗口。'
