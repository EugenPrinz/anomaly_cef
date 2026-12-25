---
title: Building from source
description: Building the Anomaly engine with the webui module - requirements, Visual Studio 2022, CEF 156, installation and verification.
lead: The webui module is off by default and is enabled by the EnableWebUI build property. Without it, the original xray-monolith engine is built.
---

## Requirements

- 64-bit Windows;
- Visual Studio 2022 with the MSVC v143 toolset and the CMake component;
- S.T.A.L.K.E.R. Anomaly 1.5.3;
- Chromium Embedded Framework (CEF) 156.0.34, the minimal distribution for `windows64`.

The required CEF archive is available at [cef-builds.spotifycdn.com](https://cef-builds.spotifycdn.com/index.html):

| Parameter | Value |
|---|---|
| File name | `cef_binary_156.0.34+g69a489b+chromium-156.0.8078.129_windows64_minimal` |
| SHA-1 | `e349d652bb2762df551f9b67535475ec89947841` |

## Getting the source code

```powershell
git clone --recursive https://github.com/EugenPrinz/anomaly_cef.git
```

## Building

1. Unpack the CEF archive to the `src\3rd party\cef\` folder. The file `src\3rd party\cef\include\cef_app.h` must exist after unpacking.
2. Build the CEF wrapper library and the page process `webui_helper.exe`. The result is placed in `_build\cef\`:

@same 2

3. Build the engine in the DX11 configuration:

@same 3

The `AnomalyDX11.exe` executable and debug symbols are created in the `_build\_game\bin_dbg\` folder.

The `DX8-AVX`, `DX9-AVX`, `DX10-AVX` and `DX11-AVX` configurations produce the executables that the launcher starts with the AVX option on.

The archive for players is assembled by the `tools\pack_webui.ps1` script. It checks that no game files of the original repository and no debug pages are included.

Repeat the second step after changes in `src\xrGame\ext\webui\helper\` and when the CEF version changes.

::: note DirectX versions
Pages work in the DX8, DX9, DX10 and DX11 configurations. Hardware paint modes need DX10 or DX11. 3D model previews are available only in DX11; the other builds show the item icons of the game.
:::

## Installing into the game

Copying the files, the first start and removal are described in [Installation](wiki:install).

The browser profile is created in the `<game>\webui_cache\` folder. Do not move it to `appdata`: the engine scans this folder at startup and crashes when it finds Chromium files.

## Verifying the build

| Method | Result |
|---|---|
| Start with the `-dbg` switch | Enables DevTools (`webui_devtools <view>`) and logging of SDK calls |
| Start with the `-webui_bench` switch | Measures all paint modes in the main menu, writes the results to the log and exits. The game window must stay active |
| `webui_list` command | Lists loaded addons, windows and manifest errors |
| `webui_stats` command | Writes the frame count and latency of each view to the log |
| `webui_bench_json 30` command | Measures data transfer time for 50, 300 and 1000 items |

The game log is written to disk on exit or by the `flush` command. The Chromium log is `appdata\logs\webui_cef.log`.

## Possible build errors

| Message | Cause and solution |
|---|---|
| `error C1902` (program database manager mismatch) | A `mspdbsrv.exe` process of another MSVC version is still running. Close Visual Studio and other builds, run `Stop-Process -Name mspdbsrv -Force` and build again |
| `warning LNK4042` for `lj_vm.obj` | The warning is related to LuaJIT and does not affect the result |
