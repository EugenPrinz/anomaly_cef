# [ext:webui] builds libcef_dll_wrapper.lib (for xrEngine) and webui_helper.exe (for bin\cef\ of the game) with CMake.
# Needed once, and again after a change of src\xrGame\ext\webui\helper\ or another CEF in src\3rd party\cef\.
#   powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1 [-Clean]
param([switch]$Clean)
$ErrorActionPreference = 'Stop'

$repo  = Split-Path -Parent $PSScriptRoot
$src   = Join-Path $repo 'src\xrGame\ext\webui\helper'
$build = Join-Path $repo '_build\cef'
$cef   = Join-Path $repo 'src\3rd party\cef'

if (-not (Test-Path (Join-Path $cef 'include\cef_app.h'))) {
	throw "No CEF in $cef - unpack the windows64 minimal build of CEF there (see VERSION.txt)"
}

$cmake = (Get-Command cmake -ErrorAction SilentlyContinue).Source
if (-not $cmake) {
	$cmake = 'C:\Program Files\Microsoft Visual Studio\2022\Community\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe'
}
if (-not (Test-Path $cmake)) { throw "No cmake.exe: install it or the CMake component of Visual Studio" }

if ($Clean -and (Test-Path $build)) { Remove-Item -Recurse -Force $build }
New-Item -ItemType Directory -Force $build | Out-Null

& $cmake -S $src -B $build -G 'Visual Studio 17 2022' -A x64
if ($LASTEXITCODE -ne 0) { throw "cmake configure failed ($LASTEXITCODE)" }

& $cmake --build $build --config Release --target libcef_dll_wrapper webui_helper -- /m /nologo /v:minimal
if ($LASTEXITCODE -ne 0) { throw "cmake build failed ($LASTEXITCODE)" }

$lib    = Join-Path $build 'libcef_dll_wrapper\Release\libcef_dll_wrapper.lib'
$helper = Join-Path $build 'Release\webui_helper.exe'
foreach ($f in @($lib, $helper)) { if (-not (Test-Path $f)) { throw "Not built: $f" } }
Write-Host "OK"
Write-Host "  $lib"
Write-Host "  $helper"
