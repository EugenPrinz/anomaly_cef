---
title: Overview
description: What webui for S.T.A.L.K.E.R. Anomaly is, which parts it consists of and where to start with the documentation.
lead: webui embeds the Chromium browser into the S.T.A.L.K.E.R. Anomaly 1.5.3 engine. Game windows, HUD elements and screens are created as web pages, and an addon is a folder with HTML, CSS and JavaScript files.
---

::: warn Project status
This is an experiment, not a finished mod. The final version is still far away: expect bugs, unfinished windows and changes that break old addons and settings. Back up your saves before installing.

The project is in open beta. A ready-made archive is on the [GitHub releases](https://github.com/EugenPrinz/anomaly_cef/releases) page; the engine can also be [built from source](wiki:build). Some of the included addons are still being tested, and the API may change.
:::

## Where to start

| Task | Section |
|---|---|
| Install webui and try the new windows | [Installation](wiki:install) |
| Create your own window or widget | [Your first addon](wiki:first-addon) |
| Find a game function available to pages | [Function reference](wiki:sdk-reference) |
| Learn what addons are allowed to do | [Permissions and security](wiki:permissions) |
| Return to the original game interface | [Switching the interface](wiki:install#native) |

## Components

| Component | Purpose | Location |
|---|---|---|
| Engine module | Displays pages in the game frame, passes input to them, loads addons and checks permissions | `src/xrGame/ext/webui/` |
| UI kit | Interface components: windows, controls, lists, an item grid, themes. Uses the textures of the game | `gamedata/webui/kit/` |
| JS SDK | The game API for pages: {{functions}} functions and {{events}} events with access control | `gamedata/webui/kit/js/game.js` |
| Addons | Folders with pages and an `addon.ltx` manifest | `gamedata/webui/addons/` |
| Lua scripts | Connect game scripts with pages | `gamedata/scripts/webui*.script` |

Pages run in separate processes and exchange messages with the game. For this reason all calls from JavaScript are asynchronous, and an error on a page does not crash the game.

## What addons can do

- [Replace game windows](wiki:windows#replace) with their own pages: the inventory, the PDA, the main menu, dialogue.
- [Add new windows](wiki:windows#own) that open from a conversation with an NPC, from Lua or from the addon list.
- [Place widgets on the HUD](wiki:windows#hud).
- [Extend existing pages](wiki:extend), including pages of other addons.
- [Change the appearance of the interface](wiki:kit-themes) with themes.
- [Provide tutorials](wiki:tutorials) without programming.

## Limitations

- Pages require DirectX 11. On DirectX 10 only the fallback `cpu` paint mode is available, and DirectX 9 is not supported.
- The project is tested in single-player only.
- Mods that change the original inventory, PDA or HUD do not affect the web versions of these windows.
- Chromium processes currently run without a system sandbox. The consequences are described in [Permissions and security](wiki:permissions#open).
