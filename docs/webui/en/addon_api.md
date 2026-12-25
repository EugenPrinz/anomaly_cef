# webui addon API (version 2) — specification

[Русский](../addon_api.md) · [Українська](../uk/addon_api.md) · **English**

*Translated from Russian; if they differ, the Russian text is authoritative.*

Date: 2026-12-10. Audience: players and modders who want to **replace, extend or reskin** the game's interfaces built
on webui (HTML/CSS/JS in CEF), and the UI porting stages that write the pages of the game's windows.

The API has three parts, and each has its own owner:

| Part | Where it lives | Who builds it | Status |
|---|---|---|---|
| **Engine** — addon registry, web/native modes, page themes and extensions, hot reload, frame synchronization | `src\xrGame\ext\webui\` (C++), `helper\` (`window.webui`) | stage 1a (core v2) | done |
| **Lua** — the engine module `webui`, the bridge `webui_bridge`, 3D icons `webui_icons3d`, game data `webui_kit` | `mods\webui\gamedata\scripts\` | 1a (`webui`, `webui_bridge`, `webui_icons3d`), 1b (`webui_kit`) | done, except the window data of future stages |
| **JS** — the page UI kit: components, theme tokens, slots, hooks, addon module loader | `mods\webui\gamedata\webui\kit\` | stage 1b | this document is the specification the kit follows |

API version: `webui.api_version()` → `2`. An addon writes `requires = 2` in its manifest; if the engine is older, the
addon is turned off with a message in the log (instead of breaking the game).

---

## 1. What an addon is

An addon is a folder `gamedata\webui\addons\<folder>\` with an `addon.ltx` file and its own pages, styles, scripts and
images. The Lua part (if needed) goes into `gamedata\scripts\` as usual. Everything works with MO2 (virtual folders);
pages are not read from `.db` archives — only from loose files.

```
gamedata\webui\addons\better_inv\
    addon.ltx          manifest
    inventory.html     own page for the "inventory" window
    theme.css          theme on top of the standard one
    main.js            module for kit pages (hooks, widgets)
    compass.html       HUD widget
gamedata\scripts\better_inv.script   (optional) own Lua logic
```

What an addon can do:

1. **Replace a game window's page** (`[windows]`): in web mode the `inventory` window opens the addon's page instead of
   the standard one.
2. **Add its own window** (`[windows]` with its own id) and open it from Lua via `webui_bridge.open_window`.
3. **Add a HUD widget** (`[hud]`): the engine opens it over the HUD by itself while the player is in a level.
4. **Extend someone else's page** — its own JS/CSS in a window's page, whoever that page belongs to (`[extend]`), or a
   kit module (`module`) that modifies kit-built windows through the kit's hooks and slots.
5. **Reskin everything** — a CSS theme on top of the standard one (`theme`), applied to all pages.

---

## 2. The `addon.ltx` manifest

A regular engine LTX (`;` comments, values without quotes). File paths are relative to the addon folder (`a/b.css`) or
a full URL. Key names and ids are converted to lowercase.

```ini
[addon]
name     = Улучшенный инвентарь   ; name shown in lists (defaults to the folder name)
version  = 1.2.0
author   = someone
priority = 100                    ; load order: lower loads earlier; in a conflict the higher one wins
requires = 2                      ; required webui API version (webui.api_version()); if higher, the addon is off
theme    = theme.css              ; theme: CSS on top of the standard one, in all pages
module   = main.js                ; ES module for kit-built pages (see §9)
pages    = inventory, trade       ; which kit pages the module is for ('*' or empty — the module decides itself)
css      = main.css, extra.css    ; styles the kit loads together with the module
permissions = money.write, storage ; what the addon's pages may do besides reading (§15); the player can turn dangerous ones off
hosts    = api.example.com        ; hosts the addon's pages may request — only with the network permission (off by default)

[windows]                         ; window pages: <window id> = <page>
inventory      = inventory.html   ; replace a game window
better_inv.log = log.html         ; own window (id prefixed with the addon name)

[hud]                             ; HUD widgets: <view name> = <page>
better_inv_compass = compass.html

[extend]                          ; window page extensions: <window id> = comma-separated .js/.css files
inventory = inv_extra.js, inv_extra.css
```

| Key | Section | Value | What the engine does |
|---|---|---|---|
| `name`, `version`, `author` | `[addon]` | strings | shows them in `webui_list`, `webui.addons()` |
| `priority` | `[addon]` | integer, default 0 | load order and conflict winner (§4) |
| `requires` | `[addon]` | integer | `> webui.api_version()` → the addon is turned off: `! webui: the addon [folder] is off: needs the webui API 3, this one is 2` |
| `theme` | `[addon]` | a `.css` file | adds an `@import` to `__themes.css` (§7) |
| `module`, `pages`, `css` | `[addon]` | a `.js` file; a list of ids; a list of files | passes them to the kit via `webui_bridge.addons_for_page(page)` (§9) |
| `permissions` | `[addon]` | a list of permissions | permissions for SDK calls and events (§15); visible in `webui.addons()` (`permissions`, `granted`) and `webui_permission` |
| `description` | `[addon]` | string (UTF-8) | description for the addons page; visible in `webui.addons()` |
| `name_rus`, `description_rus`, … | `[addon]` | string (UTF-8) | the same text for a game in that language: `<key>_<language>`, the language as in `localization.ltx` (`rus`, `eng`, `ukr`…). Works for `name` and `description`, and in `[dialog]` for `text` and `answer`. Without the key the plain one is used; a Ukrainian game looks for `_ukr`, then `_rus`. Write the plain key in English |
| `fps` | `[addon]` | number 1..240 | how many frames per second the addon's pages (windows and HUD widgets) render. Defaults to the display refresh rate, but no more than 60. Above 60 only on a monitor with such a refresh rate and only in the gpu paint mode (a CEF limitation). Lower is cheaper (HUD effects at 30). Lua can override it via `webui.frame_rate(view, n)`; `n = 0` restores the addon's value |
| `hosts` | `[addon]` | a list of hosts | allows requests and navigation to `https://<host>` (and its subdomains) and adds them to the `connect-src` of the addon's pages — only when the `network` permission is on |
| `<window id> = <page>` | `[windows]` | an `.html` file or URL | a candidate for the window's page (§3, §4) |
| `<view> = <page>` | `[hud]` | an `.html` file | a candidate for the HUD widget with this view name (§8) |
| `<window id> = <files>` | `[extend]` | comma-separated `.js` and `.css` | inserted into the `<head>` of the window's winning page (§6) |

No `[addon]` — the addon is turned off (`no [addon] section`). A broken page does not turn the addon off: its load error
goes to the log (`! webui [view]: can't load ...`), and routing (§5) opens the native window.

---

## 3. Identifiers

- **Window id** — the name of the window that pages are registered for: `[a-z0-9_.:-]`, up to 64 characters.
  Game windows are named as in the catalog (`docs\webui\ui_catalog.md`, sections 3 and E8.4): `inventory` (`loot`,
  `trade`, `repair` share its mode — they share one engine window), `talk`, `pda`, `pda3d`, `map`, `main_menu`,
  `options`, `save_load`, `changelevel`, `hud:<widget>`, `lua:<Lua window name>` (for example `lua:ui_workshop`).
  An addon names **its own windows** with a prefix: `<addon>.<window>` (`better_inv.log`) — this way they don't collide
  with the game's windows or with other addons.
- **View name** — the name of the engine browser and of the `$webui$<name>` texture: `[a-z0-9_-]`, up to 48 characters.
  HUD widgets are named with the addon prefix (`better_inv_compass`), otherwise two addons with the same widget name will
  conflict (§4).
- **Page paths** — relative to `gamedata\webui\` (the page is `https://webui.local/<path>`). The addon file
  `addons\better_inv\inventory.html` has the path `addons/better_inv/inventory.html`.

---

## 4. Load order and conflicts

The engine reads addons on the first access to the registry (browser start, `webui.route`, `webui_list`) and on
`webui_reload`. Load order: by `priority` (lower first), ties broken by folder name.

| What | Rule |
|---|---|
| Window page (`[windows]`, `webui.register_window`) | a single winner: the highest `priority`; on a tie, the one loaded later. Lua registrations (`webui.register_window(id, page, priority, addon)`) compete on equal terms with addons (their "addon" is `lua:<addon>`) |
| HUD widget (`[hud]`) | a single winner per view name, as with windows |
| Theme (`theme`) | all of them, in load order: later ones override earlier ones (the normal CSS cascade) |
| Extensions (`[extend]`) | all of them, in load order; inserted into the window's winning page |
| Kit modules (`module`) | all that match the page, in load order (the kit calls their `setup` one after another) |

Every losing candidate produces a conflict line: in the log when the registry is built
(`~ webui: conflict: window [inventory]: Улучшенный инвентарь (priority 100) wins over webui demo (priority -100)`),
in `webui_list` and in `webui.conflicts()` / `webui_bridge.conflicts()`. On equal priorities the line adds
`the same priority: the later in the load order` — a sign that the result depends on folder names and the author should
set the priority explicitly. The build summary: `* webui: N addon(s), M window page(s), K HUD widget(s), T theme(s), C conflict(s)`.

Recommended priorities: the standard pages of the porting stages — `-100` (any addon overrides them); a regular addon —
`0..100`; a "patch on top of another addon" — above that addon's priority.

---

## 5. Two modes: web and native

Native windows (CUI, Lua `CUIScriptWnd`) remain in the game. The player decides which window opens:

| Where | What |
|---|---|
| console `webui_mode web\|native` | the mode of the whole game (default `web`), saved in `user.ltx` |
| console `webui_window <id> web\|native\|default` | the mode of a single window, overriding the global one (`default` — clear it), saved; without arguments — a list |
| Lua `webui.set_mode(m)`, `webui.set_window_mode(id, m)` | the same from a script (for the future options tab) |

**The convention for every window that is ported to web** (stages 2+ and addons with their own windows):

```lua
-- at the point where the game opens window X (key, callback, replaced start(), C++ gateway):
webui_bridge.open_window("X", {
	web = function(page)           -- the page of window X: the standard one or the winning addon's
		webui.open(VIEW, page)
		webui.focus(VIEW, true)
		-- + whatever the native window does: Register_UI, actor_menu_mode(N), sounds ... (catalog, section 3)
	end,
	native = function()            -- the old code, untouched
		...
	end,
})
```

`webui.route(id)` (as well as `webui_bridge.route` and C++ `webui::route`) returns a page only if: the window's mode is
web, the window has a page (an addon or `webui.register_window`), and the browser is running. Otherwise — the native
window. If `web(page)` throws an error, `open_window` writes it to the log and opens the native window. The choice is made
**when the window opens**: to change the mode of an open window, close it and open it again.

The standard stage pages are registered the same way as addons, but with a low priority:
`webui.register_window("inventory", "addons/hello/inventory.html", -100, "hello")`.

---

## 6. Hot reload

- `webui_reload` — re-read all manifests, rebuild the registry (themes, extensions, winners), reload the pages of all
  open views from disk; HUD widgets are closed and reopened with the new winners.
  `webui_reload <view>` — reload a single page. From Lua: `webui.reload_addons()`, `webui.reload(name)`.
- `webui_autoreload 1` — the same, automatically, whenever any file under `gamedata\webui\` changes (0.3 s after the
  last write). For development; saved.
- After a reload the page starts from scratch: its Lua side receives the `"loaded"` event, and after `webui_reload` also
  `"reloaded"` (`webui_bridge.on_events`), and must send the page its data again (as on the first open).
- The addon's Lua scripts are not reloaded (this is a game, not a browser); `[windows]` changes added from Lua via
  `webui.register_window` survive `webui_reload`.

---

## 7. Themes

Every HTML page served from `https://webui.local/` gets the following before `</head>`:

```html
<link rel="stylesheet" href="https://webui.local/__themes.css" data-webui-themes>
```

`__themes.css` is built by the engine: one line `@import url("/addons/<folder>/<theme>");` for every addon with a
`theme`, in load order. The link comes **after** the page's own styles (including the kit's standard theme), so addon
themes override them. Relative paths inside a theme (fonts, images) are resolved relative to the theme file.

Rules for themes:

- A theme changes **tokens** — the kit's CSS variables (`--kit-*`, listed in stage 1b's `kit/css/tokens.css`), not the
  pages' internal classes: that way it survives page updates. Overriding classes is allowed, but at your own risk.
- A page that doesn't need themes (for example, a debug page) opts out: `<meta name="webui-themes" content="off">`.
- The kit can additionally switch its built-in themes (`kit.theme.use('pda')`) and individual variables
  (`kit.theme.set({...})`, the Lua message `kit.theme`) — this is the player's choice on top of addon themes; see §9.

---

## 8. HUD widgets

`[hud] view_name = page.html` — the engine opens the view fullscreen with `webui.hud(name, true)` while the player is in
a level and closes it when the player leaves the level. The widget page:

- is transparent (`html, body { background: transparent }`) and draws only its own element;
- talks to Lua by the view name: `webui_bridge.on("better_inv_compass", fn)`, `webui_bridge.send(...)`;
- gets no input (the HUD doesn't take the mouse); if you need input, that's a window, not a widget.

The cost: every widget is a separate browser and a screen-sized texture. For a couple of widgets that's fine; for many
small ones, kit slots in a single HUD page are better (`kit.widget({ slot: 'hud.right', ... })`, §9), as soon as the HUD
porting stages provide such a page.

---

## 9. Page extensions: `[extend]` and kit modules

Two mechanisms, for different pages:

**`[extend]` — for any window page.** The engine inserts into the `<head>` of the window's winning page (after the
themes link): `<link rel="stylesheet" href="/addons/…/x.css" data-webui-extend>` for `.css` and
`<script defer src="/addons/…/x.js" data-webui-extend></script>` for everything else. The scripts are classic, `defer`:
they run after the document has been parsed, in insertion order, **before** the page's modules declared in `<body>`.
To wait until a kit page is ready, the extension pushes a function onto a queue:

```js
(window.webuiExtend = window.webuiExtend || []).push((kit, page) => {
	kit.hooks.add('inventory.itemMenu', (items, ctx) => items.push({ id: 'x', label: 'Моё', onSelect() {} }));
});
```

**`module` — for kit-built pages.** This is the addon's ES module; the kit gets the page's module list from Lua
(`kit.req` `op: "addons"` → `webui_kit` → `webui_addons.page_list(page)` → `webui_bridge.addons_for_page(page)`, from
the engine registry, in load order) and for each module: loads its `css`, imports the module and calls `setup(kit, page)`.

```js
// gamedata\webui\addons\better_inv\main.js
export default {
	id: 'better_inv',
	pages: ['inventory'],                       // which pages ('*' — all); can also be set in addon.ltx (pages)
	css: ['main.css'],                          // relative to the module
	setup(kit, page) {                          // page: { id, params, url }
		kit.override('itemTooltip', (item, base) => { const el = base(item); el.append('…'); return el; });
		kit.widget({ id: 'better_inv.weight', slot: 'inventory.footer', order: 10, create: () => kit.h('div') });
		kit.hooks.add('inventory.itemMenu', (items, ctx) => items.push({ id: 'x', label: 'Моё', onSelect() {} }));
	},
};
```

### What the kit must provide to addons (for stage 1b)

| Kit API | Meaning | Note |
|---|---|---|
| `kit.theme.use(name)`, `kit.theme.set(vars)`, `kit.theme.get(name)` | the kit's built-in themes and individual tokens | the `--kit-*` tokens are a public contract; their list is documented in `kit/css/tokens.css` |
| `kit.slot(name)` / `kit.widget({ id, slot, order, create, destroy })` | named places on a page and widgets in them | a window's slot names are part of that window's documentation (`<window>.<place>`: `inventory.footer`, `hud.right`) |
| `kit.hooks.add(name, fn)` / `kit.hooks.run(name, value, ctx)` | filter hooks for data and lists (item menu, columns, filters) | names are `<window>.<what>`; hooks are called in addon load order |
| `kit.override(name, fn(args, base))` | replacing the "renderers" of parts (tooltip, cell, row) with access to the base one | a chain: each next override receives the previous one as `base` |
| `kit.request(op, args)`, `kit.subscribe(topic, fn)` | game data (`kit.req`/`kit.res`, `kit.sub`) | protocol — `kit/README.md`, Lua — `webui_kit.script` |
| `kit.icons3d` | 3D models in cells | send the message `{type:'cells', cells:[{k, sec, x, y, w, h}], hover}` via `webui.sendFrame` (§10); Lua — `webui_icons3d` |
| the `window.webuiExtend` queue | `[extend]` extensions that arrived before the kit | at page start the kit calls each function `(kit, page)` and then replaces `push` with an immediate call |
| module loader | `module`/`css`/`pages` from the registry | the kit does **not** load the addon's `theme` itself — the engine has already inserted it (§7) |

An error in a module or an extension must not break the page: the kit catches exceptions from `setup`/hooks and writes
them to the console (they reach the game log as `~ webui [view] ...`).

---

## 10. Reference

### Engine JS: `window.webui` (in every view page)

| Call | What it does |
|---|---|
| `webui.send(obj \| string)` | a message to Lua (`webui_bridge.on(name, fn(msg, raw, seq))`, seq = 0) |
| `webui.sendFrame(obj \| string)` | the same, with a frame number: the number is drawn into a 2×2 CSS px corner (the engine reads it from the frame and paints over it with the neighbouring pixels); Lua receives `seq` and learns when the frame with this number is on screen (`webui_bridge.on_frame`). Returns the number. For everything Lua draws "under" the page (3D models) |
| `webui.sendFrame(obj, {hold: true})` | the frame with this number will wait (no more than 2 game frames) until Lua has received the message — only if the view has enabled `webui.frame_sync` (`webui_icons3d` does this). Ask for it only when moving models that are already on screen (dragging, scrolling, resizing); new cells (opening, a tab, new items) show a loading indicator and don't hold the frame |
| `webui.on(fn)` / `webui.off(fn)` | messages from Lua (`webui_bridge.send`) |
| `webui.blur()` | give the mouse and keyboard back to the game |
| `webui.close()` | close its own view |

Outside the game (in a regular browser) there is no `window.webui` — the page must check for it (the kit substitutes the
`mock.js` stub).

### Engine Lua: the `webui` module

The full table is in `src\xrGame\ext\webui\README.md`. The most important ones for addons: `open/close/hud/menu/focus/send/eval`,
`route/window_page/window_mode/set_window_mode/mode/set_mode`, `register_window/unregister_window`,
`addons/windows/conflicts/reload_addons/api_version`, `frame_seq/paint_mode/stats`, `texture`,
`model_radius/size/center`, `set_dof/restore_dof`.

### Lua: `webui_bridge`

| Call | What it does |
|---|---|
| `on(name, fn(msg, raw, seq))`, `on_events(name, fn(kind, data))` | the view's messages and events (`loaded`, `load_error`, `blur`, `closed`, `reloaded`) |
| `on_frame(name, fn(seq), key)` | the page frame with number `seq` is on screen in this game frame (called at the start of the frame, before the level update); several listeners by `key`; `on_frame(name, nil, key)` — remove |
| `send(name, value)`, `json_encode`, `json_decode` | Lua value → page |
| `open_window(id, {web, native})`, `route(id)` | the mode convention (§5) |
| `addons()`, `windows()`, `conflicts()`, `addons_for_page(page)` | the registry as Lua tables |
| callbacks `on_webui_message(name, msg, raw, seq)`, `on_webui_event(name, kind, data)` | for all views (`ensure_callbacks()` before `RegisterScriptCallback`) |

### Lua: `webui_icons3d`

`webui_icons3d.new(view, opts)` → an object: `layout(seq, cells, hover)`, `update()` (every frame), `clear()`, `reset()`,
`destroy()`, `count()`, `stats()`. Options: `depth`, `fill`, `pitch`, `yaw`, `lights = "cell"|"shared"|"none"`,
`max_lights`, light colours and brightness, `on_missing(sec)`. A cell: `{ k, sec | visual, x, y, w, h }` in fractions of
the screen.

### Console

`webui_mode`, `webui_window`, `webui_paint`, `webui_reload`, `webui_autoreload`, `webui_stats`, `webui_list`,
`webui_open`, `webui_close`, `webui_focus`, `webui_eval`, `webui_devtools` — described in the module's README.

---

## 11. Security (in brief)

The full threat model and what has been done — §15. In short: only `https://webui.local/` pages have a bridge to the
game; all other requests and navigation are blocked (except the hosts of addons with the `network` permission on); all
pages have a strict CSP (`script-src 'self'`, no inline `<script>` and no `eval`); an addon has only the permissions it
declared, and the game asks the player about dangerous ones on first use; DevTools only with `-dbg`.

## 12. A complete addon example

```
gamedata\webui\addons\hello\addon.ltx
gamedata\webui\addons\hello\hello.html
gamedata\webui\addons\hello\theme.css
gamedata\scripts\hello_webui.script
```

```ini
; addon.ltx
[addon]
name     = Hello
priority = 10
requires = 2
theme    = theme.css

[windows]
hello.main = hello.html
```

```css
/* theme.css: all pages a little warmer */
:root { --kit-accent: #d9a441; }
```

```html
<!-- hello.html -->
<!doctype html><html><head><meta charset="utf-8"><style>html,body{background:transparent}</style></head>
<body><button id="b">Привет, Lua</button>
<script>
	document.getElementById('b').onclick = () => window.webui && webui.send({ type: 'hi' });
	window.webui && webui.on((m) => { document.body.append(` ${m.text}`); });
</script></body></html>
```

```lua
-- hello_webui.script: F6 opens the addon's window (in native mode — just a message)
local VIEW = "hello"
local function open()
	webui_bridge.open_window("hello.main", {
		web = function(page)
			webui_bridge.on(VIEW, function(m) if m and m.type == "hi" then webui_bridge.send(VIEW, { text = "привет!" }) end end)
			webui.open(VIEW, page)
			webui.hud(VIEW, true)
			webui.focus(VIEW, true)
		end,
		native = function() actor_menu.set_msg(1, "Hello: web-режим выключен", 3) end,
	})
end
function on_game_start()
	RegisterScriptCallback("on_key_press", function(dik) if dik == DIK_keys.DIK_F6 then open() end end)
end
```

After editing the files — `webui_reload` in the console (or `webui_autoreload 1`); `webui_list` will show the addon, the
`hello.main` window and any conflicts.

---

# Part 2. The game's JS SDK and security

## 13. JS SDK: mechanics without Lua

"The same `lua_help`, but with caveats." A page calls game functions by their Lua names; only whitelisted functions
work, and each has a permission and an argument schema. The full function list, examples and the protocol — `kit\README.md`,
section «JS SDK игры» (the game's JS SDK). The catalog — `scripts\webui_kit_api.script`, types for VS Code — `kit\game.d.ts`.

```js
import kit, { game } from '/kit/js/kit.js';
await kit.boot({ page: 'my_addon.main' });
const money = await game.actor.money();                    // same as game.call('actor.money')
const t = await game.level.get_target_obj();               // an object is a handle by id, not userdata
if (t) console.log(await t.section(), await t.health());
const [a, b] = await game.batch([['actor.money'], ['level.name']]);   // one message on the hot path
const off = game.on('actor_hit', (e) => flash(e.amount));  // game events
await game.storage.set('best', 42);                        // the addon's storage in the save
```

Caveats (mandatory for any implementation):

| Caveat | How |
|---|---|
| Asynchrony | every call is a promise, one call = one message; `game.batch([...])` — a batch in one message (up to 64) |
| Objects | handles by id: `game.object(id).health()`, responses are plain JSON; the page never sees engine pointers |
| Subset | only catalog functions; each is marked read/write and has a permission; a string from the page is never executed as Lua (no `loadstring`, no lookup in `_G` by a string) |
| Names | as in Lua (`actor.money`, `level.name`, `game_object.section`, `ini.r_string` ↔ `SYS_GetParam`), so that anyone who knows `lua_help` can find them |
| Errors | `GameError` with a code: `E_UNKNOWN`, `E_PERMISSION`, `E_ARGS`, `E_NOT_FOUND`, `E_RATE`, `E_FAILED`, `E_BATCH`, `E_TIMEOUT`, `E_OFFLINE`; an error never crashes the game (`pcall`) |

The protocol on top of `window.webui`: `{type:'kit.call', rid, fn, args, via?}` and `{type:'kit.batch', rid, calls, via?}` →
`{type:'kit.res', rid, ok, data | error:{code, message}}`; `{type:'kit.on'|'kit.off', event}` →
`{type:'kit.event', event, data}`. Lua → page `{type:'kit.hello'}`: say your `kit.on` / `kit.sub` again (the page has loaded, or the scripts of the game started anew); the kit answers itself.

### 13.1. Who does what

| Part | Where | Who | Status |
|---|---|---|---|
| Message origin, the sender (addon), permissions from the manifest and the player's toggles, the request filter, CSP, the message size limit (1 MB), DevTools only with `-dbg` | engine (`webui.cpp`, `webui_backend_cef.cpp`, `helper\`) | 1a | done |
| `webui_bridge.context(view)`, `source`, `permitted`, `audit`, `register_api`, state CSS variables | `webui_bridge.script` | 1a | done |
| The whitelist (72 functions, 10 events), argument schemas, rate limits, `pcall`, the `kit.call/kit.batch/kit.on` dispatcher, storage in the save | `webui_kit_api.script` | 1b | done; permissions come from `webui_bridge.context`, every call goes to `webui_bridge.audit` |
| JS: `game.call/batch/on`, namespaces, handles, a mock for the browser | `kit\js\game.js`, `mock.js` | 1b | done |
| Generator: the dispatcher table, `game.d.ts`, a documentation page from the engine exports + the whitelist | `tools\` | 1a | specification in §14; for now the temporary `kit\tools\gen_api.lua` (1b) does the job |

There is one dispatcher, and it lives in `webui_kit_api.script`. The bridge doesn't duplicate it:
`webui_bridge.register_api(catalog, call)` only stores the catalog (`webui_bridge.api_catalog()` is the generator's
input). What only the engine knows, the bridge passes to the dispatcher via `webui_bridge.context(view)`.

### 13.2. SDK v1 (approved by the user)

| Feature | How | Status |
|---|---|---|
| **State CSS variables** | on the `<html>` of every view: `--health`, `--radiation`, `--psy`, `--bleeding`, `--stamina` (0..1), `--emission` (0/1). Sent on change (no more than 4 times per second, only the changed ones); a new page gets all of them at once. Example: `.vignette { opacity: calc(1 - var(--health)) }` | done (`webui_bridge` → the `webui.vars` message → applied by the page's bridge) |
| **Subscriptions instead of polling** | `game.on('actor_hit', fn)` — events; `game.watch('actor.money', fn, {every: 500})` — the value of a read function; Lua sends only changes, rate-limited per key | `game.on` — done (1b); `game.watch` — planned: `{type:'kit.watch', key, every}` → Lua polls the catalog function no more often than `every` and sends `{type:'kit.event', event:'watch:'+key, data}` on change |
| **Game-time timers** | `game.time.after({h: 3}, 'tag')`, `game.time.at({d, h, m}, 'tag')` → a `timer` event with the `tag`; stored in the save (in the addon storage), they survive saving and loading; they fire while an addon page is open, otherwise they wait for one (up to 32 per addon) | planned (Lua: a game-time check in `actor_on_update`, stored next to the addon storage) |
| **Hot reload** | `webui_reload`; `webui_autoreload 1` — on file changes (for development, together with `-dbg`) | done (§6) |
| **Extension points instead of overwriting files** | named slots (`pda.tabs`, `inventory.tooltip`, `item.context_menu`, `hud.right`...): an addon adds DOM/handlers through a module (`kit.widget({slot})`, `kit.hooks.add(name)`) declared in `addon.ltx` (`module`, `pages`); the order is the load order (§4), deterministic; there is no need to overwrite other files; a conflict (two `override`s of the same part) goes to the log | slots and hooks — done in the kit (1b); the `override` conflict report — planned (the kit writes to the page console → the game log) |
| **3D preview as an API** | `ui.preview3d(el, {section | object, light, rotate})`: a page element becomes a 3D cell (the `cells` message via `webui.sendFrame`, Lua — `webui_icons3d`) | the engine and Lua are ready (`webui_icons3d`); the kit wrapper — planned (1b) |
| **Storage: two kinds** | `game.storage` — in the save (each save has its own); `game.storage.global` — shared by all saves (addon settings) | in the save — done (1b); shared — planned: engine, the file `<game>\webui_cache\storage\<addon>.json`, the same limit (256 KB), the `storage` permission |

Deferred (a note only): the PDA page on the 3D PDA screen (stage 6); a second viewport / cameras; a second screen over
LAN (opt-in only, a token, read-only); background JS mechanics without a page ("worker": strict `addon.ltx` permissions,
no `eval` and no file access).

## 14. API generator (specification)

Goal: the API surface is not written by hand, function by function, but is assembled from two inputs:

1. **Engine exports** — what actually exists in Lua: luabind classes and functions (`game_object`, `level`, `alife`, `game`,
   `actor`, ...). The source is a runtime dump (the console command `webui_api_dump` walks the registered luabind classes
   and namespaces, like `print_help`, and writes `appdata\logs\webui_api_exports.json`); the fallback source is parsing
   the installation's `lua_help_ex.script` / `lua_help.script`.
2. **The whitelist** — `webui_kit_api.catalog_data()`: name, permission, read/write, argument schema, response type,
   description, limit; events; permissions.

Output:
- the dispatcher table (Lua: which catalog functions exist in the engine and how to call them — for the simple cases,
  "a `game_object` method by handle");
- `kit\js\api_catalog.js` and `kit\game.d.ts` (VS Code hints: signatures, permission, limits);
- `docs\webui\game_api.md` — a page in Russian, like `lua_help`: function, arguments, permission, read/write, example;
- a mismatch report: whitelist functions that are missing from the engine exports (a typo or a different engine version),
  and exports without a whitelist entry (candidates).

Status: the temporary `kit\tools\gen_api.lua` (1b) produces `api_catalog.js` and `game.d.ts` from the catalog. The
exports dump, the table built from the exports, the documentation page and the report are planned (1a).

## 15. Security: the threat model and what has been done

### 15.1. What we protect, and from whom

| What | From whom | The threat |
|---|---|---|
| The player's save and progress | an addon that cheats or breaks the game (money, spawning, inventory) | a corrupted save, unfair play without the player's knowledge |
| The player's computer | malicious page content (a third-party site, a compromised addon), a bug in Chromium | code execution in the game or browser process, reading files |
| The player's data | a page that sends something to the network | a leak (name, saves, files) |
| Game stability | a buggy or hostile page | a crash, a freeze (huge messages, a flood of calls) |

The trust boundary: **build files** (Lua scripts, pages outside `gamedata\webui\addons\`) are trusted, like any mod with
Lua. An **addon** (a folder in `addons\`) is partially trusted: it can do only what it has declared and the player hasn't
turned off. **External content** is untrusted: it never gets the bridge to the game.

### 15.2. Measures

| Measure | Where | Status |
|---|---|---|
| **Origin.** `window.webui` exists only in the **main** frame of a `https://webui.local/` page (nested frames don't get the bridge: otherwise a page could speak on behalf of a frame with a different path); the bridge takes the frame from the "entered" V8 context (a `parent.webui.send` call from a nested frame counts as coming from the nested frame); the game process re-checks every message: main frame only, `webui.local` document only, everything else goes to the log and is discarded | `helper\webui_helper.cpp`, `webui_backend_cef.cpp` | done |
| **Sender.** The sender's addon is taken from the URL **the document was loaded with** (`history.pushState` doesn't change it), and is parsed the same way the file handler parses the path (decoding; empty segments and `.` are skipped, `..` — no permissions): `addons/<folder>/...` → `<folder>`, other pages → `core`, otherwise `""` (no permissions). The folder name `core` is reserved. Lua receives it with every message (`webui_bridge.on_message(view, raw, seq, source)`, `webui_bridge.context(view)`) | `webui_backend_cef.cpp` (`addon_of_url`), `webui.cpp`, `webui_bridge.script` | done |
| **A view doesn't change its addon.** A page cannot navigate its view to a page of another addon or of the game (the addon's code would be gone, but the view would get someone else's permissions through a link and its parameters); the engine's own navigation (`webui.navigate`, reload) is allowed | `OnBeforeBrowse` | done |
| **Navigation.** A frame doesn't leave `https://webui.local/` (except for `about:blank` and the https hosts of **its own** addon with `network` on; such content doesn't get the bridge); a nested frame of another addon doesn't open | `OnBeforeBrowse` | done |
| **Requests.** Everything except `https://webui.local/`, `data:`, `blob:`, the hosts of **its own** addon with `network` and (only with `-dbg`) DevTools is cancelled — pages, `fetch`, workers (the filter sits on the request context; the addon is determined by the view's browser); redirects to disallowed places too; WebRTC is off (the `RTCPeerConnection` objects and others are removed, UDP without a proxy is forbidden), DNS prefetch and preconnect are off; a blocked host is logged once | `RequestFilter` (`CefRequestContextHandler`), `OnResourceRedirect`, helper | done |
| **CSP** on every response: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'` (+ the hosts of its own addon with `network`); `object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'self'; frame-ancestors 'self'`. This means: no inline `<script>`, no `onclick="..."` handlers, no `eval`/`new Function`, no remote scripts; WebAssembly is allowed | scheme handler | done |
| **Addon permissions.** Reading (`game.read`, `actor.read`, `inventory.read`, `world.read`) is available to everyone; everything else only if declared in `[addon] permissions` (undeclared — refused without asking). Declared dangerous ones (`inventory.write`, `money.write`, `actor.write`, `spawn`, `world.write`, `relations.write`, `network`) are in the **"ask"** state: on the first call the game asks the player (see below); other declared permissions are on. States — `webui_permission <addon> <permission> on\|off\|ask\|default` (saved), Lua `webui.permission_state(addon, perm)`. `network` is not a call but access to hosts: it works only in the `on` state. When the registry is built, the log shows which dangerous permissions an addon requests and their states | `webui.cpp`, `webui_bridge.script` | done; a tab in the options menu — planned (the options stage) |
| **Asking the player.** `webui_bridge.ask_permission(view, addon, perm, fn)`: the game page `core/consent.html` in its own view `webui-consent`, which takes the mouse and keyboard. An addon cannot draw it, click it or open it on its own behalf; the answer is accepted only from this view and only from the game's page; addon themes don't get into it. It names the addon and the permission in plain words; the buttons are "Always allow" (→ `on`, saved), "Only this time", "Deny" (no more asking until the game restarts); the buttons become active after 0.7 s (a click meant for the page underneath doesn't answer); Esc, closing or 60 s without an answer — deny. Calls for the same addon and permission wait for a single answer; the response reaches the page later | `webui_bridge.script`, `webui\core\consent.*`; waiting in the dispatcher — `webui_kit_api.script` (1b) | the bridge and the page — done; the dispatcher — 1b |
| **Call checks.** Argument schemas (types, ranges, lengths, existing sections, online objects), rate limits per view and per function, batch ≤ 64, `pcall`; an unknown function or a missing permission → an error response + a log line | `webui_kit_api.script` | done (1b) |
| **Message size and queue** — a message over 1 MB is rejected already by the page's bridge (before copying), and by the game a second time; the event queue is capped at 4096 entries and 16 MB; page console text — up to 4 KB | helper, `webui_backend_cef.cpp` | done |
| **Lua → page.** `webui.send` is delivered by the helper (the process where the document lives) and only to the main frame of a `webui.local` page: a page of a different origin that defines its own `window.webui` won't receive Lua's responses; `webui.eval` also works only in `webui.local` pages | helper, `webui_backend_cef.cpp` | done |
| **Addon hosts** — domain names only (`api.example.com`): no IP addresses, no `localhost`, no single-label names; otherwise — refused with a log line (and nothing extra gets into the CSP) | `webui.cpp` | done |
| **Page data into the engine.** Model paths (`webui.model_radius/size/center`) — up to 200 characters, only letters, digits, `_ - .` and separators, no `..`; in `webui_icons3d` — no more than 256 cells, rectangles are numbers in fractions of the screen, a model is a safe path or an existing section; other scripts' `on_webui_message`/`on_webui_event` handlers run under `pcall` | `webui.cpp`, `webui_icons3d.script`, `webui_bridge.script` | done |
| **Audit.** With `-dbg` every SDK call is logged: view, addon, function, result (`webui_bridge.audit`) | `webui_bridge.script` + `webui_kit_api.script` | done |
| **DevTools** — only with `-dbg` | `webui.cpp` | done |
| **Debug port** — never: `remote_debugging_port = 0`, and `--remote-debugging-*` switches are stripped from the game's command line (CEF reads the process command line) | `webui_backend_cef.cpp` | done |
| **Downloads** — forbidden (`CanDownload` → false); `file://` — blocked by the request and navigation filters | `webui_backend_cef.cpp` | done |
| **Chromium process sandbox** | — | not enabled, see below |

**Sandbox.** Currently `no_sandbox = 1`. In CEF 156 the Windows sandbox works only through `bootstrap.exe`: the sandbox
broker process is the main executable, and the application code is loaded as a DLL (`RunWinMain`). In our case the
browser process is the game itself (`AnomalyDX11.exe`), so to get the sandbox the game would have to be rebuilt as a DLL
launched by a renamed `bootstrap.exe`, and `webui_helper.exe` as a DLL for `bootstrapc`/`bootstrap`. That is a change
in how the game is launched (launchers, MO2, all 8 configurations), not a setting. Decision: planned as a separate stage.
Until then the Chromium renderer runs with the player's rights, and the protection relies on untrusted content never
getting into it (the request filter, the navigation filter, CSP).

### 15.3. What remains open

- **Addon code inside someone else's page** (`module`, `[extend]`) runs with that page's permissions. Within a single JS
  context they cannot be separated. Accepted for v1: installing an addon that extends the game's pages means trusting it.
  Requirements for the kit:
  - modules are loaded only into the pages listed in their `pages`;
  - `kit.game` calls from a module are tagged `via: <addon>` (`game.as(id)`), and the dispatcher requires the permission
    from both the page and `via`; the storage of such a call is the storage of `via`. This protects against mistakes by
    honest addons, not against hostile code (done in the kit).
  Real isolation is planned: a separate origin per addon (`https://<addon>.addons.webui.local/`) and `postMessage` to the
  host page.
- **Shared browser storage.** All pages have the same origin, so `localStorage` and IndexedDB are shared by all addons.
  An addon can read another addon's data. For your own data use `game.storage`: the engine partitions it per addon.
- Host whitelists for `network` are `https` only for now, without paths; restrictions on methods and response sizes are
  planned.

## 16. Native game textures for pages

Pages don't read `.dds`. The engine answers these addresses itself: it reads through the game's FS (`.db` archives and
MO2 work), decodes DDS (BC1–BC7 and other formats, via D3DX on the game's device), encodes to PNG (WIC). All of this
happens on the main thread, no more than a few milliseconds per frame; responses are cached until `webui_reload`.

| Address | Response |
|---|---|
| `https://webui.local/tex/<file>.png` | the whole texture: `tex/ui/ui_common.png` = `textures\ui\ui_common.dds` |
| `https://webui.local/tex-regions.json` | `{ "version": 1, "regions": { "<id>": { "file": "ui/ui_common", "x", "y", "w", "h" } } }` — named atlas regions from `configs\ui\textures_descr\*.xml`; on duplicate ids the file that comes later by name wins (the way the engine reads them) |
| `https://webui.local/tex-region/<id>.png` | a single region, cut out (the id is matched case-insensitively if there is no exact match) |
| `https://webui.local/icon/<section>.png` | an item icon as in the inventory: `inv_grid_x/y/width/height` × 50 px on the section's `icons_texture` or `ui\ui_icon_equipment` — a fallback 2D view when 3D is off |

Rules: read-only, the same origin (the page can draw them on a canvas), `Content-Type: image/png` (`application/json` for
the list), 404 for missing ones. Paths — only letters, digits, `_ - .` and `/`, no `..`.

Fonts: the game's interface fonts are bitmap fonts (`.dds` + `.ini` with a character table in `fonts.ltx`), so CSS can't
use them as a font. The kit picks similar system/web fonts; a bitmap font can be shown as an image via `/tex/`.

## Enabling and disabling addons by the player

Every addon is on by default. The player can turn it off with the console command `webui_addon <folder> off` (to turn it back on — `on` or `default`; without arguments — a list) or from the addons page (Lua `webui.set_addon_enabled(folder, false)`). The choice is saved in `user.ltx`, like permissions.

A disabled addon stays in `webui.addons()` with `enabled = false` and the lists of what it adds (`windows`, `hud`, `extends`), but nothing of it is loaded: no windows, no HUD widgets, no extensions, no theme, no JS module, no network hosts; all its permissions are `off`.

Changes take effect on the next frame: the registry and all open pages are reloaded once for all toggles made in that frame, without restarting the game. After that Lua receives `on_webui_event("", "addons", '{"folder":true|false,...}')`. A script that has a native replacement (for example, a native HUD instead of a web widget) must check `webui.addon_enabled` on this event and bring the native one back. A script that doesn't do this will see the change only after the level is reloaded.

## Dialogue lines: `[dialog]`

An addon can open its own window from a conversation with an NPC without any Lua of its own. For this, `addon.ltx` has these sections:
- `[dialog]` — the line named `main`;
- `[dialog:<name>]` — additional lines, no more than 16 per addon.

```ini
[dialog]
text   = Давай поторгуемся      ; the player's line (text or a st_... string id)
answer = Ну, показывай          ; the NPC's answer, optional
window = barter                 ; a window id of this same addon
who    = trader                 ; stalker | trader | any, default stalker
reach  = 6                      ; metres, default 6 (1..50)
```

The engine reads these sections into `webui.addons()` as the field `dialogs = [{ name, text, answer, window, who, reach }]`. `text` and `answer` are converted from UTF-8 to the game's encoding, like `name`. A section without `text` or without a valid window id is skipped, and an error is written to the log. A disabled addon still shows its lines; whether to add them to the conversation is decided by the kit script (DXML), which checks `enabled`.

The `relations.write` permission (changing an NPC's attitude towards the player) is dangerous: once declared, it is in the "ask" state, like `money.write`.

## Screen effects (engine; page calls go through the kit SDK)

The `screen.fx` and `camera.fx` permissions are not dangerous: when declared in `[addon] permissions`, they are on immediately, without asking. The player can turn them off on the addons page or with the `webui_permission` command. When the permission is turned off, the engine immediately removes the effects of that addon's windows.

- **Post-processing** (`screen.fx`). `webui.pp_set(view, slot, params, fade_ms)` and `webui.pp_clear(view, slot, fade_ms)`. Each window has four slots (0..3). Parameters: `blur`, `gray`, `duality`, `noise`, `color_base`, `color_gray`, `color_add`. The neutral values are the same as the game's; the engine clamps the values to sensible limits and transitions smoothly from the current ones. The effects add up with the game's own effects. Works only in a level.
- **Frame distortion** (`screen.fx`). `webui.displace(map_view, strength)`: the page of a separate small window (not the HUD) draws the map. R and G — the offset (0.5 — no offset), B — blur, A — mask. The engine puts the map into the game's distortion mask (the same one used by heat haze and anomalies) before the frame is composed. Requires the distortion option to be on and DX11. Only one map works at a time.
- **Camera shake** (`camera.fx`). `webui.cam_shake(view, amplitude, period_ms, duration_ms)`: a smooth camera rotation of no more than ±1.5°, fading out towards the end. It doesn't affect input or aiming. One shake per window.

All of this disappears together with the window: when it is closed, when pages are reloaded and when the addon is turned off.


## Tutorials: `[tutorial]` — window lessons without code

An addon (and the game) describes the lessons for its windows as data: highlighting a part of the window (the rest is
dimmed), a card with text, "Back / Next / Skip", progress dots, steps that wait for a player action. The lesson engine is
the kit module `kit/js/tutorial.js` (`kit.boot` loads it in every kit page), Lua — `scripts\webui_tutorial.script`.

```ini
[tutorial]
lessons = tutorial.json, more.json    ; lesson files in the addon folder (.json only, no ..)
```

The section is read by `webui_tutorial.script` (directly from `addon.ltx`; the engine registry doesn't parse it), which
gives pages only the files of **enabled** addons: a disabled addon shows no lessons. The game's own lessons are the **built-in addon** `gamedata\webui\addons\tutorial\`
(`builtin = 1`, the same `[tutorial]`, lesson ids `tutorial.<id>`): turn it off and the game's lessons are gone, while
other addons' lessons remain. `after` in an addon's file is an id from the same file (the namespace is added automatically).

### Lesson file (UTF-8 JSON)

```json
{
  "lessons": [{
    "id": "basics",                         // for an addon becomes "<folder>.basics" (other addons' ids can't be overridden)
    "page": "inventory",                    // kit page id (kit.boot({ page })), a list or "*"
    "exclude": ["hud"],                     // excluded pages (for "*")
    "addon": "grid_inventory",              // show only while this addon is on (by default, the file's own addon)
    "title": { "ru": "Инвентарь", "en": "Inventory" },
    "order": 10,                            // which one goes first if several are triggered
    "version": 1,                           // increase it and the lesson shows again to those who have seen it
    "once": true,                           // automatically — only once (F1 — always)
    "after": "basics",                      // automatically — only after this lesson (seen/done/skipped)
    "while": "@hud.editor",                 // the lesson ends by itself once this is gone (the editor has closed)
    "trigger": "open",                      // see below
    "steps": [{
      "target": ["@inv.backpack", ".gi-pouches--pack"],  // the first visible one: @name = [data-tut="name"], otherwise CSS
      "title": { "ru": "Рюкзак" }, "text": { "ru": "Нажмите {kbd:R} или {key:kWPN_RELOAD}, **жирный**\nновая строка" },
      "placement": "auto",                  // auto | top | bottom | left | right | center
      "pad": 6, "shade": true,              // highlight padding; false — no dimming
      "wait": [{ "event": "inv.rotate" }, { "key": "R" }],  // the step waits for an action (any of them)
      "optional": true,                     // no target — the step is skipped
      "when": "@inv.near",                  // the step runs only if this is on screen
      "find": 4000                          // how long to wait for the target to appear, ms
    }]
  }]
}
```

- **Texts** — `{ "ru": …, "en": … }` (the game language is taken from the `st_webui_tut_lang` string; if the language is
  missing — `en`, then `ru`) or a game string id (`st_my_text` from `configs\text\<language>\*.xml`). Markup: `{key:kUSE}` —
  the key as the player has bound it; `{kbd:Shift}` — the key as written; `**bold**`; `\n` — a line break. Text never
  becomes HTML.
- **Triggers** (`trigger`): `"open"` (the default: the window has opened or become visible, and the first target is on
  screen), `"manual"` (only F1 / code), `"<name>"` = an event, or an object `{ open, visible: "<selector>", event: "<name>",
  game: "<SDK event>", hotkey: "F2", when: "<selector>", delay: ms }` — `visible`: when the element has appeared
  (polled twice a second), `game`: a game event from `game.on` (`item_take`, `actor_hit`…), `hotkey`: the key
  always starts the lesson.
- **Waiting** (`wait`): `"click"` / `{ "click": true | "<selector>" }` — a click on the target; `{ "key": "R" }`;
  `{ "bind": "kWPN_RELOAD" }` — the key the player has bound to the action; `{ "event": "<name>" }`; `{ "appear": "<sel>" }`,
  `{ "gone": "<sel>" }`; `{ "change": "<sel>" }` — nodes were added to/removed from the element; `{ "input": "<sel>" }`.
  Once done — a checkmark, and the next step starts by itself. The "Continue without this" button is always there: a
  lesson never gets stuck.
- **Page events** — no import needed, and they work even without lessons:
  `document.dispatchEvent(new CustomEvent('kit:tut', { detail: 'inv.rotate' }))` (or `kit.tutorial.event(name)`);
  from Lua — `webui_tutorial.event(view | nil, name)`.
- **Anchors** — `data-tut="<name>"` on the element to be highlighted. Names are `<page>.<part>`
  (`inv.backpack`, `pda.map`). Until the anchor exists, the fallback CSS selector from the `target` list is used.

### Behaviour

- Non-blocking: the dimming is only a picture, input goes to the page; the game keeps running unless the window pauses
  it itself. Input is taken only by the card's buttons and **Esc** (the first Esc closes the lesson — "skipped"); gamepad:
  Start — next, Back — skip. **F1** in a window — the list of the window's lessons: replay one, "Show everything again".
- Progress (`seen` / `done` / `skipped` + version) is **shared across all saves**: the browser profile's `localStorage`
  (`<game>\webui_cache\`) and a Lua copy in `appdata\webui_tutorial.ltx`. Any page can write/reset progress: lessons
  also run in addon pages (the game's lessons — in the grid inventory), and a write only decides whether a lesson will show again.
- The window is hidden (`kit.visible` / `webui.hidden`) — the lesson stops without being marked and is offered again the
  next time the window is shown.
- JS: `kit.tutorial.start(id)`, `.stop()`, `.event(name)`, `.help({ all })`, `.register(lesson)` (a lesson from code),
  `.reset(id?)`, `.list()`, `.button()` (a "?" button in the window header), `.running`; `?tutorial=off` — no lessons;
  in a browser, `?tutaddons=tutorial,x` — whose `[tutorial]` sections to read (default `tutorial`), `?tutfiles=addons/x/t.json`, `?lang=en`.
- Lua: `webui_tutorial.event(view, name)`, `.start(view, id)`, `.help(view)`, `.reset()`; `webui_tutorial.on_ui_choice("web")` — choosing the new system on first launch: the introduction will show again.

## Built-in addons

The game's own pages (main menu, PDA, tutorials) are built-in addons: `addons/menu`, `addons/pda`, `addons/tutorial`. An addon counts as built-in only if its folder is on a list hard-coded into the engine. The line `[addon] builtin = 1` in a manifest does nothing by itself — otherwise any addon could write it; a third-party addon with this line works as a regular one, and a warning is written to the log.

A built-in addon gets exactly the permissions it has declared. Only a built-in addon can declare the permissions that are available to built-in addons only:

| Permission | What it grants |
|---|---|
| `addons.manage` | managing addons from its own page: the list, enabling and disabling, permissions |
| `addons.host` | embedding other addons' modules and extensions (`[extend]`) into its own pages |
| `ui.windows` | opening and closing any game window |
| `tasks.write` | pinning and selecting the active task (PDA) |
| `options.write` | changing game settings and console variables |
| `saves.write` | saving, loading and deleting saved games |
| `game.control` | new game, exit to the menu, quit the game |

These permissions are on if declared. The player is not asked about them and cannot toggle them one by one. If a regular addon declares such a permission, the engine refuses it at registration and writes a line to the log.

A built-in addon can be turned off like any other: its windows will then open in their native form. The addons page doesn't offer to delete it. In `webui.addons()` such addons have the field `builtin = true`.

