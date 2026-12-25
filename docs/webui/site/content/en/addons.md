---
title: Included addons
description: Addons supplied with webui for S.T.A.L.K.E.R. Anomaly - inventory, PDA, barter, HUD, effects, terminal and others.
lead: Each addon is a separate folder with open source code. Any of them can be turned off in the addon list or with the `webui_addon <folder> off` command.
---

| Status | Meaning |
|---|---|
| Built-in | Replaces the interface of the game and has [additional permissions](wiki:builtin#rights) |
| Testing | The main functions are implemented and are being tested in the game |
| In development | The appearance and functions may change significantly |

@addons

## Examples to study

| Folder | What it demonstrates |
|---|---|
| `kit/examples/lockpick` | A mini-game implemented only with the JS SDK |
| `barter` | A game mechanic without its own Lua code |
| `item_compare` | Extending another page with the `[extend]` section |
| `task_tracker` | A module that places a widget on the HUD page |
