# Building and installing webui

[Русский](../BUILD.md) · [Українська](../uk/BUILD.md) · **English**

*Translated from Russian; if they differ, the Russian text is authoritative.*

The `src\xrGame\ext\webui` module (API: its `README.md`; addons: `docs\webui\addon_api.md`) is off by default.
It is turned on with the MSBuild property `EnableWebUI=true`, which applies both to `xrGame` and to linking the exe. Without
it you get the regular xray-monolith engine with no CEF.

## Requirements

- Windows x64, Visual Studio 2022 (MSVC v143) with the CMake component.
- Anomaly 1.5.3.
- CEF **156.0.34** minimal for windows64:
  `cef_binary_156.0.34+g69a489b+chromium-156.0.8078.129_windows64_minimal`
  (sha1 `e349d652bb2762df551f9b67535475ec89947841`) from <https://cef-builds.spotifycdn.com/index.html>.

## Steps

0. After cloning, fetch the submodule (the optick profiler):
   ```powershell
   git submodule update --init
   ```
1. Unpack CEF into `src\3rd party\cef\` (so that `src\3rd party\cef\include\cef_app.h` exists). It is not in git.
2. Build the CEF wrapper (`libcef_dll_wrapper.lib`, /MD) and the page process `webui_helper.exe` into `_build\cef\`:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1
   ```
   Repeat after changes in `src\xrGame\ext\webui\helper\` (the pages' JS bridge `window.webui` lives there) or after
   switching CEF versions.
3. Build the engine (the pages work on DX8–DX11; the `shared`/`gpu` paths need DX10 or DX11, DX8 and DX9 use `cpu`; the studio 3D preview is DX11 only, the others show the icons of the game instead of models):
   ```powershell
   $msb = "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe"
   & $msb src\engine-vs2022.sln /p:Configuration=DX11 /p:Platform=x64 /p:EnableWebUI=true /m /nologo /v:minimal
   ```
   The result is `_build\_game\bin_dbg\AnomalyDX11.exe` (+ `.pdb`).

## Installing into the game

Below, `<игра>` is the game folder.

1. Copy `_build\_game\bin_dbg\AnomalyDX11.exe` to `<игра>\bin\` (better keep a copy of the old exe).
2. Copy the contents of `mods\webui\gamedata\` to `<игра>\gamedata\`.
3. Put the CEF runtime and `webui_helper.exe` into `<игра>\bin\cef\` (about 400 MB):
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 -GameDir "D:\Games\Anomaly"
   ```
   `-Remove` deletes `bin\cef\` (the exe then runs with `webui.available() == false`, and the native interfaces stay in place).

With AVX ticked the launcher starts `AnomalyDX11AVX.exe`. Build it too (`/p:Configuration=DX11-AVX`) or untick AVX. The stock
exes know neither webui nor the fork's shader functions, and crash on `hud_cursor.s` (`attempt to call method 'clamp'`). For
debugging run `bin\AnomalyDX11.exe -dbg` directly.

The browser profile lives in `<игра>\webui_cache\`, **not** under `appdata\`: the engine scans `appdata` at startup and
crashes on Chromium's files. The CEF log is `appdata\logs\webui_cef.log`.

## Verification

- Run with `-dbg`: page DevTools (`webui_devtools <вьюха>`, where `<вьюха>` is a page view), SDK call audit in the log.
- Without a level: run with `-webui_bench`. In the main menu the game runs `demo/bench.html` in every paint mode, writes
  `* webui stats bench [...]` lines to the log and exits (the game window must be in focus).
- In a level: `webui_stats` (frames, per-stage latency), `webui_bench_json 30` (JSON cost for 50/300/1000 items),
  `webui_list`, `webui_paint cpu|shared|gpu`. The game log is written to disk on exit or with the `flush` command.

## Known build issues

- `error C1902` (program database manager mismatch): an `mspdbsrv.exe` from another MSVC version is still running.
  Close other builds and VS, run `Stop-Process -Name mspdbsrv -Force`, and try again.
- `warning LNK4042` for `lj_vm.obj` (LuaJIT) is expected.

## The release archive

`tools\pack_webui.ps1 -Version <version> -Zip` puts the archive for players together in `_build\release\`: the exes, the CEF
runtime with its licenses, the files of `mods\webui`, the list of files to remove the mod by. The script stops if a file of the
original repository's `gamedata\` or a demo from `mods\webui_demo` got into it.
