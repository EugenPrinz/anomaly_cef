# The fast build for tests: DX11 with webui, optimized (/O2) but without whole program optimization, into its own
# folder _build\dev. Not for a release: release builds go as before (docs\webui\BUILD.md).
#   powershell -ExecutionPolicy Bypass -File tools\build_dev.ps1            build what changed
#   ... -Check src\xrGame\ext\webui\webui.cpp[,more.cpp]                    compile these files of xrGame only, no link
#   ... -Project xrRender_R4 -Check src\Layers\xrRenderPC_R4\r4_loader.cpp  the same for another project
param(
    [string[]]$Check,
    [string]$Project = "xrGame",
    [string]$Config = "DX11",
    [string]$Out = "_build\dev",
    [switch]$NoWebUI
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$msb  = "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe"
if (-not (Test-Path $msb)) { throw "MSBuild not found: $msb" }
if (-not [IO.Path]::IsPathRooted($Out)) { $Out = Join-Path $root $Out }
New-Item -ItemType Directory -Force $Out | Out-Null

# one build at a time: two sessions in the same folder spoil each other's files
$mutex = New-Object Threading.Mutex($false, "Global\monolith_exp_dev_build")
try { $mine = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $mine = $true }
if (-not $mine) { throw "another dev build is running, try again when it is done" }

$flags = @("/p:Platform=x64", "/p:EnableWebUI=$(if ($NoWebUI) {'false'} else {'true'})",
    "/p:ForceImportBeforeCppTargets=$root\tools\dev_build.targets",
    "/p:xrGameDir=$Out\", "/p:xrIntDir=$Out\obj\", "/p:xrLibDir=$Out\lib\",
    "/m", "/low", "/nologo", "/nr:false", "/v:minimal", "/clp:Summary;ErrorsOnly",
    "/flp:LogFile=$Out\build.log;Verbosity=normal;PerformanceSummary", "/flp1:LogFile=$Out\build.err.log;errorsonly")
# a PDB server of our own: one left by another compiler version gives C1902
$env:_MSPDBSRV_ENDPOINT_ = "monolith_exp_dev"
$log = if ($Check) { "check" } else { "build" }
$flags = $flags -replace "\\build\.", "\$log."
$start = Get-Date
Push-Location $root
try {
    if ($Check) {
        $proj = Get-ChildItem src -Recurse -Filter "$Project.vcxproj" | Where-Object { $_.FullName -notmatch 'vs2022' } | Select-Object -First 1
        if (-not $proj) { throw "no project $Project" }
        $files = ($Check | ForEach-Object { (Resolve-Path $_).Path }) -join "%3B"
        & $msb $proj.FullName "/p:Configuration=Release" "/p:SolutionDir=$root\src\" "/t:ClCompile" "/p:SelectedFiles=$files" @flags
    } else {
        & $msb src\engine-vs2022.sln "/p:Configuration=$Config" "/t:xrEngine" @flags
    }
    $code = $LASTEXITCODE
} finally {
    Pop-Location
    $mutex.ReleaseMutex()
}
$sec = ((Get-Date) - $start).TotalSeconds
if ($code) { Write-Host ("FAILED after {0:N0} s, see {1}\{2}.err.log" -f $sec, $Out, $log); exit 1 }
Write-Host ("ok, {0:N0} s{1}" -f $sec, $(if ($Check) { "" } else { ": $Out\bin_dbg\Anomaly$Config.exe" }))
