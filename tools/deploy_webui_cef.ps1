# [ext:webui] Puts the CEF runtime of the web views into <game>\bin\cef\: libcef.dll and the DLLs and data next to it
# (src\3rd party\cef\Release, \Resources) and webui_helper.exe (tools\build_webui_cef.ps1 builds it).
# The exe and the mod files go with deploy.ps1 as usual (an exe built with /p:EnableWebUI=true).
#
#   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 [-GameDir <path>] [-Remove]
# -Remove: takes <game>\bin\cef\ away (the webui exe then runs with webui.available() false).
param(
    [string]$GameDir = "F:\Anomaly-1.5.3-Full.2",
    [switch]$Remove
)
$ErrorActionPreference = "Stop"

$root   = Resolve-Path (Join-Path $PSScriptRoot "..")
$cef    = Join-Path $root "src\3rd party\cef"
$helper = Join-Path $root "_build\cef\Release\webui_helper.exe"
$dest   = Join-Path $GameDir "bin\cef"

if (-not (Test-Path (Join-Path $GameDir "fsgame.ltx"))) { throw "fsgame.ltx not found in '$GameDir'" }

if ($Remove) {
    if (Test-Path $dest) { Remove-Item $dest -Recurse -Force; Write-Host "Removed $dest" }
    else { Write-Host "Nothing in $dest" }
    return
}

if (-not (Test-Path (Join-Path $cef "Release\libcef.dll"))) { throw "No CEF in '$cef' (see VERSION.txt there)" }
if (-not (Test-Path $helper)) { throw "No webui_helper.exe: run tools\build_webui_cef.ps1 first" }

New-Item -ItemType Directory -Force $dest | Out-Null

# the runtime: not the import lib, not the bootstrap exes (they are for the sandbox, which the game does not use)
# only the files that differ (size or time): copying ~400 MB each time leaves a cold file cache and new files for the
# antivirus to scan, and the next start of CEF takes seconds more
$copied = 0
function Copy-IfChanged([System.IO.FileInfo]$from, [string]$to) {
    $t = Get-Item $to -ErrorAction SilentlyContinue
    if ($t -and $t.Length -eq $from.Length -and $t.LastWriteTimeUtc -eq $from.LastWriteTimeUtc) { return }
    New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
    Copy-Item $from.FullName -Destination $to -Force
    $script:copied++
}
Get-ChildItem (Join-Path $cef "Release") -File |
    Where-Object { $_.Extension -notin @('.lib') -and $_.Name -notlike 'bootstrap*' } |
    ForEach-Object { Copy-IfChanged $_ (Join-Path $dest $_.Name) }
$res = Join-Path $cef "Resources"
Get-ChildItem $res -Recurse -File | ForEach-Object { Copy-IfChanged $_ (Join-Path $dest $_.FullName.Substring($res.Length + 1)) }
Copy-IfChanged (Get-Item $helper) (Join-Path $dest "webui_helper.exe")
Write-Host "$copied file(s) copied"

$mb = [math]::Round(((Get-ChildItem $dest -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "CEF runtime in $dest ($mb MB)"
