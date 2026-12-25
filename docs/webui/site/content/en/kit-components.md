---
title: Components
description: Reference of the webui UI kit components - windows, tabs, buttons, input fields, lists, menus, dialogs, notifications.
lead: A component is a function `ui.<name>(props)` that returns a page element. A signal can be passed instead of a property value, and the component is updated automatically when the signal changes.
---

@fig kit-components.webp "The UI kit showcase with game textures. Browser preview with test data"

## Example

```js
import kit, { ui, h, signal, toast } from '/kit/js/kit.js';

const volume = signal(0.7);
const mode = signal('quiet');

document.body.append(ui.panel({
	title: 'Radio',
	body: h('div', { class: 'kit-col' },
		ui.field({ label: 'Volume', control: ui.slider({ min: 0, max: 1, step: 0.05, value: volume }) }),
		ui.field({ label: 'Mode', control: ui.select({
			options: [{ value: 'quiet', label: 'Quiet' }, { value: 'loud', label: 'Loud' }],
			value: mode,
		}) }),
		ui.button({ label: 'Test the connection', variant: 'primary', onClick: () => toast('Connected') })),
}));
```

## Windows and containers {#containers}

| Component | Description | Main properties |
|---|---|---|
| `window` | A window with a header. The `Esc` key closes the last opened window | `title`, `sub`, `icon`, `tools`, `body`, `footer`, `closable`, `onClose`, `width`, `height`, `x`, `y`, `center`, `draggable`, `animate` |
| `panel`, `card` | A container with a header | `title`, `body` |
| `tabs` | Tabs. The content is created when a tab is first opened | `items: [{ id, label, icon, badge, content }]`, `value`, `onChange` |

If `onClose` returns `false`, the window stays open.

## Controls {#controls}

| Component | Description | Main properties |
|---|---|---|
| `button` | A button. Variants: `primary`, `ghost`, `danger` | `label`, `icon`, `variant`, `size`, `hotkey`, `tip`, `disabled`, `active`, `onClick` |
| `closeButton` | A close button | `onClick` |
| `input`, `textarea` | Text fields. A signal in `value` is updated during input | `value`, `placeholder`, `type`, `prefix`, `suffix`, `onInput`, `onChange`, `onEnter` |
| `select` | Selection from a list | `options: [{ value, label, disabled }]`, `value`, `onChange` |
| `checkbox`, `toggle` | A checkbox and a switch | `label`, `checked`, `onChange`, `disabled` |
| `slider` | A slider | `min`, `max`, `step`, `value`, `format`, `onInput`, `onChange` |
| `field` | A label and hint for a control | `label`, `aside`, `control`, `hint` |

## Data display {#display}

| Component | Description | Main properties |
|---|---|---|
| `progress` | A progress or level indicator | `value`, `max`, `label`, `showValue`, `variant`, `segments`, `auto` |
| `badge` | A label | `text`, `variant` |
| `kv` | A list of names and values | `rows: [[name, value]]` |
| `spinner` | A loading indicator | — |
| `key` | The key assigned to an action | `bind: 'kUSE'` or `text: 'R'` |
| `text` | A localized string of the game | `id: 'st_ui_trade'`, `fallback` |
| `itemTooltip` | An item card | an item object |
| `itemGrid` | [Item grid](wiki:kit-grid) | — |

## List {#list}

The `list` component is intended for long lists: only visible rows are added to the document. The height of the list is set by its parent element.

| Property | Description |
|---|---|
| `items` | An array, a signal or a collection |
| `render(item, row)` | A function that builds a row |
| `key`, `rowHeight` | The item key and the row height |
| `value`, `onSelect` | The key of the selected row and the selection handler |
| `onActivate`, `onContext` | Handlers of a double click (or `Enter`) and of the context menu |
| `sort`, `filter`, `empty`, `zebra` | Sorting, filtering, the text of an empty list, alternating backgrounds |

## Menus, dialogs and notifications {#overlays}

| Call | Result |
|---|---|
| `kit.toast(text)` | Shows a notification. Also accepts an object `{ title, text, kind, timeout }` |
| `kit.confirm(text, opts)` | Asks for confirmation, returns `Promise<boolean>` |
| `kit.prompt(text, opts)` | Asks for a string, returns `Promise<string \| null>` |
| `kit.amount({ max, value })` | Asks for a number of items, returns `Promise<number \| null>` |
| `kit.modal({ title, body, buttons })` | Opens a dialog with arbitrary content |
| `kit.contextMenu({ items, x, y })` | Opens a menu, returns the identifier of the selected item |
| `kit.contextMenu.bind(root, selector, fn)` | Binds a menu to the right mouse button, the menu key and the X button of a gamepad |
| `kit.tooltip.attach(root, selector, fn)` | Adds a tooltip with arbitrary content |

A simple text tooltip is set by the `data-tip` attribute of any element.

## Replacing components {#override}

The `kit.override(name, fn(props, base))` function replaces a component in all windows, and `kit.extend(name, fn(el, props))` modifies a created element. The use of these functions in an addon is described in [Extending pages](wiki:extend#module).
