---
title: Item grid and 3D
description: The ui.itemGrid component of the webui UI kit - item placement, dragging, equipment slots, controls and 3D models in cells.
lead: The `ui.itemGrid` component places items in cells and supports dragging between grids, rotation, equipment slots and 3D models.
---

@fig kit-grid.webp "A backpack, equipment slots and a stash. Browser preview: game icons are used instead of 3D models"

## Creating a grid {#create}

@same 1

| Property | Description |
|---|---|
| `id` | A unique grid name |
| `cols`, `rows` | The size in cells |
| `autoRows` | Adds rows automatically as the grid fills up |
| `items` | An array, a signal or a collection of [items](wiki:kit-data#item) |
| `slot` | Equipment slot mode: one item takes the whole area. Example: `{ label: 'Weapon' }` |
| `accepts` | Determines whether the grid can accept an item |
| `onMove` | Called on the receiving grid. The value `false` or `Promise<false>` cancels the move |
| `onDropOutside` | Called on the source grid if an item is released outside all grids |
| `onUse`, `onContext`, `onHover`, `onSelect` | Item action handlers |
| `render(item, el)` | Adds content to a cell |
| `tooltip`, `icons3d` | Turn on the item card and 3D models. The default is `true` |
| `layoutKey` | Saves the item layout under the given key |

When an item is moved, it is shown in the new place at once. If the game does not confirm the move within three seconds, the item returns. The positions of items in the backpack are stored by the page, because items have no coordinates in the game itself.

## Controls {#controls}

| Action | Mouse | Keyboard | Gamepad |
|---|---|---|---|
| Select an item | Hover | Arrow keys | D-pad, stick |
| Move | Drag | `Enter`, arrow keys, `Enter` | A, D-pad, A |
| Rotate | `R` while hovering or dragging | `R` | — |
| Context menu | Right button | Menu key | X |
| Use | Double click | `E` | Y |
| Cancel a move | — | `Esc` | B |

## 3D models {#models}

Models are displayed by the engine under the page, and the grid leaves transparent areas for them. The page sends the positions of cells in the `cells` message, and a Lua script places the models with [`webui_icons3d`](wiki:lua#icons3d). A cell and its model move in the same frame.

Until a model is loaded, the cell shows an icon. If there is no model, the icon remains. Models are not displayed in a browser.

When using models, take the following into account:

- Page elements under the grid must have no background. The UI kit does this automatically for its own components.
- Tooltips, menus and dialogs cover the models, because the page is displayed over them.
- For a window with a grid, a Lua script must handle the `cells` messages. An example is given in the `webui_kit.script` file.

## Icons {#icons}

If a model is not available, the grid uses the game icon `/icon/<section>.png`, and if there is no icon, two letters in the colour of the item category. The source of icons can be replaced:

@same 2

## Game text {#text}

Game strings can contain colour and line break markup, such as `%c[ui_gray_1]`. The `kit.gameText(string)` function converts it to page elements, and `kit.gameTextPlain(string)` returns the text without markup.
