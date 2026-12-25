---
title: FAQ and troubleshooting
description: Frequently asked questions about webui for S.T.A.L.K.E.R. Anomaly and troubleshooting - windows do not open, a page is blank, performance is low.
lead: The first part answers questions from players, the second covers typical mistakes in addon development.
---

## Where can I download webui?

The archive of the open beta is on the [GitHub releases](https://github.com/EugenPrinz/anomaly_cef/releases) page. The [Installation](wiki:install) section describes the steps. webui can also be [built from source](wiki:build).

## How do I return to the original interface? {#native}

Open Options → WebUI or run the `webui_mode native` command in the console. If the main menu is not accessible, add the line `webui_mode native` to the `appdata\user.ltx` file. The `webui_mode web` command turns the web windows on again.

## Is webui compatible with other mods?

Mods that change the world, weapons, NPCs and tasks are not affected. Mods of the original inventory, PDA and HUD work only in the original windows. If you need such a mod, keep the corresponding window original, for example with the `webui_window inventory native` command.

## The game crashes at startup

- Check that you are running an executable of webui and not a previous file of the game. The error `attempt to call method 'clamp'` in `hud_cursor.s` indicates the wrong file.
- Make sure that there are no browser files in `appdata`. The engine scans the whole folder at startup, so the Chromium profile must stay in the `webui_cache` folder in the game root.

## Only the original windows open

Check the following in order:

1. The `webui_mode` command shows `web`.
2. The `bin\cef` folder exists and contains `libcef.dll` and `webui_helper.exe`.
3. The `webui_list` command lists the addons and window pages.
4. There are no errors with the word `webui` in `appdata\logs\xray_*.log` and no Chromium errors in `appdata\logs\webui_cef.log`.

## Why are there several `webui_helper.exe` processes?

Chromium runs pages, graphics and service tasks in separate processes. All of them exit together with the game.

## A window is slow or flickers

1. Run the `webui_stats` command twice, a few seconds apart. The frame count and latency of each view are written to the log.
2. Compare the paint modes `webui_paint gpu`, `shared` and `cpu`.
3. Turn off addons you do not use, for example `webui_addon hud_fx off`.
4. On a PC with two video cards the browser paints on the card of the game. If the log has the line `the browser paints on another video card`, webui fell back to the slower `shared` mode: choose the discrete card for the game in the graphics settings of Windows.

## Should I accept a request from an addon?

The request shows the name of the addon and what it will be able to do. "Only now" allows a single call. If you refuse, the corresponding function of the addon is not executed, and the others keep working. Network access has a [separate request](wiki:network#question) with additional confirmation.

## Can an addon harm my computer?

Pages cannot access files or start programs, and they can connect to the internet only with the player's consent. These restrictions do not apply to Lua scripts that may be part of a mod: as in any Anomaly mod, they run without restrictions. Install mods only from sources you trust. The limits of the protection are described in [Permissions and security](wiki:permissions#open).

## For addon developers {#addon}

### A page is not displayed

- The code is inside a `<script>` element. Move it to a separate file.
- The module is loaded without the `type="module"` attribute.
- The path is wrong. In this case the log contains the message `! webui [view]: can't load ...`.
- The page code has an error. It is written to the log with the prefix `~ webui [view]` and shown in DevTools.

### Changes in a file are not applied

Run the `webui_reload` command or turn on automatic reloading with `webui_autoreload 1`. These commands do not update Lua scripts: to apply changes in them, load the saved game again.

### An addon is missing from the list

The `webui_list` command shows the reason. In most cases the manifest has no `[addon]` section, the value of `requires` is higher than the API version of the engine, or the addon folder is outside `gamedata\webui\addons\`.

### A page of another addon opens

If several addons replace the same window, the page with the highest `priority` is used. The `webui_list` command shows the conflicts, and the rules are described in [Load order and conflicts](wiki:manifest#order).

### An SDK call returns an error

| Code | Cause |
|---|---|
| `E_UNKNOWN` | The function does not exist. Check the name in the [reference](wiki:sdk-reference) |
| `E_PERMISSION` | The permission is not declared in `addon.ltx`, is turned off or was refused by the player |
| `E_ARGS` | Invalid arguments: a wrong type, a value out of range or a section that does not exist |
| `E_NOT_FOUND` | The object no longer exists, or the item does not belong to the player |
| `E_RATE` | The call rate limit is exceeded |
| `E_FAILED` | An error occurred in the game. Details are in the log |
| `E_BATCH` | The batch contains more than 64 calls |
| `E_TIMEOUT` | The game did not answer in time |
| `E_OFFLINE` | The page is open outside the game without simulated data |

### Cyrillic text is displayed incorrectly

Save the manifest and pages in UTF-8, and Lua scripts in Windows-1251, like the other scripts of the game.
