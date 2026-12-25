---
title: Engine changes
description: Changes to the S.T.A.L.K.E.R. Anomaly 1.5.3 engine in webui - parallel loading, web pages in the renderer, fixed crashes and other bugs.
lead: This section lists how the webui engine differs from the original: what was added and which bugs were fixed.
---

The changes are part of version 0.1.0-beta. The `gamedata` files of the original repository are unchanged.

## Loading {#loading}

Reading files and part of the data preparation have been moved from the main thread to worker threads. The command `load_parallel 0` restores the previous behaviour from the next load on, `load_parallel 1` enables the new one. The new behaviour is on by default.

| Change | Description |
|---|---|
| Read-ahead | The list of files a level needed is saved. When the level is loaded again, a separate thread reads them in advance |
| Textures | Loaded by worker threads, with files read in the order they lie on the disk. DirectX 11 only |
| `.db` archives | A file in an archive is requested from the disk as a whole, not in small parts |
| Sounds | Sound lengths and parameters are kept in `appdata\sound_info.bin`. A sound file is opened when it plays, not when a character spawns |
| Objects of a save | The models of objects that will appear near the player are read in advance |
| Collision model | With the web loading screen it is built on a separate thread. Triangle materials are taken from a table instead of a search |
| Shaders | Shared include files are read once per load |
| List of saves | Saves are unpacked in the background, and their details appear without stopping the menu |
| Loading screen | The web loading screen keeps updating during long operations. On DirectX 11 it is shown on a separate layer and does not depend on the main thread |

Lines starting with `* [load]` in the log give the duration of the loading stages.

## Graphics and input {#render}

| Change | Description |
|---|---|
| A web page as a texture | The texture `$webui$<view>` holds the frame of a web page. It can be shown in the interface or assigned to a model in the game world. Works on DX8–DX11 |
| Page frame transfer | On DirectX 11 the frame is copied on the video card; on DX8–DX10 only the changed area is uploaded |
| 3D models in the interface | Item models are drawn in the cells of a page with their own camera and lighting. DirectX 11 only |
| Frame queue | The command `rs_frame_latency 0–3` limits the number of frames waiting for the screen. With 0 it is chosen automatically: with v-sync, 1 frame in the menu and 2 in the game. This shortens the delay between a key press and the response. DX10 and DX11 |

## Scripts {#scripts}

| Change | Description |
|---|---|
| The `webui` module | Opening pages, exchanging data, registering windows and addons from Lua. See [Engine Lua API](wiki:lua) |
| Dialogue | The conversation is passed to a web page, and the chosen phrase is returned to the engine |
| PDA | The screen of the PDA in the character's hands can show a web page that receives the mouse and the keyboard |

## Fixed bugs {#fixes}

Only bugs of the original engine are listed. The fixes also apply when the original interface is in use.

### Crashes {#crashes}

| Symptom | Cause | Fix | File |
|---|---|---|---|
| A crash from a script that calls `money`, `give_money` or `transfer_money` on a box or another object that is not an inventory owner | The object was checked in the debug build only | A script error is written to the log, `money` returns `0`, no money is transferred | [`script_game_object_inventory_owner.cpp`](repo:src/xrGame/script_game_object_inventory_owner.cpp) |
| A crash from a script that calls `make_item_active` without an item or on an object that is not an inventory owner | The arguments were not checked | A script error is written to the log and the call is skipped | [`script_game_object_inventory_owner.cpp`](repo:src/xrGame/script_game_object_inventory_owner.cpp) |
| A crash with the "bad node" message while memory usage is being counted | Another thread freed memory during the heap walk | The heap is locked during the walk | [`memory_usage.cpp`](repo:src/xrCore/memory_usage.cpp) |
| A crash at startup in windowed mode on a laptop with two video cards | The gamma setup required a monitor that does not belong to that video card | If no monitor is available, gamma is left unchanged and the game continues | [`xr_effgamma.cpp`](repo:src/Layers/xrRender/xr_effgamma.cpp) |

### Memory and loading {#memory}

| Symptom | Cause | Fix | File |
|---|---|---|---|
| A memory leak when a damaged or unsuitable save is loaded | The unpacked data was not freed when the function returned early | The memory is freed on every return path | [`saved_game_wrapper.cpp`](repo:src/xrGame/saved_game_wrapper.cpp) |
| Extra time spent loading scripts | Regular expressions were rebuilt for every line of every script | Each expression is built once | [`script_storage.cpp`](repo:src/xrServerEntities/script_storage.cpp) |

### Window and cursor {#window}

| Symptom | Cause | Fix | File |
|---|---|---|---|
| In windowed mode the game window cannot be moved while the console is open | The console held the mouse | The mouse is released while the console is open | [`XR_IOConsole.cpp`](repo:src/xrEngine/XR_IOConsole.cpp), [`Xr_input.cpp`](repo:src/xrEngine/Xr_input.cpp) |
| The Windows cursor appears over the game after a focus change or a device reset | The cursor visibility counter got out of step with the state of the game | While the game holds the mouse, the system cursor is hidden regardless of the counter | [`Device_wndproc.cpp`](repo:src/xrEngine/Device_wndproc.cpp) |

## Reporting an engine bug {#report}

Reports are accepted in [Issues](https://github.com/EugenPrinz/anomaly_cef/issues). Describe the steps, name the video card and the installed mods, and attach the files from `appdata\logs`: the latest `xray_*.log` and the `.mdmp` file if there is one.
