---
title: The addon.ltx manifest
description: The addon.ltx format - keys, sections for windows, HUD, permissions, network, themes and dialogue, identifiers, load order and conflicts.
lead: An addon is a folder `gamedata\webui\addons\<folder>\` with an `addon.ltx` file. The manifest describes which windows, widgets and extensions the addon adds and which permissions it needs.
---

## Keys and sections {#keys}

```ini
[addon]
name        = Better inventory
description = An inventory with sorting and slot weights.
version     = 1.2.0
author      = someone
requires    = 2
priority    = 100
permissions = inventory.write, storage
theme       = theme.css
module      = main.js
pages       = inventory, trade
css         = main.css

[windows]
inventory      = inventory.html
better_inv.log = log.html

[hud]
better_inv_compass = compass.html

[extend]
pda = pda_extra.js, pda_extra.css

[dialog]
text   = Show me your prices.
window = better_inv.log

[tutorial]
lessons = lessons.json
```

The manifest uses the LTX format and UTF-8 encoding. Comments start with `;`, values are written without quotes, and paths are relative to the addon folder. Only the `[addon]` section is required.

| Key of the `[addon]` section | Description |
|---|---|
| `name`, `version`, `author`, `description` | Information for the addon list. If `name` is not set, the folder name is used |
| `requires` | The minimum webui API version. The current version is `2`. If the engine supports an earlier version, the addon is turned off and the reason is written to the log |
| `priority` | An integer, 0 by default. Defines the [load order](#order) and the page used in case of a conflict |
| `permissions` | Permissions needed besides reading data. See the [list of permissions](wiki:permissions#table) |
| `theme` | A CSS file applied to all pages. See [Themes and textures](wiki:kit-themes) |
| `module`, `pages`, `css` | A JavaScript module, a list of pages and styles for extending pages based on the UI kit. See [Extending pages](wiki:extend) |
| `fps` | The maximum frame rate of the addon's pages, from 1 to 240. By default it equals the refresh rate of the screen, up to 60. Values above 60 work only in the `gpu` paint mode |
| `hosts` | Up to 8 domains available for data requests. Requires the `network` permission |
| `embeds` | Embedded players. The supported value is `youtube`. Requires the `network` permission |
| `sites` | Sites that open as a whole. The supported values are `youtube` and `google`. Requires the `network` permission |

The `hosts`, `embeds` and `sites` keys are described in detail in [Network](wiki:network).

| Section | Description |
|---|---|
| `[windows]` | Lines of the form `<window id> = <page>` replace a game window or register a new one |
| `[hud]` | Lines of the form `<view name> = <page>` place widgets over the HUD |
| `[extend]` | Lines of the form `<window id> = <.js and .css files>` add files to the page of the given window |
| `[dialog]`, `[dialog:<name>]` | A phrase in a conversation with an NPC that [opens a window of the addon](wiki:windows#dialog). Up to 16 sections are allowed |
| `[tutorial]` | The `lessons` key lists JSON files with [tutorials](wiki:tutorials) |

## Identifiers {#ids}

| Identifier | Format | Purpose |
|---|---|---|
| Window | `[a-z0-9_.:-]`, up to 64 characters | Links a window of the game or an addon with a page |
| View | `[a-z0-9_-]`, up to 48 characters | Denotes the browser instance in which a page is open. Used in `[hud]`, console commands and Lua |
| Page path | Relative to `gamedata\webui\` | The file `addons\better_inv\inventory.html` is available at `https://webui.local/addons/better_inv/inventory.html` |

The main windows of the game are `inventory`, `talk`, `pda`, `main_menu`, `options`, `load`, `save` and `loading`. The `loot`, `trade` and `repair` windows share the mode of `inventory`. Windows created by Lua scripts are denoted as `lua:<name>`, and HUD widgets as `hud:<name>`.

Start the names of your own windows and views with the addon folder name, for example `better_inv.log` and `better_inv_compass`. This prevents name clashes with the game and other addons. The folder name `core` is reserved for the pages of the game.

## Load order and conflicts {#order}

Addons are loaded in ascending order of `priority`, and in alphabetical order of folders when the values are equal. If several addons change the same interface element, the following rules apply:

| Element | Rule |
|---|---|
| Window page, HUD widget | The variant with the highest `priority` is used. When the values are equal, the one loaded last |
| Themes | All are applied. Those loaded later override the earlier ones by the rules of the CSS cascade |
| `[extend]` files, UI kit modules | All are applied in load order |

Recommended `priority` values:

| Value | Use |
|---|---|
| `-100` | Built-in pages of the game |
| `0`–`100` | Regular addons |
| Higher than the priority of the original addon | Addons that modify another addon |

Conflicts are written to the log and shown by the `webui_list` command:

@same 2

The note `the same priority` means that the result depends on the folder names. In this case set `priority` explicitly.

## Turning addons on and off {#switch}

An installed addon is on by default. The player can turn it off in the addon list or with the `webui_addon <folder> off` command; the `on` and `default` parameters turn it on again. The choice is saved in `user.ltx`.

An addon that is turned off remains in the list, but its windows, widgets, themes, modules and extensions are not loaded, and its permissions have no effect. The change is applied without restarting the game: all open pages are reloaded.

Lua scripts of the addon keep running when it is turned off. If a script replaces a part of the original interface, it must handle the `addons` event and restore the initial state:

@same 3
