---
title: Windows, HUD and dialogue
description: Replacing S.T.A.L.K.E.R. Anomaly windows with web pages, creating new windows, HUD widgets, phrases in NPC conversations, interface modes.
lead: An addon can replace a game window, register a new window or place a widget on the HUD. In each case it is enough to specify a page in the manifest.
---

## Replacing a game window {#replace}

Specify the window identifier and the path to the page:

@same 1

The built-in pages are registered with priority `-100`, so a page of an addon with the default priority is used instead of them. If the page fails to load, the game opens the original window.

## Creating a window {#own}

The identifier of a new window starts with the addon folder name, for example `my_addon.log`. The window can be opened in the following ways:

| Source | Method |
|---|---|
| Conversation with an NPC | The [`[dialog]`](#dialog) section of the manifest |
| Addon list | A window with the identifier `<folder>.settings` opens with the Settings button |
| Page of the addon | `game.ui.open_window('my_addon.log')`, requires the `ui.window` permission |
| Lua script | `webui_kit_api.open_window("my_addon.log", { npc = id, reach = 6 })`. The parameters are available on the page as `kit.page.params` |

To close the window, the page sends the `close` message to the game:

```js
ui.window({
	title: 'Journal',
	body: '…',
	onClose: () => { kit.bridge.send('close'); return false; },
});
```

The value `false` cancels closing of the component on the page: the window stays on the screen until the game closes it.

## Dialogue phrases {#dialog}

The `[dialog]` section adds a phrase that opens a window of the addon to conversations with NPCs. Additional phrases are described in `[dialog:<name>]` sections, up to 16 in total.

```ini
[dialog]
text   = Let's trade
answer = Show me what you have
window = barter
who    = trader
reach  = 6
```

| Key | Description |
|---|---|
| `text` | The player's phrase: text or the identifier of a game string. Required |
| `answer` | The NPC's answer |
| `window` | The identifier of a window of the same addon. Required |
| `who` | The speaker: `stalker` (default), `trader` or `any` |
| `reach` | The maximum distance to the NPC in metres, from 1 to 50. The default is 6 |

On the page, the NPC identifier is available as `kit.page.params.npc`, and the NPC's inventory as `game.inventory('npc')`. If the NPC walks away, dies or becomes hostile, the page receives the `npc_gone` event, and the window closes a second later.

A section with an error is skipped, and a message is written to the log.

## HUD widgets {#hud}

@same 4

The engine opens a widget when a level is loaded and closes it when the player leaves the level. The page of a widget covers the whole screen and must meet the following requirements:

- the page background is transparent: `html, body { background: transparent }`;
- the page does not need input, because widgets do not receive mouse and keyboard events;
- the view name starts with the addon folder name.

Each widget uses its own browser instance and a texture the size of the screen. If you have several small elements, combine them on one page or place them in [slots](wiki:extend#points) of the Web HUD.

## Interface modes {#modes}

The original windows remain in the game, and the player chooses between them and web pages.

| Method | Scope |
|---|---|
| `webui_mode web\|native` | All windows. The default value is `web` |
| `webui_window <id> web\|native\|default` | A single window. The value `default` returns it to the common mode |
| `webui_window hud:<name> web\|native` | A single HUD widget |

The settings are saved in `user.ltx`. The mode is checked when a window opens, so an open window has to be closed and opened again after switching.

If a page replaces a window opened by your Lua script, use the `webui_bridge.open_window` function. It takes the selected mode and the availability of the browser into account and opens the original window in case of an error:

@same 5

## Reloading pages {#reload}

| Command | Action |
|---|---|
| `webui_reload` | Reads the manifests again and reloads all open pages |
| `webui_reload <view>` | Reloads a single page |
| `webui_autoreload 1` | Reloads pages automatically when files in `gamedata\webui\` change |

After reloading, a page starts from its initial state. A Lua script that supplies it with data receives the `loaded` event and must send the data again. Lua scripts themselves are not updated.

## Hidden pages {#hidden}

A window can be hidden without closing its page, so that it appears without delay the next time it is opened. A hidden page is not displayed, but its timers keep running.

The state is available through the standard browser features: the `document.hidden` property and the `visibilitychange` event. While the page is hidden, stop animations and periodic requests to the game. Received data can be applied at once, so that the page is ready when it is shown.
