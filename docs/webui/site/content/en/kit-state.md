---
title: State and focus
description: State management in the webui UI kit - signals, computed values, collections, keyboard and gamepad navigation.
lead: The state of a page is stored in signals, that is, observable values. When a signal changes, only the elements bound to it are updated.
---

## Signals {#state}

```js
import { signal, computed, effect, batch, store, collection } from '/kit/js/kit.js';

const health = signal(0.8);
health.value = 0.5;                                  // change the value
const percent = computed(() => Math.round(health.value * 100));
effect(() => bar.kitSet(health.value));              // runs on every change

batch(() => { a.value = 1; b.value = 2; });          // one update for two changes

const state = store({ money: 0 });                   // a separate signal for each key
state.set({ money: 500 });

const items = collection((item) => item.id);         // a set of objects with unique keys
items.reset(list);
items.patch(changed, removedIds);
```

| Function | Purpose |
|---|---|
| `signal(value)` | An observable value. The `peek()` method reads it without subscribing |
| `computed(fn)` | A value calculated from other signals |
| `effect(fn)` | A function that runs when the signals it has read change |
| `batch(fn)` | Combines several changes into one update |
| `store(object)` | An object in which each key is a signal |
| `collection(key)` | A set of objects. The `list` and `itemGrid` components update only the changed elements |

The `h()` function and components accept signals in properties and content:

@same 2

Changes made in the same event loop turn are applied together. Bind signals to individual elements, such as text or an attribute, and not to a whole window. For data sets use `list` and `itemGrid`: creating elements inside `effect` causes unnecessary updates.

## Keyboard and gamepad {#focus}

The UI kit provides navigation without a mouse for all components.

| Action | Keyboard | Gamepad |
|---|---|---|
| Move to the nearest element | Arrow keys | D-pad, left stick |
| Activate | `Enter`, `Space` | A |
| Close the top layer or window | `Esc` | B |
| Context menu | Menu key, `Shift+F10` | X |
| Use an item in a grid | `E` | Y |
| Switch tabs | — | LB, RB |
| Scroll a list | `PgUp`, `PgDn` | LT, RT |

In an open dialog, the focus does not leave its bounds. The focus frame is displayed only when a keyboard or gamepad is used.

::: note Gamepad support
Gamepad data comes from the Gamepad API of the browser. A Lua script can also send a button press with the message `{ type = "kit.pad", button = "a" }`.
:::
