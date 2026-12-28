#requires -Version 5.1
$ErrorActionPreference = "Stop"

# 仅做语法解析自检，不执行安装/卸载。
foreach ($f in @('install.ps1','uninstall.ps1','sync.ps1')) {
    $p = Join-Path $PSScriptRoot $f
    $tokens = $null; $errors = $null
    [System.Management.Automation.Language.Parser]::ParseFile($p, [ref]$tokens, [ref]$errors) | Out-Null
    if ($errors.Count -gt 0) { throw "$f 语法错误：$($errors[0].Message)" }
    Write-Host "$f syntax OK"
}
