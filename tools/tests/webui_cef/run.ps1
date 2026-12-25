# run.ps1 -Root <folder for the copies> -Cases cold,... : each cold run on a fresh copy of bin\cef written past the cache (robocopy /J)
param([string]$Root, [string]$Prep = 'none', [string]$Profile = 'new', [int]$N = 1, [switch]$Warm, [string[]]$Sw = @(), [string]$Label = '')
$bench = Join-Path $PSScriptRoot '..\..\..\_build\cef_bench\build2\Release\cef_bench.exe'
$srcCef = 'F:\Anomaly-1.5.3-Full.2\bin\cef'
New-Item -ItemType Directory -Force $Root | Out-Null
for ($i = 0; $i -lt $N; $i++) {
	$id = [guid]::NewGuid().ToString('N').Substring(0,6)
	$dir = Join-Path $Root "c_$id\cef"
	robocopy $srcCef $dir /E /J /NFL /NDL /NJH /NJS /NP | Out-Null
	$prof = Join-Path $Root "c_$id\profile"
	if ($Profile -eq 'game') { robocopy 'F:\Anomaly-1.5.3-Full.2\webui_cache' $prof /E /J /NFL /NDL /NJH /NJS /NP | Out-Null }
	Start-Sleep -Seconds 4
	$a = @($dir, $prof, "prep=$Prep") + ($Sw | ForEach-Object { "sw=$_" })
	"$Label cold prep=$Prep profile=$Profile :: " + (& $bench @a)
	if ($Warm) { Start-Sleep -Seconds 2; "$Label warm prep=none profile=used :: " + (& $bench $dir $prof "prep=none" @($Sw | ForEach-Object { "sw=$_" })) }
	Remove-Item -Recurse -Force (Join-Path $Root "c_$id") -ErrorAction SilentlyContinue
}
