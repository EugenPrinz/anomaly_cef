---
title: Quick start with the UI kit
description: Creating a window with the webui UI kit - setup, a first item trading window, browser preview, files.
lead: The UI kit is a set of components in the style of the game. It consists of ES modules and CSS files and requires no build step, npm or internet connection.
---

@demo src="kit/showcase.html" addr="https://webui.local/kit/showcase.html" poster="kit-components.webp" caption="The UI kit showcase. The site uses a simplified appearance without game textures. In the game, the showcase opens with the Scroll Lock key." w=1400 h=820

## Your first window {#quick}

The example creates a trader window with two item grids. The page `gamedata\webui\mymod\shop.html` loads the styles of the UI kit and a module:

```html
<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<link rel="stylesheet" href="/kit/kit.css">
	<script type="module" src="shop.js"></script>
</head>
<body></body>
</html>
```

The file `gamedata\webui\mymod\shop.js` describes the content of the window:

```js
import kit, { ui, h, game, computed } from '/kit/js/kit.js';

await kit.boot({ page: 'mymod.shop' });

const player = game.inventory('actor');
const trader = game.inventory('trader');

const grid = (inventory, id) => ui.itemGrid({
	id, cols: 10, rows: 8, items: inventory.items,
	onMove: async ({ item, from }) => from === id || (await game.act('move', item.id, { to: id })).ok,
	onContext: (item, x, y) => kit.contextMenu({ title: item.name, x, y, items: [
		{ id: 'use', label: 'Use', disabled: item.cat !== 'consumable', onSelect: () => game.act('use', item.id) },
	] }),
});

document.body.append(ui.window({
	title: 'Trader', center: true, width: 1400, height: 820,
	body: h('div', { class: 'kit-row', style: 'align-items: flex-start' },
		grid(player, 'actor'),
		grid(trader, 'trader'),
		ui.panel({ title: 'Money', body: h('b', { text: computed(() => kit.fmt.money(player.info.money.value)) }) })),
	onClose: () => { kit.bridge.send('close'); return false; },
}));
```

A Lua script gives the page access to the trader's inventory and opens the window:

@same 3

The UI kit receives data changes, updates the changed items, displays 3D models, tooltips and menus, and handles dragging, the keyboard and a gamepad without additional code.

## Preview in a browser {#preview}

Pages can be developed without starting the game. Run a local web server with the `gamedata\webui\` folder as its root:

@same 4

The showcase is available at `http://localhost:8080/kit/showcase.html`. Outside the game the UI kit uses a simulation: a built-in module answers page requests with test data.

| Address parameter | Action |
|---|---|
| `?theme=pda` | Applies a theme |
| `?tab=grid` | Opens the given tab of the showcase |
| `?addons=addons/x/main.js` | Loads addon modules |
| `?debug=1` | Writes messages to the browser console |

Your own test data is set by the parameter `kit.boot({ mock: (msg, emit) => … })`.

::: note Preview with game textures
The `kit\tools\preview_server.py` script supplies the page with textures and icons from an installed game. It requires Python and the Pillow library: `python preview_server.py --game "D:\Games\Anomaly" --port 8080`.
:::

## Files {#files}

| File or folder | Purpose |
|---|---|
| `kit.css` | The single entry point for styles |
| `css/tokens.css` | Appearance variables: colours, sizes, fonts, animation |
| `themes/` | Ready-made themes: `pda`, `contrast`, `compact` |
| `js/kit.js` | The entry point. Exports all modules of the UI kit |
| `js/state.js` | [Signals and collections](wiki:kit-state) |
| `js/game.js` | [Game data](wiki:kit-data) and [JS SDK](wiki:sdk) calls |
| `js/ui/` | [Components](wiki:kit-components) and the [item grid](wiki:kit-grid) |
| `js/addons.js` | [Slots, hooks and module loading](wiki:extend) |
| `js/tutorial.js` | [Tutorials](wiki:tutorials) |
| `js/mock.js` | Game simulation for browser preview |
| `game.d.ts` | [Type definitions](wiki:sdk#types) for code editors |
| `examples/` | Examples: an addon module and a mini-game based on the JS SDK |
| `showcase.html` | Component showcase |
