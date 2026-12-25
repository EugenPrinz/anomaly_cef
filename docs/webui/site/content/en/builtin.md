---
title: Built-in addons
description: Built-in webui addons - the main menu, options, saved games, PDA and tutorials. Replacing, extending, turning off, special permissions.
lead: The main menu, the PDA and the tutorials are implemented as addons. They can be turned off, replaced with your own pages or extended.
---

## Contents

| Folder | Windows | Purpose |
|---|---|---|
| `menu` | `main_menu`, `options`, `load`, `save` | The main menu, options, loading and saving of games |
| `pda` | `pda` | The map and tasks, statistics, relations, contacts, encyclopedia, radio, messages |
| `tutorial` | — | Tutorials for windows. The `F1` key opens the list of tutorials |

When a built-in addon is turned off, for example with the `webui_addon pda off` command, the original windows of the game open.

## Replacing a window

The built-in pages have priority `-100`, so a page of an addon with the default priority is used instead of them:

@same 1

The data exchange protocol of the main menu is described in the [addon documentation](repo:mods/webui/gamedata/webui/addons/menu/README.md). The permissions to change options and manage saved games are granted only to built-in addons, so other pages cannot perform these actions.

## Extending the PDA {#pda}

@fig pda-map.webp "The map in the PDA. Browser preview with game textures"

A tab is added by a [module with the `pda.tabs` hook](wiki:extend#points). The following is also available:

| Extension point | Purpose |
|---|---|
| `pda.tasksTab` hook | Called after the task tab is built, receives its root element and the `pda` object |
| `pda.header`, `pda.overlay` slots | Placing widgets |
| `pda.map` object | Map control: `focusOn`, `zoom`, `pan` |
| Lua handlers `map_spot_menu_add_property`, `map_spot_menu_property_clicked` | Items of the map menu. They work as in the original map |

PDA data is available to any page through the functions `pda.tasks`, `pda.maps`, `pda.spots` and `pda.marks`, for example `game.call('pda.tasks')`.

Tabs that other mods add to the original PDA open in the original window.

## Tutorials {#tutorial}

Tutorials for your own windows are placed in the folder of your addon. The format is described in [Tutorials](wiki:tutorials).

## Special permissions {#rights}

Only built-in addons can declare the following permissions. They are granted without a request and cannot be changed individually:

| Permission | Capability |
|---|---|
| `addons.manage` | Managing addons and their permissions |
| `addons.host` | Loading modules and extensions of other addons into its pages |
| `ui.windows` | Opening and closing any window of the game |
| `tasks.write` | Selecting and pinning the active task |
| `options.write` | Changing game options and console variables |
| `saves.write` | Creating, loading and deleting saved games |
| `game.control` | Starting a new game, returning to the menu and exiting the game |

If another addon declares such a permission, the engine rejects it and writes a message to the log.
