# 安装 CodeGate 的仓库本地钩子（写入 .git/hooks，不改全局 signoff dispatcher）。
# 用法：powershell -ExecutionPolicy Bypass -File tools\install-hooks.ps1 [-Check]
param([switch]$Check)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo
if (-not (Test-Path '.git')) { throw "not a git repo: $repo" }
$hooks = Join-Path $repo '.git\hooks'
New-Item -ItemType Directory -Force -Path $hooks | Out-Null
$pre = "#!/bin/sh`ncd `"`$(git rev-parse --show-toplevel)`" || exit 1`nnode tools/codegate-check.mjs --stage pre-commit --dir . || exit `$?`nexit 0`n"
$msg = "#!/bin/sh`ncd `"`$(git rev-parse --show-toplevel)`" || exit 1`nnode tools/codegate-check.mjs --stage commit-msg --msg-file `"`$1`" --dir . || exit `$?`nexit 0`n"
$targets = @{ 'pre-commit' = $pre; 'commit-msg' = $msg }
foreach ($name in $targets.Keys) {
  $file = Join-Path $hooks $name
  if ($Check) {
    if (-not (Test-Path $file)) { Write-Host "MISSING $name"; exit 1 }
    $now = ((Get-Content $file -Raw) -replace "`r`n", "`n").Trim()
    if ($now -ne $targets[$name].Trim()) { Write-Host "STALE $name"; exit 1 }
    Write-Host "ok $name"
    continue
  }
  [IO.File]::WriteAllText($file, $targets[$name], (New-Object Text.UTF8Encoding($false)))
  Write-Host "wrote .git/hooks/$name"
}
if (-not $Check) { Write-Host "done" }
