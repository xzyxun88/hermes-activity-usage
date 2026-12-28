#requires -Version 5.1
param([string]$HermesHome = "", [switch]$NoEnable)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$src = Join-Path $root '源文件'
$id = 'h00-activity-usage'
if (-not $HermesHome) { $HermesHome = Join-Path $env:LOCALAPPDATA 'hermes' }
if (-not (Test-Path (Join-Path $HermesHome 'config.yaml'))) { throw "未找到 Hermes：$HermesHome。请用 -HermesHome 指定数据目录。" }
if (-not (Test-Path (Join-Path $src '桌面\plugin.js'))) { throw '源文件不完整：缺少 源文件\桌面\plugin.js' }
if (-not (Test-Path (Join-Path $src '后端\dashboard\plugin_api.py'))) { throw '源文件不完整：缺少后端。' }

function Copy-Clean([string]$from, [string]$to) {
    if (Test-Path $to) { Remove-Item -Recurse -Force $to }
    New-Item -ItemType Directory -Force -Path $to | Out-Null
    Copy-Item -Recurse -Force (Join-Path $from '*') $to
}
Write-Host "安装位置：$HermesHome"
$desktopDest = Join-Path $HermesHome "desktop-plugins\$id"
Copy-Clean (Join-Path $src '桌面') $desktopDest
Copy-Clean (Join-Path $src '后端') (Join-Path $HermesHome "plugins\$id")

$profiles = @()
$profRoot = Join-Path $HermesHome 'profiles'
if (Test-Path $profRoot) {
    $profiles = @(Get-ChildItem $profRoot -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'config.yaml') })
}
foreach ($p in $profiles) {
    Copy-Clean (Join-Path $src '后端') (Join-Path $p.FullName "plugins\$id")
}

if (-not $NoEnable) {
    $cli = Get-Command hermes -ErrorAction SilentlyContinue
    if (-not $cli) { throw '插件文件已复制，但找不到 hermes 命令，未能启用后台。请打开 Hermes 后重试，或手动启用 h00-activity-usage。' }
    & hermes plugins enable $id --no-allow-tool-override | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '默认档案启用后台失败。' }
    foreach ($p in $profiles) {
        & hermes -p $p.Name plugins enable $id --no-allow-tool-override | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "档案 $($p.Name) 启用后台失败。" }
    }
}
Write-Host '安装完成。'
Write-Host '请完全退出并重开 Hermes 一次，右侧栏应出现「00活动与用量」；已打开的窗口也可 Ctrl+K → Reload desktop plugins。'
Write-Host '原有对话、活动、Token 与密钥均未被改动。'
