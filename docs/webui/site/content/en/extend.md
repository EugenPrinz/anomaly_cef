---
title: Extending pages
description: Adding elements to pages of the game and other webui addons - UI kit modules, slots, hooks and the [extend] section.
lead: An addon can add a panel, a tab or a menu item to a page of the game or of another addon without changing its files. Several addons can extend the same page at once.
---

There are two ways to extend a page:

| Method | Use | Manifest declaration |
|---|---|---|
| UI kit module | Pages based on the UI kit. Slots, hooks and component replacement are available | `module = main.js`, `pages = inventory` |
| `[extend]` section | Any window pages. Separate scripts and styles are added | `inventory = extra.js, extra.css` |

A module is recommended for pages based on the UI kit.

## UI kit module {#module}

A module is a JavaScript file that exports a description of the extension. The `setup` function is called before the page is built, so changes to components affect all elements of the page.

```js
export default {
	id: 'my_addon',
	pages: ['inventory', 'trade'],      // '*' for all pages
	css: ['style.css'],                 // paths relative to the module
	async setup(kit, page) {            // page: { id, params, url, inGame }
		// replacing a component
		kit.override('itemTooltip', (item, base) => {
			const el = base(item);
			el.append(kit.h('div', { class: 'kit-accent', text: `${Math.round(item.cost / item.weight)} RU/kg` }));
			return el;
		});

		// a widget in a slot of the page
		kit.widget({
			id: 'my_addon.radiation', slot: 'hud.right', order: 10,
			create: () => kit.ui.panel({ title: 'Radiation', body: '…' }),
		});

		// an item of the context menu
		kit.hooks.add('inventory.itemMenu', (items, ctx) => {
			items.push({ id: 'my_addon.info', label: 'Details', onSelect: () => showInfo(ctx.item) });
		});

		// messages from a Lua script
		kit.bridge.on('my_addon.data', (m) => update(m));
	},
};
```

| Method | Purpose |
|---|---|
| `kit.override(name, fn(props, base))` | Replaces a component. The original version is available as `base` |
| `kit.extend(name, fn(el, props))` | Modifies a created component element |
| `kit.widget({ id, slot, order, create })` | Places an element in a slot of the page. If the slot is created later, the element is added at that moment |
| `kit.hooks.add(name, fn(value, ctx))` | Changes data before it is displayed: menu items, tabs, item parameters |
| `kit.theme.set({ … })` | Sets the values of theme variables |

Modules are loaded in the order set by [addon priorities](wiki:manifest#order). An error in one module is written to the log and does not affect the page or the other modules.

## Extension points {#points}

| Page | Name | Purpose |
|---|---|---|
| PDA | `pda.tabs` hook | Adding a tab or replacing the `create` function of an existing one |
| PDA | `pda.tasksTab` hook | Modifying the task tab after it is built |
| PDA | `pda.header`, `pda.overlay` slots | Placing widgets |
| Web HUD (the `hud_web` addon) | `hud.free` slot | Placing a widget that the player can move in the layout editor |
| All item grids | `itemTooltip` component | Extending the item card with `kit.override` |

An example of a module that adds a tab to the PDA:

```js
export default {
	id: 'my_addon',
	pages: ['pda'],
	setup(kit) {
		kit.hooks.add('pda.tabs', (tabs) => {
			tabs.push({
				id: 'my_addon',
				label: 'Notes',
				create: () => kit.h('div', { class: 'kit-col', text: 'Tab content' }),
			});
		});
	},
};
```

## The `[extend]` section {#extend}

The engine adds the listed files to the `<head>` element of the window page. Styles are placed after the theme. Scripts are loaded as classic scripts with the `defer` attribute, so they run before the modules of the page.

To access the UI kit, a script adds a function to the `webuiExtend` queue. The function is called when the page is ready:

```js
(window.webuiExtend = window.webuiExtend || []).push((kit, page) => {
	kit.hooks.add('inventory.itemMenu', (items) => {
		items.push({ id: 'my_addon.info', label: 'Details', onSelect() {} });
	});
});
```

::: warn An extension runs in the context of the page
A module and the page share the same JavaScript environment. Calls through the provided `kit.game` object are checked against the permissions of your addon, but this check prevents mistakes rather than deliberate interference. Install extensions only from sources you trust.
:::

## Supporting extensions on your page {#host}

To let other addons extend your page, follow these rules:

- pass the page identifier during initialization: `kit.boot({ page: 'my_addon.main' })`;
- create slots where elements may be added: `kit.slot('my_addon.sidebar')`;
- pass lists through hooks before displaying them: `kit.hooks.run('my_addon.itemMenu', items, ctx)`;
- use `ui.*` components instead of your own markup, because such elements can be replaced.

## Recommendations

- Start the identifiers of widgets, hooks and messages with the addon folder name.
- Change the appearance with `--kit-*` variables. Internal classes of pages may change in new versions.
- Check that elements of another page exist before accessing them.
