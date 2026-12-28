#requires -Version 5.1
param([string]$Message = "", [string]$Tag = "")
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
if (-not (Test-Path (Join-Path $root '.git'))) { throw '这里不是 Git 仓库，已停止。' }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw '找不到 git，已停止。' }
if (-not (git remote get-url origin 2>$null)) { throw '尚未配置 GitHub 远端 origin，已停止。' }
$ghCli = Get-Command gh -ErrorAction SilentlyContinue

Write-Host '[1/3] 运行前端界面测试...'
& npm.cmd run test:ui
if ($LASTEXITCODE -ne 0) { throw '前端界面测试失败：未提交、未上传。' }

Write-Host '[2/3] 运行后端测试...'
& node.exe tests/backend/run-backend.mjs
if ($LASTEXITCODE -ne 0) { throw '后端测试失败：未提交、未上传。' }

Write-Host '[3/3] 扫描密钥、个人路径与不应公开的文件...'
& node.exe scripts/secret_scan.mjs
if ($LASTEXITCODE -ne 0) { throw '安全扫描失败：未提交、未上传。' }

if ($Tag -and $Tag -notmatch '^v\d+\.\d+\.\d+$') { throw '标签格式应为 v1.2.3，已停止。' }

$changes = @(git status --porcelain)
if ($changes.Count -eq 0) {
    Write-Host '没有新改动。检查远端是否需要接收已有提交...'
} else {
    git add -A
    if ($LASTEXITCODE -ne 0) { throw 'git add 失败。' }
    if (-not $Message) { $Message = '更新：' + (Get-Date -Format 'yyyy-MM-dd HH:mm') }
    git commit -m $Message
    if ($LASTEXITCODE -ne 0) { throw 'git commit 失败。' }
}
if ($ghCli) {
    & git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin main
} else {
    & git push origin main
}
if ($LASTEXITCODE -ne 0) { throw '推送 GitHub 失败；本地提交已保留，修好网络或登录后重试。' }
if ($Tag) {
    $existing = git tag --list $Tag
    if (-not $existing) {
        git tag -a $Tag -m "Release $Tag"
        if ($LASTEXITCODE -ne 0) { throw '创建版本标签失败。' }
    }
    if ($ghCli) {
        & git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin $Tag
    } else {
        & git push origin $Tag
    }
    if ($LASTEXITCODE -ne 0) { throw '推送版本标签失败。' }

    $dist = Join-Path $root 'dist'
    New-Item -ItemType Directory -Force -Path $dist | Out-Null
    $zip = Join-Path $dist "h00-activity-usage-$Tag.zip"
    if (Test-Path $zip) { Remove-Item -Force $zip }
    git archive --format=zip "--prefix=h00-activity-usage-$Tag/" -o $zip $Tag
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $zip)) { throw '生成发布 zip 失败。' }
    Write-Host "发布包已生成：$zip"

    if (-not $ghCli) {
        Write-Host '未找到 GitHub CLI（gh），发布包只保存在本机 dist 目录；安装并登录 gh 后可手动上传。'
    } else {
        cmd.exe /c "gh release view $Tag >nul 2>&1"
        if ($LASTEXITCODE -eq 0) {
            & gh release upload $Tag $zip --clobber
            if ($LASTEXITCODE -ne 0) { throw "上传发布包到已有 Release $Tag 失败；zip 在 $zip。" }
        } else {
            & gh release create $Tag $zip --title "00活动与用量 $Tag" --generate-notes
            if ($LASTEXITCODE -ne 0) { throw "创建 GitHub Release $Tag 失败；zip 在 $zip。" }
        }
        Write-Host "GitHub Releases 已发布：$Tag"
    }
}
$hash = (git rev-parse --short HEAD)
$remote = (git remote get-url origin)
Write-Host ''
Write-Host "同步完成：$Message"
Write-Host "版本：$hash  远端：$remote"
Write-Host 'GitHub 仓库主页已更新；需要发布包时用 -Tag vX.Y.Z。'
