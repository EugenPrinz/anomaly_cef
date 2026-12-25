---
title: Installation
description: Installing webui in S.T.A.L.K.E.R. Anomaly 1.5.3, the first start, switching between web windows and the original interface, removal.
lead: Requires S.T.A.L.K.E.R. Anomaly 1.5.3, 64-bit Windows and the Modded Exes. DirectX 11 is recommended. The files take about 400 MB.
---

::: warn Open beta
This is an experiment, not a finished mod. The final version is still far away: expect bugs, unfinished windows and changes that break old addons and settings. Back up your saves before installing.

The archive is published on [ModDB](https://www.moddb.com/mods/stalker-anomaly/addons) and on the [GitHub releases](https://github.com/EugenPrinz/anomaly_cef/releases) page. Archives with webui on other sites are not related to the project.
:::

## Preparation

1. Back up the `bin` and `appdata\savedgames` folders.
2. Install the [Modded Exes](https://github.com/themrdemonized/xray-monolith) by the instructions of their authors. The webui executables are based on them and use their game files; the webui archive does not contain these files.
3. Make sure that the game starts without webui.

## Installing the archive

Copy the `bin`, `gamedata` and `webui` folders from the archive to the game folder and confirm the replacement of files. The archive contains executables for DirectX 8, 9, 10 and 11, both regular and AVX, so the AVX option of the launcher can stay as it is.

## Installing your own build

After the build, copy three components to the game folder:

| Component | Source | Destination |
|---|---|---|
| Engine executables | `_build\_game\bin_dbg\Anomaly*.exe` | `<game>\bin\` |
| Pages, UI kit, addons and scripts | contents of `mods\webui\gamedata\` | `<game>\gamedata\` |
| Chromium files and the page process | installed by the `tools\deploy_webui_cef.ps1` script | `<game>\bin\cef\` |

@same 1

With Mod Organizer 2, install the contents of `gamedata` as a regular mod. Pages must be stored as separate files: reading from `.db` archives is not supported. Copy the contents of `bin` directly to the game folder.

## First start

1. Start the game with the launcher. If you built only `AnomalyDX11.exe`, choose DirectX 11 and turn off the AVX option: the previous executables of the game do not support webui.
2. In the main menu, choose the interface type: the new web windows or the original windows of the game. The question is asked once.
3. Wait for loading to finish. The first start takes longer because Windows reads and scans the Chromium files.

Several `webui_helper.exe` processes in Task Manager are part of the normal Chromium architecture.

## Switching the interface {#native}

The original interface remains in the game and can be turned on at any time in one of the following ways:

- in the main menu, under Options → WebUI;
- in the console, with the `webui_mode native` command; `webui_mode web` switches back;
- in the `appdata\user.ltx` file, with the line `webui_mode native`, if the main menu is not accessible.

The mode of a single window is set by the `webui_window` command, for example `webui_window pda native`. If a page fails to load, the game opens the original window automatically.

## Managing addons

The addon list opens from the main menu. It lets you turn an addon on or off, open its settings and change its permissions.

To install an addon, copy its folder to `gamedata\webui\addons\`, then run the `webui_reload` command or restart the game.

## Removal

1. Restore the backup of the `bin` folder, or delete `bin\cef` and put back the previous executables.
2. Delete the files listed in `webui\webui_files.txt`. If you installed your own build, delete the `webui` folder, the `webui*.script` and `modxml_webui*.script` scripts, and the `*webui*` files in the `configs` and `shaders` folders from `gamedata`. In Mod Organizer 2 it is enough to disable the mod.
3. Delete the `webui_cache` folder in the game folder. It contains the browser profile.

To turn off pages only, run `deploy_webui_cef.ps1` with the `-Remove` switch. The script deletes `bin\cef`, and the game uses the original windows.
