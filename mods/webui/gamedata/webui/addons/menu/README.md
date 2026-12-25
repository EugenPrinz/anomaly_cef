# webui menu — the main menu, the options, save / load (built-in addon)

A built-in addon (`addon.ltx`: `builtin = 1`, priority -100): another addon replaces one page with
`[windows] main_menu = my.html` and a higher priority.

| Window id | Page | View | Lua |
|---|---|---|---|
| `main_menu` | `main.html` | `webui-mm` (over the native menu) | `scripts/webui_menu.script` |
| `options` | `options.html` | `webui-mm-options` | `scripts/webui_menu_options.script` |
| `load`, `save` | `saves.html` (the mode from the id) | `webui-mm-saves` | `scripts/webui_menu_saves.script` |

Fast open: each window has its own view and stays loaded; options and saves are preloaded hidden once the main menu
page is ready (options asks its tree then), so opening one is "show + a message". The options page shows its copy of
the tree at once and refreshes it in the background; saves keep the headers read before while the file is the same.
The log has `~ webui_menu: [view] page loaded in N ms / painted N ms after the request (its data N ms) / input N ms`.

Start of the game: the page of the main menu starts loading as soon as the browser is up, behind the logo
(`webui_bridge.when_ready`). If the menu comes first, the native menu shows its picture without its buttons, and
after 0.4 s a quiet "Loading the menu" (`ui_webui_menu_wait.xml`); the page is transparent until it has its picture and its
buttons (`mm-up`), then it fades in. Longer than 8 s - the native buttons come back.

Native fallback: `webui_addon menu off`, `webui_mode native`, `webui_window <id> native`, no CEF, a page that failed
to load (for the rest of the run) - the game's own windows, which are not changed. The first-start choice is not part
of the addon (`scripts/webui_menu.script`, a native window). The first main menu of the webui build asks once (a native
window) which interfaces to use; `webui_menu.ask_choice_again()` asks again. The choice: `axr_options.ltx`
`[webui] ui_choice`, the mode: `webui_mode` (user.ltx). Options -> WebUI changes both, in both kinds of options.

## Protocol (page -> Lua; replies are `kit.res`, use `kit.bridge.rpc`)

- `menu.state` -> `{ in_level, alive, has_last_save, last_save, version, disclaimer, lang, mode, buttons: [{ id, label }],
  keys: { quick_save, quick_load }, character, level, windows }`; pushed as `{ type: 'menu.state', state }` too.
- `menu.action { id }`: `new_game last_save load save options return disconnect quit addons originals quick_save
  quick_load native_ui` - the game's own code (the page asks the questions before quit / disconnect / load).
- `menu.close` - a sub window closes (back to the menu).
- `menu.shown { data_ms }` - the page is painted (2 frames after it changed or was shown): only then Lua gives it the
  input, and logs the time from the request;
  a page not ready within 15 s -> the native window for 10 s (or until it is ready), after 3 failures for the run.
- Lua -> sub page: `{ type: 'menu.open', id, mode: 'load' | 'save', state }` each time it opens (the page stays loaded).
- `saves.list | saves.info { names } | saves.load { name } | saves.save { name, overwrite } | saves.delete { name } |
  saves.default_name` - see the top of `webui_menu_saves.script`.
- `options.tree | options.apply { changes } | options.defaults { path } | options.preset { path, preset } |
  options.press { id } | options.keys | options.keys_default | options.keys_apply { binds, reset }` - see the top of
  `webui_menu_options.script`.

Reads and the menu actions: any page in these views (the player chose it for the window). The writes need a
builtin-only permission of the page's addon (`webui_menu.PERM`): `options.write` - options and key bindings,
`saves.write` - load, save, delete; `game.control` - new game, to the menu, quit. The console is
written only through the commands of the ui_options tree, bind/unbind of the actions of `ui_keybinding.xml`,
`default_controls`, `cfg_save`.

## From the engine

- `webui.keep_esc(view, true)` (used when present): Esc stays with the page; without it Lua focuses the page again;
- the frame of a save's thumbnail has no web view in it (the core skips them);
- `https://webui.local/save-thumb/<name>.png` - the save's `.dds` as PNG (a placeholder on 404).

Preview in a browser: `python kit\tools\preview_server.py --game <Anomaly> --port 8107`, then `/addons/menu/main.html`
(`?level=1` - the in-game set), `/addons/menu/saves.html` (`?save=1`), `/addons/menu/options.html` (a pretend game: `common.js`).
