# Forge Gate · Windows / 服务器安装
#
# 用法：
#   .\install-windows.ps1 -StDir "D:\SillyTavern"
#   .\install-windows.ps1 -StDir "D:\SillyTavern" -Src "F:\MyClaudeCode\MySillyTavernCard\Extension\forge-gate"

param(
    [Parameter(Mandatory = $true)][string]$StDir,
    [string]$Src = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'
$name = 'forge-gate'

Write-Host "== Forge Gate 安装 ==" -ForegroundColor Cyan
Write-Host "SillyTavern: $StDir"
Write-Host "源:          $Src"

$thirdParty = Join-Path $StDir 'public\scripts\extensions\third-party'
if (-not (Test-Path $thirdParty)) {
    throw "找不到 $thirdParty —— 请确认 SillyTavern 路径"
}

$srcDir = $Src
if (-not (Test-Path (Join-Path $srcDir 'manifest.json'))) {
    $nested = Join-Path $Src $name
    if (Test-Path (Join-Path $nested 'manifest.json')) {
        $srcDir = $nested
    } else {
        throw "源目录里没有 manifest.json"
    }
}

$dest = Join-Path $thirdParty $name
if (Test-Path $dest) {
    $bak = "$dest.bak.$(Get-Date -Format 'yyyyMMddHHmmss')"
    Write-Host "  备份旧版本 -> $(Split-Path $bak -Leaf)" -ForegroundColor Yellow
    Move-Item $dest $bak
}

New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item -Path (Join-Path $srcDir '*') -Destination $dest -Recurse -Force
foreach ($junk in @('tests', 'install-termux.sh', 'install-windows.ps1')) {
    $p = Join-Path $dest $junk
    if (Test-Path $p) { Remove-Item $p -Recurse -Force }
}

Write-Host "✓ 已安装到 $dest" -ForegroundColor Green
Get-ChildItem $dest | Select-Object Name, Length | Format-Table -AutoSize

Write-Host ""
Write-Host "最后一步：重启 SillyTavern 进程（关掉命令行窗口重开，或 Ctrl+C 后 node server.js）" -ForegroundColor Yellow
Write-Host "重启后：左侧「扩展」图标 → Forge Gate · 反AI味门禁 → 启用"
