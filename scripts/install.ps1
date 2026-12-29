#requires -Version 5.1
param([string]$HermesHome = "", [switch]$NoEnable)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
# Market 标准布局：插件根目录 = 仓库根目录（plugin.yaml / __init__.py / desktop/ / dashboard/）
$id = 'h00-activity-usage'
if (-not $HermesHome) { $HermesHome = Join-Path $env:LOCALAPPDATA 'hermes' }
if (-not (Test-Path (Join-Path $HermesHome 'config.yaml'))) { throw "未找到 Hermes：$HermesHome。请用 -HermesHome 指定数据目录。" }
if (-not (Test-Path (Join-Path $root 'desktop\plugin.js'))) { throw '源码不完整：缺少 desktop\plugin.js' }
if (-not (Test-Path (Join-Path $root 'dashboard\plugin_api.py'))) { throw '源码不完整：缺少 dashboard\plugin_api.py' }

function Copy-Clean([string]$from, [string]$to) {
    if (Test-Path $to) { Remove-Item -Recurse -Force $to }
    New-Item -ItemType Directory -Force -Path $to | Out-Null
    Copy-Item -Recurse -Force (Join-Path $from '*') $to
}
# 只把运行所需的 Python 后端（plugin.yaml、__init__.py、dashboard/）装进 Hermes 插件目录，
# 不复制文档、测试、脚本、备份等仓库文件。
function Copy-Backend([string]$dest) {
    if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item -LiteralPath (Join-Path $root 'plugin.yaml') -Destination (Join-Path $dest 'plugin.yaml') -Force
    Copy-Item -LiteralPath (Join-Path $root '__init__.py') -Destination (Join-Path $dest '__init__.py') -Force
    Copy-Clean (Join-Path $root 'dashboard') (Join-Path $dest 'dashboard')
    # Unified package（Market 标准）：desktop/plugin.js 也随整包放进 plugins/<id>/；
    # 桌面端会把它同步到 desktop-plugins/<id>/。本脚本另做一次原地覆盖以便立即热重载。
    Copy-Clean (Join-Path $root 'desktop') (Join-Path $dest 'desktop')
    $dash = Join-Path $dest 'dashboard'
    Get-ChildItem -LiteralPath $dash -Recurse -Force -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq '__pycache__' } | Remove-Item -Recurse -Force
    Get-ChildItem -LiteralPath $dash -Recurse -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.pyc', '.pyo' } | Remove-Item -Force
}
# 桌面插件：原地覆盖，不删目录。Hermes 桌面端监听 desktop-plugins/<id>/plugin.js，
# 文件原地变化后会自动热重载；删掉整个目录再复制会让监听丢失，只能手动重载。
function Copy-Live([string]$from, [string]$to) {
    if (-not (Test-Path $to)) { New-Item -ItemType Directory -Force -Path $to | Out-Null }
    Get-ChildItem -LiteralPath $from | ForEach-Object {
        $dst = Join-Path $to $_.Name
        if ($_.PSIsContainer) { Copy-Live $_.FullName $dst }
        else { Copy-Item -LiteralPath $_.FullName -Destination $dst -Force }
    }
}
Write-Host "安装位置：$HermesHome"
# 先做语法检查：带语法错误的 plugin.js 一旦写进 desktop-plugins，渲染端会记一次加载失败且不再自动重试（只能手动重载）
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
    & node --check (Join-Path $root 'desktop\plugin.js')
    if ($LASTEXITCODE -ne 0) { throw 'plugin.js 语法检查未通过，已停止：没有覆盖正在运行的插件。' }
    Write-Host '语法检查通过。'
}
$desktopDest = Join-Path $HermesHome "desktop-plugins\$id"
Copy-Live (Join-Path $root 'desktop') $desktopDest
try { (Get-Item (Join-Path $desktopDest 'plugin.js')).LastWriteTime = Get-Date } catch {}
Copy-Backend (Join-Path $HermesHome "plugins\$id")

$profiles = @()
$profRoot = Join-Path $HermesHome 'profiles'
if (Test-Path $profRoot) {
    $profiles = @(Get-ChildItem $profRoot -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'config.yaml') })
}
foreach ($p in $profiles) {
    Copy-Backend (Join-Path $p.FullName "plugins\$id")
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
Write-Host '桌面端「00活动与用量」已原地更新，保存后通常几秒内自动热重载；若没变化，按 Ctrl+K → Reload desktop plugins（无需重启 Hermes）。'
Write-Host '原有对话、活动、Token 与密钥均未被改动。'
