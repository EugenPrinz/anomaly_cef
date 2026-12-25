---
title: Console commands
description: webui console commands for S.T.A.L.K.E.R. Anomaly - window modes, addon and permission management, performance, debugging.
lead: The console opens with the `~` key. The commands are available in the game and in the main menu.
---

@since-commands webui_network webui_game_frames webui_load_overlay

Settings marked "Saved" are written to `user.ltx` and remain in effect after the game restarts.

## Window modes

| Command | Description |
|---|---|
| `webui_mode web\|native` | Web windows or original windows in the whole game. Saved |
| `webui_window <id> web\|native\|default` | The mode of a single window, for example `webui_window pda native`. Without parameters, lists the windows. Saved |
| `webui_preload 0\|1` | Starts the browser in the main menu so that the first window opens faster. The default is 1. Saved |

## Addons and permissions

| Command | Description |
|---|---|
| `webui_list` | Lists addons, windows, widgets, conflicts and errors |
| `webui_addon <folder> on\|off\|default` | Turns an addon on or off. Without parameters, lists the addons. Saved |
| `webui_permission <folder> <permission> on\|session\|off\|ask\|default` | Changes a permission of an addon. The value `session` is valid until the game exits. Without parameters, lists the permissions |
| `webui_network 0\|1` | Turns the network off or on for all addons. Saved |

## Performance

| Command | Description |
|---|---|
| `webui_paint gpu\|shared\|cpu` | The [paint mode](wiki:internals#paint) of pages. The default is `gpu`. Saved |
| `webui_game_frames 0\|1` | [Painting of pages](wiki:internals#game-frames) in step with game frames. The default is 1. Saved |
| `webui_load_overlay 0\|1` | Displays the loading screen in a separate layer without interrupting its animation. The default is 1 |
| `webui_stats` | Writes the frame count and latency since the previous call to the log |

## Development

| Command | Description |
|---|---|
| `webui_reload [view]` | Reloads addons and pages from disk |
| `webui_autoreload 0\|1` | Reloads automatically when files change. Saved |
| `webui_open <view> <page>` | Opens a page, for example `webui_open test addons/hello/diary.html` |
| `webui_focus <view>` | Passes mouse and keyboard input to a page |
| `webui_close <view>` | Closes a page |
| `webui_eval <view> <code>` | Runs JavaScript code on a page |
| `webui_devtools <view>` | Opens DevTools. Requires the `-dbg` switch |
| `webui_bench_json [rounds]` | Measures the time of data exchange with a page |

A view is the browser instance in which a page is open. The `webui_list` command shows the names of open views.

## Command-line switches

| Switch | Description |
|---|---|
| `-dbg` | Turns on DevTools and logging of SDK calls |
| `-webui_bench` | Measures the paint modes in the main menu and exits the game |

## Keys

| Key | Action |
|---|---|
| `F1` | The list of tutorials for the open window |

Other actions do not take keys of their own. The HUD layout editor, the screen effect settings and the health bar settings open with the Settings button in the addon list; the item viewer opens from the context menu of the inventory.

The UI kit showcase and the debug keys are in a separate mod for developers, `mods/webui_demo`. It is not part of the main package.
