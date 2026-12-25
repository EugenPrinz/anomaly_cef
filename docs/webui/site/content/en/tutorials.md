---
title: Tutorials
description: Tutorials for webui windows - the JSON format, steps that highlight elements, start conditions, waiting for player actions.
lead: A tutorial highlights elements of a window one after another and explains them. Tutorials are described in JSON files and do not require programming.
---

## Adding tutorials

List the tutorial files in the manifest. Paths are relative to the addon folder:

@same 1

Tutorials are available while the addon that contains them is on. Tutorials for the built-in windows are supplied in a separate `tutorial` addon. Turning it off does not affect tutorials of other addons.

## Example

```json
{
	"lessons": [{
		"id": "basics",
		"page": "inventory",
		"title": { "ru": "Инвентарь", "en": "Inventory" },
		"order": 10,
		"version": 1,
		"trigger": "open",
		"steps": [{
			"target": ["@inv.backpack", ".gi-pouches--pack"],
			"title": { "en": "Backpack" },
			"text": { "en": "Press {kbd:R} to **rotate** an item." },
			"wait": [{ "event": "inv.rotate" }, { "key": "R" }]
		}]
	}]
}
```

## Tutorial parameters {#lesson}

| Parameter | Description |
|---|---|
| `id` | An identifier within the file. The addon folder name is added automatically |
| `page`, `exclude` | A page, a list of pages or `"*"`; excluded pages |
| `addon` | The tutorial is shown only while the given addon is on. By default, the addon that contains the tutorial |
| `title`, `order` | The name in the list of tutorials and the start order |
| `version` | When the value is increased, the tutorial is shown again |
| `once` | Show automatically only once. The default is `true` |
| `after` | The identifier of the tutorial after which this one starts |
| `while` | An element selector. The tutorial ends when the element disappears |
| `trigger` | [Start condition](#trigger) |

## Step parameters {#step}

| Parameter | Description |
|---|---|
| `target` | The element to highlight: a CSS selector or a label of the form `@name`. The first visible element of the list is used |
| `title`, `text` | The heading and text of the explanation |
| `placement` | The position of the card: `auto`, `top`, `bottom`, `left`, `right`, `center` |
| `pad`, `shade` | The padding of the highlight in pixels; dimming of the rest of the window |
| `wait` | The action after which the next step is shown |
| `optional` | Skip the step if the element is not found |
| `when` | Show the step only if the given element is on the page |
| `find` | The time to wait for the element, in milliseconds |

The label `@inv.backpack` corresponds to an element with the attribute `data-tut="inv.backpack"`. Labels are more reliable than CSS selectors because they do not depend on the page structure.

## Text {#text}

Text is an object with translations or the identifier of a game string. If there is no translation for the language of the game, English is used, then Russian. HTML is not supported.

| Markup | Result |
|---|---|
| `{key:kUSE}` | The key assigned by the player to an action |
| `{kbd:Shift}` | A key with the given name |
| `**text**` | Bold text |
| `\n` | Line break |

## Start conditions {#trigger}

| `trigger` value | The tutorial starts |
|---|---|
| `"open"` | When the window opens and the element of the first step is visible. The default value |
| `"manual"` | Only from the list of tutorials or from code |
| `"<name>"` | On the page event with the given name |
| `{ "visible": "<selector>" }` | When the element appears |
| `{ "game": "item_take" }` | On a [game event](wiki:sdk-reference#events) |
| `{ "hotkey": "F2" }` | When the key is pressed |

The object can also contain a `when` condition and a `delay` in milliseconds.

## Waiting for an action {#wait}

| `wait` value | Condition |
|---|---|
| `"click"`, `{ "click": "<selector>" }` | A click on the highlighted element or on the given one |
| `{ "key": "R" }`, `{ "bind": "kWPN_RELOAD" }` | Pressing a key or the key assigned to an action |
| `{ "event": "<name>" }` | A page event |
| `{ "appear": "<selector>" }`, `{ "gone": "<selector>" }` | The element appears or disappears |
| `{ "change": "<selector>" }`, `{ "input": "<selector>" }` | The content of the element changes, or text is entered in a field |

A waiting step can always be skipped with a button on the card.

A page sends an event with `kit.tutorial.event('inv.rotate')`, and a Lua script with the `webui_tutorial.event(view, name)` function. A page without the UI kit uses a standard document event:

@same 3

## Behaviour {#behavior}

- A tutorial does not block the window: the player can use it at the same time. The `Esc` key closes the tutorial.
- The `F1` key opens the list of tutorials for the current window. Any of them can be repeated.
- Progress is shared by all saved games.
- If the window is hidden, the tutorial is interrupted and offered again the next time the window opens.

## Control from code {#api}

| Call | Action |
|---|---|
| `kit.tutorial.start(id)`, `.stop()` | Starts and stops a tutorial |
| `kit.tutorial.register(lesson)` | Registers a tutorial described in code |
| `kit.tutorial.list()`, `.help()` | Returns the list of tutorials and displays it |
| `kit.tutorial.reset(id)` | Resets the progress |
| `kit.tutorial.button()` | A "?" button for the window header |
| `webui_tutorial.start(view, id)`, `.help(view)`, `.reset()` | The same actions from Lua |

When a page is viewed in a browser, `?tutorial=off` turns tutorials off, and `?lang=en` sets the language.
