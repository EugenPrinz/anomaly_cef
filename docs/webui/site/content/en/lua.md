---
title: Engine Lua API
description: The webui Lua API for S.T.A.L.K.E.R. Anomaly - page control, messages, frame synchronization, 3D models, pages in the world, effects.
lead: The Lua API is intended for tasks that the JS SDK does not cover: pages on models in the game world, porting of original windows, displaying 3D models and interaction with other scripts.
---

## Example {#example}

@same 1

On the page, use the methods `kit.bridge.send('hello')` and `kit.bridge.on('answer', fn)`.

## The `webui` module {#webui}

The first parameter of most functions is the name of a view, that is, of a browser instance. The name consists of the characters `[a-z0-9_-]` and is up to 48 characters long. A page is specified by its path relative to `gamedata\webui\`.

### Pages and input {#views}

| Function | Description |
|---|---|
| `webui.available()` | Returns `true` if the browser is available. The first call starts it |
| `webui.last_error()` | The reason why the browser is not available |
| `webui.open(name, page)` | Opens a page the size of the screen. The page is 1080 CSS pixels high at any resolution |
| `webui.open(name, page, w, h)` | Opens a page of the given size, from 16 to 4096 pixels. Used for models |
| `webui.close(name)`, `webui.is_open(name)` | Closes a page; checks whether it is open |
| `webui.navigate(name, page)`, `webui.reload(name)` | Opens another page; reloads the current one |
| `webui.hud(name, on)` | Displays a page over the level, under the game interface |
| `webui.menu(name, on)` | Displays a page over the main menu |
| `webui.focus(name, on)`, `webui.is_focused(name)` | Passes the mouse and keyboard to a page; checks whether it has the focus |
| `webui.keep_esc(name, on)` | Passes the `Esc` key to the page without removing the focus |
| `webui.hidden(name, on)` | Hides a page without closing it |
| `webui.frame_rate(name, n)` | Limits the frame rate of a page, from 1 to 240. The value 0 restores the default |

### Data exchange {#messages}

| Function | Description |
|---|---|
| `webui.send(name, json)` | Sends a JSON string to a page. In scripts, [`webui_bridge.send`](#bridge) is more convenient |
| `webui.eval(name, js)` | Runs JavaScript code on a page |
| `webui.url(page)`, `webui.page_url(name)` | The full address of a page; the address open in the given view |

### Windows and addons {#registry}

| Function | Description |
|---|---|
| `webui.mode()`, `webui.set_mode("web"\|"native")` | The interface mode |
| `webui.window_mode(id)`, `webui.set_window_mode(id, mode)` | The mode of a single window. An empty string returns it to the common mode |
| `webui.route(id)` | The page to open for a window, or an empty string if the original window is used |
| `webui.window_page(id)` | The page registered for a window, regardless of the mode |
| `webui.register_window(id, page, priority, addon)` | Registers a window page. To cancel, use `webui.unregister_window(id)` |
| `webui.addons()`, `webui.windows()`, `webui.conflicts()` | Information about addons, windows and conflicts in JSON |
| `webui.addon_enabled(folder)`, `webui.set_addon_enabled(folder, on)` | The state of an addon |
| `webui.addon_of(url)` | The folder of the addon to which a page belongs |
| `webui.permission(addon, perm)`, `webui.set_permission(addon, perm, state)` | A permission of an addon |
| `webui.reload_addons()` | Reads the manifests again and reloads pages |
| `webui.api_version()` | The API version |

### Diagnostics {#diagnostics}

| Function | Description |
|---|---|
| `webui.views()` | The list of open views in JSON |
| `webui.stats(name)` | Counters of frames and paint time |
| `webui.paint_mode(name)` | The current paint mode |
| `webui.debug()` | Returns `true` if the game was started with the `-dbg` switch |
| `webui.devtools(name)` | Opens DevTools |

## The `webui_bridge` module {#bridge}

The module converts messages between Lua tables and JSON and calls the registered handlers.

```lua
webui_bridge.on("my_page", function(msg, raw, seq) end)       -- messages from the page
webui_bridge.on_events("my_page", function(kind, data) end)   -- view events
webui_bridge.send("my_page", { type = "hello", items = { 1, 2 } })
webui_bridge.open_window("inventory", { web = open_page, native = open_native })
```

| Event | When it occurs |
|---|---|
| `loaded` | The page is loaded and ready to receive messages |
| `load_error` | The page failed to load |
| `blur` | The page returned the input to the game |
| `closed` | The view is closed |
| `reloaded` | The pages were reloaded with the `webui_reload` command |

Messages and events of all views can be received through game callbacks:

@same 3

| Function | Description |
|---|---|
| `webui_bridge.source(view)` | The addon whose page sent the message being handled |
| `webui_bridge.context(view)` | Full information about the sender: view, addon, address, permissions |
| `webui_bridge.permitted(view, perm)` | Checks a permission of the page |

Lua strings use the Windows-1251 encoding. Conversion to and from UTF-8 is automatic.

## The `window.webui` object {#js}

The object is available on each page opened in the game. Pages based on the UI kit do not need to use it directly.

```js
webui.on((msg) => { /* a message from Lua */ });
webui.send({ type: 'buy', id });
webui.sendFrame({ type: 'cells', cells });   // a message bound to a frame of the page
webui.blur();                                // return the input to the game
webui.close();                               // close the page
```

The object does not exist in an ordinary browser. Check for it if the page must also open outside the game.

## Frame synchronization {#frames}

If a Lua script displays objects linked to page elements, their positions must change at the same time. For this purpose the page sends data with the `sendFrame` method, which binds a message to a frame:

1. The page changes its markup and calls `sendFrame` in the same task, for example in `requestAnimationFrame`.
2. The Lua script receives the message with the number `seq`.
3. When the corresponding frame appears on the screen, the `webui_bridge.on_frame(name, fn)` handler is called with the same number.

CSS animations of `transform` and `opacity` are not bound to frames. Do not use them to move elements that models follow. The frame number is transferred through a 2×2 pixel area in the top left corner of the page, so do not place significant elements there.

| Function | Description |
|---|---|
| `webui.frame_seq(name)` | The number of the page frame shown on the screen |
| `webui.frame_sync(name, on)` | Allows a page frame to be delayed, by up to two game frames, until its message is received |

## 3D models in cells {#icons3d}

The `webui_icons3d` module displays item models in areas of a page, for example in the [item grid](wiki:kit-grid#models).

@same 5

A cell is described by a table `{ k, sec, x, y, w, h }`: a key, an item section and a position in fractions of the screen. Call `icons:reset()` on the `loaded` event and `icons:destroy()` when the page closes.

In DirectX 11, models are displayed with their own camera and lighting, so the time of day, weather and post-processing do not affect them. A model is automatically rotated and scaled to fit its cell. Loading runs in the background: until a model is ready, the page shows an icon.

For individual models, use the functions `webui.preview_set(view, key, visual)`, `preview_place`, `preview_rotate`, `preview_light`, `preview_remove` and `preview_clear`. The `webui.preview_available()` function checks whether they are supported.

## Pages and elements in the game world {#world}

| Function | Description |
|---|---|
| `webui.texture(name)` | The name of the page texture for `obj:set_shader(id, shader, texture, false)` |
| `webui.world_surface(view, origin, du, dv)` | Links a page to a plane in the world so that it receives mouse events. `origin` is the position of the top left corner, `du` and `dv` are the width and height vectors |
| `webui.world_hit(view)` | The point of the page under the cursor |
| `webui.anchors(view, list)` | Sends the screen coordinates of up to 32 world points to the page in each frame |
| `webui.pin(view, key, x, y, w, h, ax, ay)` | Attaches an area of the page to a world point. To cancel, use `webui.unpin(view, key)` |
| `webui.set_dof(near, focus, far)`, `webui.restore_dof()` | Depth of field |
| `webui.model_radius(path)`, `model_size`, `model_center` | Model dimensions |

A point for `webui.anchors` is set by an object or by coordinates:

@same 6

The page receives the message `{ type: 'anchors', a: [[key, x, y, dist, flags], …] }`. Coordinates are in CSS pixels, the distance is in metres. The `flags` field is a sum of values: 1, the point is on the screen; 2, it is in the line of sight; 4, the object does not exist; 8, the object can be used.

## Screen effects {#effects}

Calling effects from a page requires the `screen.fx` and `camera.fx` permissions. They are granted without a request. The effects stop when the page closes or the addon is turned off.

| Function | Description |
|---|---|
| `webui.pp_set(view, slot, params, fade_ms)` | Post-processing with a smooth transition. Each page has four slots, from 0 to 3. Parameters: `blur`, `gray`, `duality`, `noise`, `color_base`, `color_gray`, `color_add` |
| `webui.pp_clear(view, slot, fade_ms)` | Cancels an effect. A `slot` value of -1 cancels all effects of the page |
| `webui.displace(map_view, strength)` | Distorts the frame using a map painted by a separate page. The R and G channels set the offset, B the blur, A the mask. Requires DirectX 11 and the distortion option |
| `webui.cam_shake(view, amplitude, period_ms, duration_ms)` | Camera shake of up to 1.5°. Does not affect controls and aiming |

## Loading screen {#loading}

A page registered for the `loading` window is displayed instead of the original loading screen. It receives the messages `load.begin`, `load.stage`, `load.tip`, `load.level`, `load.precache`, `load.wait_key`, `load.dismissed` and `load.end`. When loading is finished, the page sends `load.done` to close the screen. If the message is not received, the screen closes automatically after 800 ms. Once the screen is gone, the page receives `load.hidden`: from then on it may prepare the background of the next load.
