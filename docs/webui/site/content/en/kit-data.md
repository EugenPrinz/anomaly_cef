---
title: Game data
description: Player and inventory data on a webui page - subscriptions, item actions, immediate updates, the protocol for exchanging data with Lua.
lead: The UI kit subscribes to the state of the player and the contents of inventories. A page receives the full data when it connects, and then only the changes.
---

## Player and inventories {#data}

```js
const actor = game.actor();                       // actor.hp.value, actor.money.value, …
const inventory = game.inventory('actor');        // { items, info }

const result = await game.act('move', id, { to: 'box' });   // { ok, error }
const details = await game.item(id);              // adds desc, upgrades

game.t('st_ui_trade');                            // a signal with a localized string
game.key('kUSE');                                 // a signal with the name of a key
```

| Source | Fields |
|---|---|
| `game.actor()` | `hp`, `stamina`, `radiation`, `bleeding`, `psy`, `satiety`, `thirst`, `sleep`, `money`, `weight`, `max_weight`, `overweight`, `name`, `community`, `community_name`, `rank`, `reputation`, `level`, `level_id`, `time`, `alive` |
| `game.inventory(id).items` | A collection of items |
| `game.inventory(id).info` | `money`, `weight`, `max_weight`, `owner`, `loaded`, `error` |

The `game.act` function supports the actions `use`, `drop`, `move`, `equip`, `unequip` and `unload`.

::: note Addon permissions
Calling `game.act` from a page of an addon requires the `inventory.write` permission. If the player has not answered the request yet, use SDK functions such as `game.actor.transfer(...)`: they wait for the player's decision.
:::

## Item {#item}

| Field | Description |
|---|---|
| `id`, `sec` | The object identifier and section |
| `name`, `short` | The full and short names |
| `cat` | The category: `weapon`, `ammo`, `outfit`, `artefact`, `device`, `consumable`, `quest`, `misc` |
| `w`, `h`, `ico` | The size in cells and the icon position in the atlas |
| `weight`, `cost` | The weight and price |
| `cond` | The condition, from 0 to 1 |
| `count`, `uses`, `max_uses` | The number of rounds in a pack, the remaining and maximum number of uses |
| `mag` | The magazine: `{ n, max }` |
| `upg` | The number of installed upgrades |
| `slot`, `belt`, `quest` | The equipment slot, placement on the belt, whether it is a quest item |
| `desc`, `upgrades` | The description and list of upgrades. Returned only by `game.item(id)` |

## Data updates {#latency}

The game sends changes in the next frame after an event, for example when an item is received or used. Values without events, such as wear, are checked every two seconds.

Actions are shown on the page immediately, without waiting for the game. If the game rejects an action, the previous state is restored. To wait for confirmation, pass `{ optimistic: false }`.

When a window opens, the last known data is used, and the current data arrives in the next frame.

## Data in Lua {#lua}

```lua
webui_kit.actor()                                             -- player data
webui_kit.item(obj, { upgrades = true, desc = true })         -- item data
webui_kit.inventory(owner_or_id)                              -- inventory of the player, an NPC or a box
webui_kit.act(view, { act = "move", id = 123, to = "box" })   -- an action, returns ok, err

webui_kit.allow(view, id, "box")                              -- page access to an inventory
webui_kit.forbid(view, id)

webui_kit.set_theme("pda", { ["--kit-accent"] = "#6edc82" }, view)
```

A page always has access to the player's inventory. Access to other inventories is granted by a Lua script with the `webui_kit.allow` function, whose third parameter sets the name of the inventory on the page.

Actions are performed with the same engine functions as in the original inventory. Handlers of other mods, such as `actor_on_item_use`, are called as usual.

## Exchange protocol {#protocol}

The protocol is needed only when developing pages without the UI kit or a custom Lua handler.

| Direction | Message | Purpose |
|---|---|---|
| Page → Lua | `kit.ready` with the fields `page`, `addons` | The page is initialized |
| Page → Lua | `kit.req` with the fields `rid`, `op`, `args` | A request. Operations: `actor`, `inv`, `item`, `act`, `addons`, `strings`, `keys` |
| Lua → page | `kit.res` with the fields `rid`, `ok`, `data` or `error` | The answer to a request |
| Page → Lua | `kit.sub`, `kit.unsub` with the fields `topic`, `id`, `every` | Subscribes to `actor` or `inv` and cancels the subscription |
| Lua → page | `kit.actor` with the field `data` | Changed player values |
| Lua → page | `kit.inv` with the fields `id`, `full`, `items` or `set`, `del` | The full inventory or its changes |
| Lua → page | `kit.theme`, `kit.pad`, `kit.visible` | The theme, a gamepad button press, window visibility |
| Page → Lua | `cells` with the fields `cells`, `hover` | Cell positions for 3D models |
| Lua → page | `i3d`, `no3d` | Displayed models and sections without models |

The `kit.actor` and `kit.inv` messages contain a sequence number `v`. If a number is missed, the page subscribes again and receives the full data. An empty Lua table is sent as the object `{}` and not as an array.
