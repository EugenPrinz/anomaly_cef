---
title: Using the JS SDK
description: The webui JS SDK for S.T.A.L.K.E.R. Anomaly - calling game functions, objects, events, storage, error handling, limits, testing in a browser.
lead: The JS SDK provides pages with {{functions}} functions of the game. The names correspond to Lua functions. Only functions from an approved list are available, and each call is checked by the game.
---

## Calling functions

@same 1

Functions return promises, because the answer comes from the game process. A function can also be called by name: `game.call('actor.money')`.

The arguments, permissions and limits of each function are given in the [reference](wiki:sdk-reference).

## Game objects

Items, NPCs and boxes are represented by references with an identifier:

```js
const target = await game.level.get_target_obj();
if (target) {
	console.log(target.id, target.sec);         // available at once
	console.log(await target.health());         // a request to the game
}
const same = game.object(target.id);
```

An object can disappear between calls. In this case the call fails with the `E_NOT_FOUND` error.

## Batch calls

@same 3

A batch is sent as one message and contains up to 64 calls. Each result has the form `{ ok: true, data }` or `{ ok: false, error }`: an error in one call does not affect the others.

## Events

```js
const off = game.on('money_change', (e) => console.log(e.delta));
off();   // unsubscribe
```

The full list of events is given in the [reference](wiki:sdk-reference#events). To display health, money and the contents of the inventory, use the [data subscriptions](wiki:kit-data) `game.actor()` and `game.inventory('actor')`.

## Storage

@same 5

The storage requires the `storage` permission. The data is written to the saved game separately for each addon.

| Limit | Value |
|---|---|
| Size of one value in JSON | 16 KB |
| Total size of addon data | 256 KB |
| Number of keys | 256 |

## Error handling

@same 6

The error codes are described in [FAQ and troubleshooting](wiki:faq#addon).

## Limits

- An addon can make up to 120 calls a second.
- Functions that change the state of the game have their own limits. They are listed in the reference.
- For data that is needed constantly, use subscriptions instead of periodic requests.

## Testing in a browser

When a page is opened outside the game, a simulation answers the calls. It follows the same rules: it checks permissions and arguments and returns the same error codes. Its behaviour is set by address parameters:

| Parameter | Action |
|---|---|
| `?perms=storage,money.write` | Grants only the given permissions and the reading permissions |
| `?ask=money.write` | Shows a request for the given permissions |
| `?debug=1` | Writes all messages to the browser console |

@demo src="kit/examples/lockpick/lockpick.html?perms=money.write,ui.notify,storage" addr="https://webui.local/addons/lockpick/lockpick.html" poster="lockpick.webp" caption="The lock picking mini-game uses the JS SDK for rewards, notifications and high scores." w=900 h=560

The source code of the example is in the [`kit/examples/lockpick`](repo:mods/webui/gamedata/webui/kit/examples/lockpick) folder.

## Autocompletion in the editor {#types}

The file [`kit/game.d.ts`](repo:mods/webui/gamedata/webui/kit/game.d.ts) contains type definitions for all functions. To use it in VS Code, create a `jsconfig.json` file in the addon folder:

@same 7

## Custom Lua functions {#lua}

If the SDK does not have the function you need, it can be registered in a Lua script of the addon:

@same 8

A page calls the function as `game.call('my_addon.weather')`. The `owner` parameter restricts access to pages of the given addon and pages of the game. For custom events, use the `webui_kit_api.register_event` and `emit_event` functions.
