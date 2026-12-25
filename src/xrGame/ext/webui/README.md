# webui — HTML/CSS/JS pages in the engine

`[ext:webui]`: a page of an off-screen Chromium (CEF) draws into the texture `$webui$<view>`. The engine shows that
texture over the screen (in a level and in the main menu), gives the page the mouse and the keyboard when asked, and
any model can wear it in the world. Lua drives it all; the page talks to Lua through `window.webui`.

Core v2 (this): the frames of a page and what Lua draws for it (3D models) reach the screen in the same game frame;
the pixels go to the renderer without the main thread copying them; pages in the main menu; two UI modes (web /
native) with a routing helper; an addon registry (pages for windows, HUD widgets, page extensions, themes) with load
order, conflicts and hot reload. The whole addon API (engine + Lua + JS) is specified in
[`docs\webui\addon_api.md`](../../../../docs/webui/addon_api.md).

## For mod makers

### Lua: the module `webui` (the engine)

| Call | What it does |
|---|---|
| `webui.available()` | `true` once the browser runs (the first call starts it); `false` without `bin\cef\` |
| `webui.last_error()` | why it is not available |
| `webui.open(name, page)` | a view the size of the screen; the page lays out **1080 CSS px tall** at any resolution |
| `webui.open(name, page, w, h)` | a view of `w`×`h` pixels (16..4096), for models: CSS px = pixels |
| `webui.close(name)` / `webui.is_open(name)` | |
| `webui.navigate(name, page)` / `webui.reload(name)` | another page in the view / the same page again from the disk |
| `webui.hud(name, true/false)` | draw the view over the whole screen in a level, under the game UI |
| `webui.menu(name, true/false)` | draw the view over the main menu (works with no level too) |
| `webui.focus(name, true/false)` | the view takes the mouse and the keyboard (the game cursor shows; **Esc** gives them back); in a level and in the main menu |
| `webui.is_focused(name)` | |
| `webui.send(name, json)` | a JSON string to the page (`webui.on` handlers there get the parsed value) |
| `webui.eval(name, js)` | run JS in the page |
| `webui.devtools(name)` | DevTools of the view, in a window of its own |
| `webui.texture(name)` | `"$webui$<name>"`, for `obj:set_shader(id, shader, webui.texture(name), false)` |
| `webui.url(page)` | the URL a page becomes |
| `webui.frame_seq(name)` | the frame tag (`sendFrame`) of the page frame on the screen in this game frame, 0 - none |
| `webui.frame_sync(name, true/false)` | Lua draws for the frames of this view (3D cells): a frame the page sent with `sendFrame(m, {hold: true})` waits, at most 2 game frames, until its message is with Lua. Off by default (a page without 3D never waits); `webui_icons3d` turns it on itself. Pages ask the hold only for moves of models already on the screen (drag, scroll, resize): new cells (an open, a tab, new items) show a spinner and never make a frame wait |
| `webui.hidden(name, true/false)` | a view kept loaded but not seen: no frames, no `requestAnimationFrame`; show it again with `false`. With `webui_game_frames 1` the browser keeps what it painted, so it is shown at once; its timers go on, and the page hears `{type:"webui.hidden", on}` (the kit turns it into `document.hidden` and `visibilitychange`). New data repaints a hidden page at most 4 times a second |
| `webui.paint_mode(name)` | `"cpu"`, `"shared"` or `"gpu"`: how the pixels of the view reach the renderer |
| `webui.stats(name)` | JSON: paints, browser thread ms, shown/held/dropped frames, main thread ms of the view |
| `webui.in_menu()` | the main menu is shown |
| `webui.mode()` / `webui.set_mode("web"/"native")` | the UI mode of the game (console `webui_mode`) |
| `webui.window_mode(id)` / `webui.set_window_mode(id, "web"/"native"/"")` | the mode of one window ("" - the game's) |
| `webui.route(id)` | the page to open for window `id`, or `""` for the native window (see "Modes") |
| `webui.window_page(id)` | the page registered for window `id` whatever the mode, `""` - none |
| `webui.register_window(id, page[, priority, addon])` / `webui.unregister_window(id)` | a page for a window from Lua |
| `webui.addons()` / `webui.windows()` / `webui.conflicts()` | the registry as JSON (`webui_bridge.addons()` ... decode it) |
| `webui.reload_addons()` | the registry again and every page reloaded (as `webui_reload`) |
| `webui.api_version()` | 2 |
| `webui.page_url(name)` / `webui.addon_of(url)` | the URL in a view now / its addon (`addons/<folder>/...` → folder, other pages → `"core"`) |
| `webui.permission(addon, perm)` / `webui.set_permission(addon, perm, "on"/"off"/"")` | the effective permission / the player's switch (as `webui_permission`) |
| `webui.addons()` `dialogs` | per addon `[{ name, text, answer, window, who, reach }]` from its `[dialog]` / `[dialog:<name>]` sections (text, answer UTF-8 → cp1251; who stalker/trader/any; reach 1..50 m, default 6; at most 16): the kit's DXML script turns them into talk phrases that open the window |
| `webui.anchors(view, list)` | world points the engine projects each frame (after the camera) and sends to the page itself, no Lua per frame (`webui_anchors.cpp`): list `{ {key, id, bone \| center = true, up, los, use} \| {key, pos = vector \| {x, y, z}, up, los}, ... }`, at most 32, nil / {} clears. The page gets `{type: "anchors", f: frame, a: [[key, x, y, dist, flags], ...]}`: x, y in the view's CSS px (clamped when off screen; behind the camera mirrored), dist m; flags 1 on the screen, 2 line of sight (rays camera → point, at most 4 a frame in turn, the object itself does not block), 4 the object is gone, 8 usable now (`use`, it is what the actor looks at). Not sent to a hidden view; cleared with the view and on reload |
| the web loading screen | the page routed for the window id `loading` waits in the hidden view `webui-loading`. At the first LoadBegin it is shown and drawn over the native loading screen (native until its first new frame) in LoadDraw and the precache frames (`x_ray.cpp`, `device.cpp`, `[ext:webui]`), its textures answered there too; the page gets `load.begin / load.stage / load.tip / load.level / load.precache / load.wait_key / load.dismissed / load.end / load.hidden` (UTF-8, `t` ms since begin). When the native screen goes it stays over the game until the page sends `load.done` (or 800 ms), then hides. A blocking stage presents at its LoadDraw only (the stage rate). Log: `~ webui: loading screen: N ms total, presents P, the longest gap G ms` |
| `webui.world_surface(view, origin, du, dv)` / `(view, nil)` | the page is on a model in the world: origin - the world point of its pixel (0,0), du / dv - the world vectors to (w,0) and (0,h) (not necessarily orthogonal; call it each frame if the model moves). Focused, the view is not drawn on the screen and each mouse event is a ray from the camera through the cursor on that plane: on the page - its CSS pixel, off it - a mouse leave (presses dropped, releases kept). `webui.world_hit(view)` - vector(u, v, 1 on the page \| 0) of the last ray |
| `webui.pin(view, key, x, y, w, h, ax, ay)` | a cell of the page (CSS px) drawn with its point (ax, ay; fractions of the cell) at the anchor `key` of the same view (`webui.anchors`) in the same game frame - no lag on fast turns; hidden when the anchor is off the screen, out of sight or gone. Pinning a key again changes its cell; `webui.unpin(view[, key])`; `webui.pin_scale(view, key, ref_dist)` scales it by ref_dist / distance (0.35..1.5); `webui.pin_atlas(view, x, y, w, h)` - the part of the page with the cards, not drawn in place (the rest of the page draws as usual). At most 32 per view; cleared on reload |
| `webui.pda_screen(view, on)` | the page of view is the screen of the 3D PDA in the hands: Level.cpp draws it into the PDA's target instead of the native window (`[ext:webui]`), the mouse on the PDA (the native cursor, clamped to its screen) goes to it instead of the native widgets, the keys go to it and to the PDA as before; not drawn over the screen meanwhile, Esc kept (the PDA closes as usual). While a text field of a page or of a site has the focus, a key only types: `webui::type_key` (Level_input.cpp, `[ext:webui]`) takes it before the scripts (`on_key_press`), the game's actions and the movement; Esc, F1-F12, the console and the screenshot stay the game's |
| `webui.keep_esc(view, on)` | Esc goes to the page only, the focus stays (the page gives the input back with `webui.blur()`) |
| `webui.pp_set(view, slot, params, fade_ms)` / `webui.pp_clear(view, slot, fade_ms)` | the game's post-process per view (`webui_fx.cpp`): slot 0..3, params `{ blur, gray, duality = {h, v}, noise = {intensity, grain, fps}, color_base / color_gray / color_add = {r, g, b} }` (missing = neutral, clamped), faded from what is on the screen; summed like the game's own effectors (one effector of ours in the actor's camera); slot -1 clears all of the view. A level only |
| `webui.displace(map_view, strength)` | the page of `map_view` (a small view of its own, not hud) is the displacement of the frame: R,G offset (0.5 none), B blur, A mask, times strength 0..1 (0 off). Drawn into the game's distortion mask before the frame is combined (`r4_rendertarget_phase_combine.cpp`, `[ext:webui]`; `shaders\r3\webui_displace`): one quad, no pass of its own; needs the distortion option on; DX11. One map at a time |
| `webui.cam_shake(view, amplitude, period_ms, duration_ms)` | the camera turned by a smooth noise, ±1.5° at most (amplitude 0..1), period 20..2000 ms, 50..5000 ms long, out over the last 30%; no input or aim touched; one per view, 0 stops it |
| `webui.frame_rate(view, n)` / `webui.frame_rate(view)` | the most frames a second of a view: 1..the screen's refresh rate (over 60 on a fast screen), 240 at most; 0 - back to `[addon] fps` of its page's addon, else the default (the screen's rate up to 60). Above 60 only in the gpu paint mode (a CEF limit); a lower rate costs less (HUD effects at 30) |
| `webui.save_warm(name)` / `webui.save_warm_state(name)` | a thread reads and unpacks a saved game ahead; `CSavedGameWrapper(name)` takes it then (without it: tens of ms on the main thread). The state: 0 none, 1 being read, 2 ready, 3 failed |
| built-in addons | the folders `menu`, `pda`, `tutorial` (kBuiltinAddons in webui.cpp; the manifest's `builtin = 1` alone gives nothing): `builtin = true` in `webui.addons()`; only they may declare `addons.manage addons.host ui.windows tasks.write options.write saves.write game.control` (on when declared, never asked; another addon declaring one is refused at registration with a log line); switchable off like any addon |
| `webui.addon_enabled(folder)` / `webui.set_addon_enabled(folder, on)` | the player's switch of a whole addon (as `webui_addon`): off - listed by `webui.addons()` with `enabled = false`, nothing of it loaded (windows, HUD, extends, theme, module, hosts), all its permissions "off". Applied at the next update (the registry and every page again, one reload for all the switches of a frame), then `on_webui_event("", "addons", '{"folder":true,...}')` - scripts with a native fallback switch back on it. A permission switched (`webui_permission`, `set_permission`): `on_webui_event("", "permission", "<addon> <perm> <state now>")` |
| `webui.site_open(view, site, query, x, y, w, h, via)` | a whole site (`youtube`, `google`) in a browser of its own over a rect (CSS px) of the page: "" or why not (`args`, `permission`, `undeclared`, `failed`). `query`: a search, "" - the home page, `v=<id>` - a video of YouTube. `via`: the addon whose module runs in a page that hosts others (the PDA), "" - the addon of the page. The page hears `{type:"webui.site"}` |
| `webui.site_rect(view, x, y, w, h)` / `webui.site_go(view, what)` / `webui.site_show(view, on)` / `webui.site_close(view)` | moves it; back, forward, reload, stop, home; puts it away for a while (its video is paused, no sound); closes it |
| `webui.debug()` | the game runs with `-dbg` (DevTools, the audit of SDK calls) |
| `webui.views()` | the open views as JSON |
| `webui.model_radius/size/center(path)` | the bounds of a model `meshes\<path>.ogf` (0 / zeros - none or not a skeleton model) |
| `webui.set_dof(near, focus, far)` / `webui.restore_dof()` | the depth of field of the frame (the world blurs behind a page) |

`name`: `[a-z0-9_-]`, up to 48 characters. `page`: a path under `gamedata\webui\` (it is served as
`https://webui.local/<path>`, so `fetch`, modules, fonts and images by relative paths work), or any full URL.
Window ids: `[a-z0-9_.:-]`, up to 64 (`inventory`, `trade`, `pda`, `main_menu`, `hud:compass`, `lua:ui_workshop`,
`my_addon.stash`; the names of the game's windows come from `docs\webui\ui_catalog.md`).

### Lua: `webui_bridge.script` (the mod)

```lua
webui_bridge.on("mymod", function(msg, raw, seq) ... end)    -- msg: the decoded JSON of webui.send/sendFrame of the page
webui_bridge.on_events("mymod", function(kind, data) end)    -- "loaded", "load_error", "blur", "closed", "reloaded"
webui_bridge.on_frame("mymod", function(seq) end, "mykey")   -- the page frame with this tag is on the screen now
webui_bridge.send("mymod", { type = "hello", items = {1, 2} }) -- a Lua value to the page as JSON
webui_bridge.open_window("inventory", { web = function(page) ... end, native = function() ... end })
webui_bridge.route(id), webui_bridge.addons(), webui_bridge.windows(), webui_bridge.conflicts(),
webui_bridge.addons_for_page(page)                           -- the JS modules of the addons for a kit page
webui_bridge.context(view)  -- { view, addon, url, ns, debug, perms } of the message being handled (the JS SDK dispatcher)
webui_bridge.source(view), webui_bridge.permitted(view, perm), webui_bridge.audit(view, fn, ok, detail)
webui_bridge.register_api(catalog, call), webui_bridge.api_catalog()
-- or callbacks for all views (call webui_bridge.ensure_callbacks() before registering):
RegisterScriptCallback("on_webui_message", function(name, msg, raw, seq) end) -- webui_bridge.source(name): who sent it
RegisterScriptCallback("on_webui_event", function(name, kind, data) end)
```

Strings cross in the code page of the game (1251); the engine converts them to and from UTF-8 for the pages.

### Lua: `webui_icons3d.script` — live 3D models in the cells of a page

```lua
local icons = webui_icons3d.new("inv", { on_missing = function(sec) end })   -- options: see the top of the script
webui_bridge.on("inv", function(m, raw, seq)
	if m.type == "cells" then icons:layout(seq, m.cells, m.hover) end         -- cells: { k, sec|visual, x, y, w, h }
end)
-- each frame (actor_on_update): icons:update()  - the lights follow the camera
-- icons:clear(), icons:reset() (on "loaded"), icons:destroy(), icons:count(), icons:stats()
```

**Studio preview (DX11).** With `webui.preview_available()` the models are not in the world at all: the renderer
(`Layers\xrRenderDX10\webui_preview.cpp`) draws them in the UI pass right under the page, each into its cell of a
target of its own with a camera of its own (a 20° lens framed to the rotated box of the model, 88% of the cell,
scissored to it), shaded by the mod's script shader `shaders\r3\webui_preview*` (base + bump of the model, a key /
fill / rim rig and a constant ambient, alpha test for `aref` models; rigid and 1-4 bone skinned models, the vertex
shader compiled per skinning mode). No sun, fog, rain, night, tonemapping, bloom or DOF reach them, and the page frame
and the models are drawn in the same UI draw. Lua: `webui.preview_set(view, key, visual)`,
`preview_place(view, key, x, y, w, h)` (fractions), `preview_rotate(view, key, heading, pitch, bank)`,
`preview_light(view, key, k)`, `preview_remove`, `preview_clear`;
`preview_camera(view, key, dist, px, py)` puts the center of the model (`webui.model_center`) at that point (meters: x
right, y up, z forward) instead of framing it to its cell - a zoom and a pan for a big view, `dist` 0 frames it again;
`preview_bone_visible(view, key, bone, on)` hides or shows a part of the model of this cell (an addon that is not on the
weapon), also before it is loaded; `webui.model_bone(path, bone)` is the place of a bone in the axes of the model, or nil; `webui_icons3d` uses them itself (same API for the
pages). `preview_set` never loads in the frame that asks: it gives 1 when the model is already loaded (a pool of the
models of closed cells, by path: a reopen or a tab back costs nothing), 0 when it is queued - the queue loads ~4 ms
a game frame (at least one model), and `webui_bridge.on_preview(view, fn(key, ok), id)` says when (then `fn(nil)` once
for the frame) - and -1 when refused. `preview_auto(view, key, pitch, yaw)` turns a model by its own box once loaded
(the turn `webui_icons3d` computed in Lua), `preview_prewarm(visual)` loads one into the pool ahead:
`webui_icons3d` prewarms the player's things after the level loads and each thing taken, and sends "i3d" only with the
cells whose models are on the screen (the kit shows a spinner in the rest). On DX8-DX10 the renderer has no studio: the page is told `i3d { off }` and shows the icons of the game (`Icons.flat`). With `opts.studio = false`, the old path: each cell gets a camera-attached `script_attachment`
with the world model of the item, drawn in the HUD pass under the page. The model is turned by its box axes (the longest along the long side of the cell, the thinnest toward the
camera, then a small tilt), scaled and moved until its projected box fills the cell (`fill`), and lit by a key light
of its own plus one dim fill (`lights = "cell" | "shared" | "none"`); the hovered cell gets a brighter key light,
nothing spins. Layouts sent with `sendFrame` apply in the game frame that shows them.

### JS: `window.webui` (in every page of a view)

```js
webui.on(msg => { ... });           // what Lua sends
webui.send({ type: 'buy', id });    // to Lua (objects go as JSON, strings as they are)
webui.recvInfo();                   // the last message from the game: { at (ms since 1970, when this process got it), bytes, str_ms, parse_ms }
webui.sendFrame({ type: 'cells', cells }, { hold }); // the same, tagged with the frame that shows the page as it is now;
                                    // hold: the frame may wait (≤2 game frames) for Lua - only for moves of models on screen
webui.blur();                       // give the mouse and the keyboard back to the game
webui.close();                      // close this view
```

A page opened in a plain browser has no `window.webui`: check for it to preview the page outside the game.

### Example

```lua
webui.open("shop", "mymod/shop.html")
webui.hud("shop", true)
webui.focus("shop", true)
webui_bridge.on("shop", function(m) if m and m.type == "buy" then ... end end)
```

The demos and the debug keys are in `mods\webui_demo\` (never in a release): Home - the screen page, End - a page on the object
under the crosshair, Scroll Lock - the showcase of the UI kit.

### Frame sync: page and Lua in the same frame

The page sends what Lua must draw for a frame with `webui.sendFrame(msg)`. The shim gives the message a number (1, 2,
...) and paints it into the 2×2 CSS pixels in the top left corner of the page (an opaque color; the engine reads it out
of each frame and paints the corner over with the pixels next to it, so nobody sees it). At the start of each game
frame, before the level and Lua update:

1. the messages of the pages go to Lua (`webui_bridge.on`, with `seq`);
2. each view latches the newest finished frame; a frame whose tag is newer than the newest message Lua got is held
   back one more game frame (the message comes right after it), at most 30 times;
3. for each view whose shown tag changed Lua hears `webui_bridge.on_frame(name, seq)`.

The renderer then shows exactly the latched frame in this game frame, so models placed in `on_frame` and the page move
together. Rules for the page: send with `sendFrame` from the same task that changed the DOM (`requestAnimationFrame`,
an event, a timer: anything that runs before the next paint), only when something changed. Scrolling runs on the main
thread of the page (`--disable-threaded-scrolling`), so a scroll is seen by `requestAnimationFrame` in the frame that
shows it. CSS animations of `transform`/`opacity` run on the compositor and are not tagged: do not move cells with them.

### Frames of the pages (`webui_game_frames`)

In the `gpu` mode a view is made with `external_begin_frame_enabled`: it paints when the game says so. The main thread
sends everything of its frame (Lua, the anchors, the input), then `webui_backend::begin_frames()` gives a BeginFrame to
the views that are due: at once after a message, an input or a show, otherwise up to the view's frame rate (a rate asked
for with `fps` / `webui.frame_rate` is never exceeded). `draw_view` takes the newest picture right before it draws it, so
a light page can show the data of the same game frame. Views with `webui.frame_sync` take it at the start of the frame as
before: their models are drawn earlier. While the game makes no frames (a load) a thread of the backend paints the views.
Measurements: `docs/webui/notes/2026-12-24_latency.md`, `tools/tests/webui_cef/latency_bench.cpp`.

### Paint modes (`webui_paint cpu|shared|gpu`)

| Mode | Pixels | The main thread |
|---|---|---|
| `cpu` | CEF paints on the CPU; the dirty rects are copied (straight alpha) into a slot | uploads the dirty rect (`UpdateSubresource`) |
| `shared` | as `cpu`, but the browser thread uploads into a D3D11 texture of its own device shared with the game (DX11: a keyed mutex; DX10 opens only textures without one, so the browser waits for its GPU before it gives the frame) | one GPU copy |
| `gpu` (default) | CEF paints on the GPU (`shared_texture_enabled`, `OnAcceleratedPaint`); a pixel shader on the browser's device copies it into the shared texture (straight alpha, the tag cleared) | one GPU copy |

`shared` and `gpu` need DX10.1 or DX11 (the renderer gives the adapter LUID, `g_webui_adapter_luid`, and opens a test
texture before the first page, `g_webui_can_open`); on DX8 and DX9, or when any of it fails, the views fall back to `cpu` (the log says why: `paint modes up to [...]`). Changing `webui_paint` makes
the open views again (the pages start again).

### Modes: web or native windows

The native windows (CUI, Lua `CUIScriptWnd`) stay. `webui_mode web|native` (console, saved in `user.ltx`, default
`web`) is the mode of the game; `webui_window <id> web|native|default` overrides it for one window (saved too).
The convention for every window a stage moves to the web:

```lua
-- where the game opens window X (a key, a callback, a monkey-patched start()):
webui_bridge.open_window("X", {
	web = function(page) ... webui.open(view, page) ... webui.focus(view, true) ... end, -- the page of X (an addon's or ours)
	native = function() ... the old code, untouched ... end,
})
```

`webui.route(id)` gives the page only when all of these hold: the mode of `id` is web, a page is registered for `id`
(by an addon or `webui.register_window`), and the browser works. Otherwise the native window opens: no page, no CEF, a
broken page (`web` raising an error) — the game stays playable. The choice is made when the window opens; switching the
mode of an open window means closing it and opening it again. C++ open points route the same way (`webui::route(id)`
in `webui.cpp`; the hooks at the open points come with the stages that move those windows).

The HUD widgets of addons (`[hud]`) follow the mode too: in native mode the engine closes the widget and its script gets
the event `closed`; back in web mode it opens again (checked 4 times a second). One widget: `webui_window hud:<name>
web|native`; the web HUD (`hud_web`) has the window id `hud`. A view that a script opens itself (the world terminal)
checks `webui.window_mode(id)`.

### Addons

`gamedata\webui\addons\<folder>\addon.ltx` (the full format: `docs\webui\addon_api.md`):

```ini
[addon]
name     = My inventory
permissions = inventory.write, storage   ; what its pages may do besides reading (docs\webui\addon_api.md §15)
sites    = youtube, google              ; whole sites over a page of the addon (webui.site_open), the same permission
hosts    = api.example.com              ; with the network permission (off until the player switches it on)
version  = 1.0
priority = 100            ; the load order: lower first; the higher wins a conflict (a tie: the later folder)
requires = 2              ; the webui API it needs (webui.api_version())
theme    = theme.css      ; CSS over the default theme of every page
module   = main.js        ; a JS module for the pages of the kit (kit/js/addons.js); pages = inventory, trade
css      = extra.css

[windows]                 ; replace / add pages of windows
inventory = inventory.html

[hud]                     ; HUD widgets: views over the HUD in a level (view name = page)
my_compass = compass.html

[extend]                  ; scripts and styles put into the page of a window, whoever gives that page
inventory = inv_extra.js, inv_extra.css
```

The engine reads the addons at the first use (and on `webui_reload`): the windows and widgets go to the one with the
highest priority, the themes and extensions of all of them apply in the load order. Every HTML page served from
`https://webui.local/` gets `<link rel="stylesheet" href="/__themes.css" data-webui-themes>` (the themes of the addons
as `@import`s) after its own styles, and the extensions of its window (`data-webui-extend`); a page opts out of the
themes with `<meta name="webui-themes" content="off">`. Conflicts go to the log (`~ webui: conflict: ...`),
`webui_list` and `webui.conflicts()`.

### Security

Pages are untrusted unless they are files of the build. What the engine enforces (details and the threat model:
`docs\webui\addon_api.md` §15):

- **origin**: `window.webui` only in frames of `https://webui.local/` (the helper), and the game drops a message of any
  other frame (`frame->GetURL()`) and any message over 1 MB;
- **sender**: each message reaches Lua with the addon of its page (`addons/<folder>/` → folder, else `core`);
- **requests and navigation**: everything but `https://webui.local/`, `data:`, `blob:`, DevTools and the hosts of
  addons whose `network` permission is on (`[addon] hosts = ...`) is cancelled — pages, `fetch`, workers alike;
- **CSP** on every response: `script-src 'self' 'wasm-unsafe-eval'` (no inline `<script>`, no `onclick=""`, no `eval`),
  `connect-src 'self'` (+ the hosts of the page's addon), no plugins, no forms;
- **permissions**: reads for everyone, the rest as `[addon] permissions` declares (undeclared: refused, never asked);
  the dangerous ones (`inventory.write money.write actor.write spawn world.write relations.write network`) are asked on first use:
  `webui_bridge.ask_permission` opens the game's own question (`core/consent.html`, view `webui-consent`, it takes the
  input: "allow always / allow once / deny", Esc or 60 s - deny); states `ask/on/off` per addon by `webui_permission`;
  `network` (hosts) works only when `on`;
- **sender**: the bridge is in the main frame only; the addon is read from the URL the document loaded with (as the
  content handler reads the path; `core` is a reserved folder); a view can not navigate itself to another addon's page;
- DevTools only with `-dbg`; no remote debugging port (the switches are cut from the command line); no downloads;
- no sandbox for the Chromium processes yet (CEF 156 needs the game to be a DLL behind `bootstrap.exe`; planned).

### Textures of the game

`https://webui.local/tex/<file>.png` (a texture by its path, `tex/ui/ui_common.png`), `tex-regions.json` (the named
regions of `configs\ui\textures_descr\*.xml`: `{version, regions: {id: {file, x, y, w, h}}}`),
`tex-region/<id>.png`, `icon/<section>.png` (the inventory icon of an item). Read through FS (archives, MO2),
DDS decoded by D3DX on a WARP device of its own and PNG by WIC, both on a worker thread (the last 6 atlases kept
decoded there); the main thread only reads the files and answers, ~4 ms a frame at most, and reads the
`textures_descr` XML a few files a frame (`tex-region/`, `tex-regions.json` wait for it). Cached until `webui_reload`.

### State of the game as CSS

Every view gets `--health`, `--radiation`, `--psy`, `--bleeding`, `--stamina` (0..1) and `--emission` (0/1) on its
`<html>`, sent by `webui_bridge` when they change (message `webui.vars`, applied by the shim).

### Console

| Command | |
|---|---|
| `webui_mode web\|native` | the UI mode (saved) |
| `webui_window <id> web\|native\|default` | the mode of one window (saved); no arguments - the list |
| `webui_paint cpu\|shared\|gpu` | how the pixels reach the renderer (saved); the open views are made again |
| `webui_reload [view]` | the addons again and every page (or one view) reloaded from the disk |
| `webui_autoreload 0\|1` | reload when a file under `gamedata\webui` changes (saved) |
| `webui_game_frames 0\|1` | 1 (default, saved): the pages paint for the frames of the game and their newest picture is taken right before it is drawn; 0: by the clock of CEF, taken at the start of a frame. The open views are made again |
| `rs_frame_latency 0..3` | an engine setting: how many finished frames may wait for the screen. 0 (default): with v-sync 1 in the main menu and 2 in the game, without it 3 as Windows does |
| `webui_preload 0\|1` | start CEF in the main menu (default 1, saved): the files of `bin\cef\` are read once at the start of the game by a thread, then CEF starts in the main menu and a hidden page (`core/warm.html`) brings the page process up, so the first window opens at once |
| `webui_bench_json [rounds]` | (a game loaded) what JSON costs for 50 / 300 / 1000 items, hop by hop: the Lua build (`webui_kit.item`), `json_encode`, cp1251 → UTF-8, IPC, the string into V8, `JSON.parse`, the page's apply, its next frame, and back for a small action; one `~ webui json bench` line per size, p50/p95 (`webui_bench_json.script`, `demo/bench_json.html`) |
| `webui_stats` | the counters since the last call into the log: game frame times, per view paints, browser thread ms, shown/held/dropped frames, main thread ms |
| `webui_list` | the views, the addons, the windows and their modes, the widgets, the conflicts |
| `webui_load_overlay 0\|1` | the web loading screen on a layer of its own over the window (DirectComposition), shown by the browser thread: no pauses while the main thread loads (on by default; not over an exclusive full screen). `0` - drawn by the main thread between the steps of the load, `load_fps` |
| `load_parallel 0\|1` | the parallel loading (`xrEngine\load_par.cpp`): every part at once, from the next load on; `docs\webui\notes\2026-12-23_parallel_loading.md`. The parts one by one (saved, all but `load_timing` off by default): `load_timing` (the lines `* [load]` of the log), `load_textures_async`, `load_disk_order`, `load_slice_prefetch\|scripts\|alife\|spawn\|update\|level`, `load_read_ahead`; `load_fps` - the frames of the loading page (30) |
| `webui_addon <folder> on\|off\|default` | the player's switch of an addon (saved, default on); no arguments - the list |
| `webui_network 0\|1` | the network of all addons at once (default 1, saved); 0 - no request leaves, whatever was allowed |
| `webui_permission <addon> <perm> on\|session\|off\|ask\|default` | the player's switch of a permission of an addon (saved); no arguments - the list |
| `webui_open <view> <page>`, `webui_close <view>`, `webui_focus <view>`, `webui_eval <view> <js>`, `webui_devtools <view>` | by hand, in a level or in the main menu (DevTools only with `-dbg`) |

`-webui_bench` on the command line: in the main menu the game runs `demo/bench.html` (the whole page changes 3 times a
second) for 8 s in each paint mode after a baseline with no page, writes `webui stats bench [...]` lines into the log
and quits. The game renders only while its window is active (`device.cpp`): keep the game window in front and do not
touch the mouse or the keyboard while it runs, or the numbers of the renderer (main thread, "drawn") stay at 0.

### Good to know

- Transparent where the page is transparent: `html, body { background: transparent }` lets the game show through.
- Pages reload from the disk each time (no cache): edit, then `webui_reload` (or `webui_autoreload 1`), or F5 in DevTools.
- `alert`, `confirm`, context menus, `window.open` do nothing (they would be windows over the game).
- `console.*` of the pages goes to the game log as `~ webui [view] ...`; load errors as `! webui [view] ...`.
- A model wears the page through its shader: `models\model` lights it like any surface (dark at night).
- The profile of the browser (cookies, `localStorage`) is `<game>\webui_cache\`, its log `appdata\logs\webui_cef.log`.
  Never under `appdata\`: the engine scans `$app_data_root$` recursively at its start, and the files of Chromium
  there crash it before the log opens.
- CEF starts in the main menu (`webui_preload`). On a cold machine `CefInitialize` takes seconds (libcef and its data,
  ~400 MB, read and scanned the first time): the log says how long the files took to read
  (`* webui: the files of CEF read in N ms`) and the start (`CEF initialized in N ms (CefInitialize X ms, ...)`). With
  `webui_preload 0` the first `webui.open` / `webui.available` starts it.
- The game log is written to the file only on a freeze, the console command `flush` and the exit (webui flushes its
  start lines itself): read a running game's log after `flush`.
- `webui_stats` also prints per view `latency p50/p95 ms`: page->game (from the `ts` of the kit's messages), queue->Lua,
  the Lua handler, input->frame, frame->screen. The events reach Lua twice a frame: at its start and at the end of the
  update, before the render.
- A game frame over 50 ms (at most two lines a second) is logged with what webui did in it: `~ webui: long frame N
  ms: models n (ms), textures ms, Lua n calls (ms; the slowest <message|event|frame|preview> <view> ms), preview draw
  ms; the rest N ms is not webui`.
- CEF starts on a thread of its own (libcef.dll loaded there, CefInitialize, the D3D11 device; CefShutdown on the same
  thread at the exit): the game never waits for it. While it starts `webui.available()` is true, views opened then
  are made when it is up, and windows routed then open native.
- `webui_stats` gives per view "input -> frame" (a click, key or wheel sent to the page → the first frame painted after
  it) and "frame -> screen" (a painted frame → the game frame that shows it): the latency of a page, split.
- The 2×2 corner of a page that uses `sendFrame` is the tag: the engine paints it over with the pixels to its right,
  so keep a detail of the page out of the 3 top left pixels.

## How it works

```
Lua webui.*  ──►  webui.cpp (xrGame, C++17)  ──►  webui_backend.h  ──►  webui_backend_cef.cpp (C++20, CEF)
                    │ frame pump (early): events → Lua,                   │ off-screen browsers on the CEF UI thread
                    │ latch → webui_bridge.on_frame                       │ OnPaint / OnAcceleratedPaint → a free slot
                    │ HUD quad / menu layer / dialog, registry, console   │ (3 per view): ready → latched
                    ▼                                                     ▼
renderer: CTexture "$webui$<view>" ◄── IWebUITextureSource (xrEngine\webui_textures.h) ◄── the latched slot
          apply_webui: a GPU copy of the shared texture (DX10, DX11), or an upload of the dirty rect (CPU)
```

- **Processes.** The game is the browser process; `bin\cef\webui_helper.exe` (`helper\`) is the renderer/GPU/utility
  subprocess and gives the pages `window.webui` (a V8 handler → a process message to the game; `sendFrame` adds the
  tag element and the number).
- **Threads.** `multi_threaded_message_loop`: CEF has its own UI thread, the main thread of the game is not touched
  (it is a COM MTA thread, `xrCore`). The input goes from the main thread through `CefBrowserHost::Send*Event`.
- **Slots.** Each view has 3 slots: the UI thread of CEF writes a free one and makes it the ready one; the frame pump
  (`REG_PRIORITY_HIGH - 1`: after the input, before the level) latches the ready one; the renderer reads only the
  latched one until the next game frame. The main thread holds the mutex of a view only to swap two indices. A slot is
  brought up to date with the rects it missed (cpu/shared) or redrawn whole on the GPU (gpu).
- **The D3D11 device of the browser** (shared/gpu) is made on the adapter of the game's device; the slots are
  `SHARED_KEYEDMUTEX` textures (legacy handles) that the renderer opens once per slot (`CTexture::m_webui_shared`) and
  copies under the keyed mutex (key 0 both ways). The browser never writes a latched slot, so neither side waits.
- **No windows over the game.** The browsers are windowless with no parent; menus, JS dialogs and popups are off.
  DevTools is the one exception, on request. `<select>` lists (CEF popups) are drawn into the frame.
- **The main menu.** Views with `menu = true`, and in the menu the focused view, are drawn by a `pureRender` right
  after the main menu (`Device.seqRender` priority 3: the menu is 4, the cursor 2, the console 1); the list of dialogs
  of the main menu is not drawn in every render path of Anomaly's menu, so it is not used for drawing. The input goes
  through the dialog of the focused view, which goes to the holder that is shown (`CurrentDialogHolder()`): the main
  menu or the game UI. When that holder changes (the menu closes, a level starts or loads) the focus is let go.
- **Loading.** `libcef.dll` is delay-loaded by the exe: nothing of CEF loads until a script asks, and an exe without
  `bin\cef\` runs on with `webui.available() == false`. The registry and the modes work without CEF.
- **Files.** `https://webui.local/<path>` → `gamedata\webui\<path>` (a scheme handler of CEF in the game process,
  so MO2's virtual folders work; `.db` archives do not), plus the files the engine makes (`__themes.css`). HTML pages
  get the themes and the extensions of their window put into their `<head>` as they are served.

## Building

1. CEF: the `windows64` **minimal** build of CEF into `src\3rd party\cef\` (the version in `VERSION.txt`; not in git).
2. `powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1` — `libcef_dll_wrapper.lib` (/MD) and
   `webui_helper.exe` with CMake into `_build\cef\` (again after a change in `helper\`).
3. The engine with `/p:EnableWebUI=true` (off by default: the exe then has no webui and no libcef).
4. `tools\deploy.ps1` (exe and mod files) and `tools\deploy_webui_cef.ps1` (the CEF runtime and the helper into
   `bin\cef\`, ~330 MB).
