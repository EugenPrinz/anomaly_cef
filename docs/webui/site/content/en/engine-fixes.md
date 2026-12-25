---
title: Engine fixes
description: Bugs of the original S.T.A.L.K.E.R. Anomaly 1.5.3 engine fixed in webui - crashes, a memory leak, script loading, the window and the cursor.
lead: While webui was being developed, several bugs of the original engine unrelated to the web windows were fixed. The fixes also apply when the original interface is in use.
---

The fixes are part of version 0.1.0-beta. The `gamedata` files of the original repository are unchanged. Bugs of webui itself are not listed here.

## Crashes

| Symptom | Cause | Fix | File |
|---|---|---|---|
| A crash from a script that calls `money`, `give_money` or `transfer_money` on a box or another object that is not an inventory owner | The object was checked in the debug build only | A script error is written to the log, `money` returns `0`, no money is transferred | [`script_game_object_inventory_owner.cpp`](repo:src/xrGame/script_game_object_inventory_owner.cpp) |
| A crash from a script that calls `make_item_active` without an item or on an object that is not an inventory owner | The arguments were not checked | A script error is written to the log and the call is skipped | [`script_game_object_inventory_owner.cpp`](repo:src/xrGame/script_game_object_inventory_owner.cpp) |
| A crash with the "bad node" message while memory usage is being counted | Another thread freed memory during the heap walk | The heap is locked during the walk | [`memory_usage.cpp`](repo:src/xrCore/memory_usage.cpp) |
| A crash at startup in windowed mode on a laptop with two video cards | The gamma setup required a monitor that does not belong to that video card | If no monitor is available, gamma is left unchanged and the game continues | [`xr_effgamma.cpp`](repo:src/Layers/xrRender/xr_effgamma.cpp) |

## Memory and loading

| Symptom | Cause | Fix | File |
|---|---|---|---|
| A memory leak when a damaged or unsuitable save is loaded | The unpacked data was not freed when the function returned early | The memory is freed on every return path | [`saved_game_wrapper.cpp`](repo:src/xrGame/saved_game_wrapper.cpp) |
| Extra time spent loading scripts | Regular expressions were rebuilt for every line of every script | Each expression is built once | [`script_storage.cpp`](repo:src/xrServerEntities/script_storage.cpp) |

## Window and cursor

| Symptom | Cause | Fix | File |
|---|---|---|---|
| In windowed mode the game window cannot be moved while the console is open | The console held the mouse | The mouse is released while the console is open | [`XR_IOConsole.cpp`](repo:src/xrEngine/XR_IOConsole.cpp), [`Xr_input.cpp`](repo:src/xrEngine/Xr_input.cpp) |
| The Windows cursor appears over the game after a focus change or a device reset | The cursor visibility counter got out of step with the state of the game | While the game holds the mouse, the system cursor is hidden regardless of the counter | [`Device_wndproc.cpp`](repo:src/xrEngine/Device_wndproc.cpp) |

## Reporting an engine bug

Reports are accepted in [Issues](https://github.com/EugenPrinz/anomaly_cef/issues). Describe the steps, name the video card and the installed mods, and attach the files from `appdata\logs`: the latest `xray_*.log` and the `.mdmp` file if there is one.
