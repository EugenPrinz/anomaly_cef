---
title: Your first addon
description: A step-by-step guide - a HUD widget and a diary window for S.T.A.L.K.E.R. Anomaly in HTML and JavaScript, without Lua.
lead: This guide creates an addon of seven small files. It displays the player's health on the HUD and adds a diary whose entries are stored in the saved game. No Lua code is required.
---

You need [webui installed](wiki:install) and a text editor. In VS Code you can add [type definitions](wiki:sdk#types) to get autocompletion for game functions.

## 1. The folder and the manifest

Create the folder `gamedata\webui\addons\hello\` with an `addon.ltx` file in it:

@file examples/hello/addon.ltx ini addon.ltx

The keys and sections:

- `requires = 2` sets the minimum webui API version. If the engine supports only an earlier version, the addon is turned off.
- `permissions` lists what the addon needs besides reading data. `storage` is granted at once, while for `money.write` the game [asks the player for consent](wiki:permissions#question).
- The `[hud]` section registers a widget, and the `[windows]` section registers a window. A window with the identifier `<folder>.settings` opens with the Settings button in the addon list.
- The `[dialog]` section adds a phrase to conversations with NPCs. The phrase opens the same window.

Save all addon files in UTF-8. The full list of keys is given in [The addon.ltx manifest](wiki:manifest).

## 2. The HUD widget

The page of the widget loads the styles of the UI kit, its own styles and a JavaScript module:

@file examples/hello/widget.html html widget.html

@file examples/hello/widget.css css widget.css

@file examples/hello/widget.js js widget.js

The `game.actor()` function returns [signals](wiki:kit-state), that is, observable values. The game sends changes itself, so the text is updated without polling.

::: warn Code must be in separate files
The content of `<script>` elements on the page, handlers such as `onclick="..."` and the `eval` function are blocked by the security policy.
:::

## 3. The window

The `diary.html` file differs from `widget.html` only in the names of the files it loads. The logic and styles of the window:

@file examples/hello/diary.js js diary.js

@file examples/hello/diary.css css diary.css

The same window is shown below. A simulation from the UI kit answers the calls in place of the game, and the permission request is replaced with a similar dialog. Press "Reward 100 RU" and deny the request to see how a refusal is handled.

@demo src="addons/hello/diary.html?ask=money.write&perms=storage,money.write" addr="https://webui.local/addons/hello/diary.html" poster="hello.webp" caption="The code of the addon and the UI kit runs unchanged. The player's data is simulated." w=820 h=520

## 4. Testing in the game

1. Load a saved game, open the console and run the `webui_reload` command to make the game read the addons again.
2. Check that a line with the player's health has appeared on the HUD.
3. Open the addon list in the main menu and press Settings next to the addon.
4. Restart the game and talk to an NPC. The phrase from the manifest must open the same window. The restart is required because dialogue phrases are loaded only once.

During development it is convenient to turn on automatic reloading of changed pages with the `webui_autoreload 1` command.

## Troubleshooting

- The `webui_list` command shows addons, windows and manifest errors.
- `console.log` messages and page errors are written to the game log with the prefixes `~ webui [view]` and `! webui [view]`. To write the log to disk while the game is running, use the `flush` command.
- When the game is started with the `-dbg` switch, DevTools are available: `webui_devtools hello_health`.

Other causes of problems are listed in [FAQ and troubleshooting](wiki:faq#addon).

## Next steps

- [Components](wiki:kit-components) and the [item grid](wiki:kit-grid) of the UI kit.
- [Using the JS SDK](wiki:sdk): calling game functions, events and storage.
- [Extending pages](wiki:extend) of the game and of other addons.
- [Included addons](wiki:addons), whose source code can serve as examples.
