# [ext:webui] Puts the webui release together, laid out as the Anomaly folder it is copied over:
#   bin\AnomalyDX8|9|10|11[AVX].exe   the exes built with /p:EnableWebUI=true
#   bin\cef\                     the CEF runtime with webui_helper.exe and the CEF licenses
#   gamedata\                    the files of mods\webui only, loose
#   webui\                       README, licenses, webui_files.txt (every file of the release, to remove it by)
# What is NOT in it: the gamedata\ of the original repository (Modded Exes; players install that from its authors),
# mods\webui_demo (the debug keys and the demos), the tools, tests and examples of the kit.
# The script stops when a file of the original repository gets in, by its path or by its content.
#
#   powershell -ExecutionPolicy Bypass -File tools\pack_webui.ps1 -Version 0.1.0-beta [-Bin <folder with the exes>]
#              [-Exes AnomalyDX11] [-OutDir <path>] [-Zip]
param(
    [string]$Version = "dev",
    [string]$Bin = "",
    [string[]]$Exes = @("AnomalyDX8", "AnomalyDX9", "AnomalyDX10", "AnomalyDX11", "AnomalyDX8AVX", "AnomalyDX9AVX", "AnomalyDX10AVX", "AnomalyDX11AVX"),
    [string]$OutDir = "",
    [switch]$Zip
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $Bin) { $Bin = Join-Path $root "_build\_game\bin_dbg" }
if (-not $OutDir) { $OutDir = Join-Path $root "_build\release" }
$name  = "anomaly_webui_$Version"
$stage = Join-Path $OutDir $name

$missing = $Exes | Where-Object { -not (Test-Path (Join-Path $Bin "$_.exe")) }
if ($missing) { throw "Not built: $($missing -join ', ') in $Bin" }

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $stage "bin"), (Join-Path $stage "webui") | Out-Null

# the exes; the PDBs stay out of the archive, kept beside it: without them a crash of a player can not be read
$pdb = Join-Path $OutDir "$name.pdb"
New-Item -ItemType Directory -Force $pdb | Out-Null
foreach ($e in $Exes) {
    Copy-Item (Join-Path $Bin "$e.exe") (Join-Path $stage "bin")
    if (Test-Path (Join-Path $Bin "$e.pdb")) { Copy-Item (Join-Path $Bin "$e.pdb") $pdb }
}

# the runtime of CEF, as deploy_webui_cef.ps1 puts it into a game
Set-Content (Join-Path $stage "fsgame.ltx") "" # what that script knows a game folder by
try { & (Join-Path $PSScriptRoot "deploy_webui_cef.ps1") -GameDir $stage | Out-Null } finally { Remove-Item (Join-Path $stage "fsgame.ltx") }
foreach ($f in "LICENSE.txt", "CREDITS.html") { Copy-Item (Join-Path $root "src\3rd party\cef\$f") (Join-Path $stage "bin\cef") }

# the compiler writes the full paths of the sources and of the PDB into the binaries (__FILE__), the name of the user of
# this PC in them: only the part inside the repository stays (the strings end earlier, nothing in the file moves)
$raw  = [Text.Encoding]::GetEncoding(28591) # a byte is a character
$cut  = [regex]::new([regex]::Escape($root) + '\\([^\x00]*)', 'IgnoreCase')
$tail = [Text.RegularExpressions.MatchEvaluator] { param($m) $m.Groups[1].Value + ("`0" * ($m.Length - $m.Groups[1].Length)) }
foreach ($f in @($Exes | ForEach-Object { "bin\$_.exe" }) + "bin\cef\webui_helper.exe") {
    $file = Join-Path $stage $f
    $was  = $raw.GetString([IO.File]::ReadAllBytes($file))
    $now  = $cut.Replace($was, $tail)
    if ($now.Length -ne $was.Length) { throw "$f changed its size" }
    if ($now.IndexOf($env:USERPROFILE, [StringComparison]::OrdinalIgnoreCase) -ge 0) { throw "$f still has paths of $env:USERPROFILE" }
    [IO.File]::WriteAllBytes($file, $raw.GetBytes($now))
}

# the files of the mod
$mod  = Join-Path $root "mods\webui\gamedata"
$skip = @("webui\kit\tools\*", "webui\kit\examples\*", "webui\kit\showcase.*", "webui\addons\*\tests\*", "*.md", "*__pycache__*")
Get-ChildItem $mod -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($mod.Length + 1)
    foreach ($s in $skip) { if ($rel -like $s) { return } }
    $to = Join-Path $stage "gamedata\$rel"
    New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
    Copy-Item $_.FullName $to
}

# nothing of the original repository: its gamedata\ by the path and by the content (git has it even if the folder is gone)
$paths = @{}; $blobs = @{}
foreach ($l in (& git -C $root ls-tree -r HEAD gamedata)) {
    if ($l -match '^\d+ blob ([0-9a-f]+)\t(.+)$') { $paths[$Matches[2].ToLower()] = 1; $blobs[$Matches[1]] = $Matches[2] }
}
if ($paths.Count -eq 0) { throw "git has no gamedata\ of the original repository to compare with" }
$ours  = @(Get-ChildItem (Join-Path $stage "gamedata") -Recurse -File)
$rels  = @($ours | ForEach-Object { $_.FullName.Substring($stage.Length + 1).Replace('\', '/') })
$list  = Join-Path $env:TEMP "webui_pack_$PID.txt"
[IO.File]::WriteAllLines($list, [string[]]@($ours | ForEach-Object { $_.FullName.Replace('\', '/') }))
# as they are, and as git would store them (the ends of the lines)
$sums  = @(cmd /c "git -C `"$root`" hash-object --no-filters --stdin-paths < `"$list`"")
$sums2 = @(cmd /c "git -C `"$root`" -c core.autocrlf=input -c core.safecrlf=false hash-object --stdin-paths < `"$list`"")
Remove-Item $list
if ($sums.Count -ne $ours.Count -or $sums2.Count -ne $ours.Count) { throw "git hash-object: $($sums.Count), $($sums2.Count) of $($ours.Count)" }
$alien = @()
for ($i = 0; $i -lt $ours.Count; $i++) {
    if ($paths.ContainsKey($rels[$i].ToLower())) { $alien += "$($rels[$i]) (the path of the original)" }
    elseif ($ours[$i].Length -gt 0) {
        $same = $blobs[$sums[$i]]; if (-not $same) { $same = $blobs[$sums2[$i]] }
        if ($same) { $alien += "$($rels[$i]) (the same as $same)" }
    }
    if ($rels[$i] -match 'webui_demo|bench_json|/labs/|/demo/') { $alien += "$($rels[$i]) (a demo)" }
}
if ($alien) { throw "These may not be in the release:`n  $($alien -join "`n  ")" }
Write-Host "gamedata: $($ours.Count) files, none of the $($paths.Count) files of the original repository"

# the papers
$doc = Join-Path $root "docs\webui\release"
Get-ChildItem $doc -File | ForEach-Object {
    (Get-Content $_.FullName -Raw -Encoding UTF8).Replace("{VERSION}", $Version) | Set-Content (Join-Path $stage "webui\$($_.Name)") -Encoding utf8 -NoNewline
}
Copy-Item (Join-Path $root "License.txt") (Join-Path $stage "webui\License_GSC.txt")
foreach ($f in "LICENSE", "NOTICE.md") {
    $from = Join-Path $root $f
    if (-not (Test-Path $from)) { $from = Join-Path $root "docs\webui\repo\$f" }
    if (-not (Test-Path $from)) { throw "No $f" }
    Copy-Item $from (Join-Path $stage "webui\$(if ($f -eq 'LICENSE') { 'LICENSE_GPLv3.txt' } else { $f })")
}
$all = Get-ChildItem $stage -Recurse -File | ForEach-Object { $_.FullName.Substring($stage.Length + 1) } | Sort-Object
$all + "webui\webui_files.txt" | Set-Content (Join-Path $stage "webui\webui_files.txt") -Encoding utf8
$mb = (Get-ChildItem $stage -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
Write-Host ("{0}: {1} files, {2:N0} MB" -f $stage, ($all.Count + 1), $mb)

if ($Zip) {
    $7z = "C:\Program Files\7-Zip\7z.exe"
    if (-not (Test-Path $7z)) { throw "No 7-Zip" }
    $arc = Join-Path $OutDir "$name.7z"
    if (Test-Path $arc) { Remove-Item $arc }
    & $7z a -t7z -mx=7 -mmt=4 -bso0 -bsp0 $arc "$stage\*"
    if ($LASTEXITCODE) { throw "7z: $LASTEXITCODE" }
    Write-Host ("{0}: {1:N0} MB, MD5 {2}" -f $arc, ((Get-Item $arc).Length / 1MB), (Get-FileHash $arc -Algorithm MD5).Hash)
}
