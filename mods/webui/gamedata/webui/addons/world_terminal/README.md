# world_terminal — a terminal at a base, used right in the world

A desk terminal stands at a base (Cordon: the rookie village, Bar: "100 Rads"). Its screen shows a web page — a job
board, a news feed, the factions — drawn into the texture of the screen surface (the screen shader is self-lit, the
case is lit like the room). Walk up and look at the screen: the screen itself says "press Use". Press **Use**: the
terminal takes the input. Work on the page; **Esc** or the **Выход** button on the screen gives it back.

This is the exclusive of CEF over the native UI: an interactive page *on a model in the world* (diegetic UI), with no
window over the game.

## Files

| File | What |
|---|---|
| `addon.ltx` | the manifest (`fps = 4`: the page on the model paints at most 4 times a second while nobody uses it) |
| `terminal.html` / `.css` / `.js` | the page (a 1024 × 768 view: the whole screen of the model) |
| `scripts\webui_world_terminal.script` | the Lua (see "Why Lua") |
| `meshes\webui\terminal.ogf` | the model, made by `tools\gen_webui_terminal_ogf.py` (in the repo) |
| `configs\mod_system_webui_world_terminal.ltx` | the model's screen, where the terminals stand, the bases (DLTX) |
| `configs\text\{rus,eng}\ui_st_webui_world_terminal.xml` | the prompt and the names of the bases |

## The model

`tools\gen_webui_terminal_ogf.py` writes it: a case on a stand and a base plate (`models\model`, the game's texture
`mtl\mtl_rja_green`, tiled) and a screen quad 0.64 × 0.48 m with UV exactly 0..1 (`models\selflightl`, a placeholder
texture the script replaces with the page). A rigid skeleton with one bone, laid out as the game's small dynamic
models. The screen corners for the config: `python tools\gen_webui_terminal_ogf.py --corners`.

The terminal is **static and not a game object**: a level `script_attachment` (type World) — no server object, no
physics shell (nothing knocks it or moves it), nothing in the saves. The script puts it back each time a level loads.
No collision either: it stands on a table.

## Why Lua (what a page can not do)

- **Put the model into the world**: `level.add_attachment`, `set_position`, `set_rotation`. The place: the config
  point, dropped onto the surface under it by a ray; with no heading in the config the screen turns to the most open
  side (16 rays: room in front, room behind the case, the table under its base).
- **Put the page on the screen**: `webui.open("wt_<level>", page, 1024, 768)` and `att:set_shader(surface, shader,
  webui.texture(view))` for the one surface whose texture is the screen's.
- **Use**: each frame the crosshair ray is cast onto the screen quad (the config's corners in the model's space,
  turned and moved as the model): on the screen, within 2 m and not behind a wall → the page shows the prompt
  (`wt.near`); **Use** then enters. (`webui_world_terminal.looking_at()` / `prompt()` for the use label of other
  scripts.)
- **Take and give back the input**, turn the camera onto the screen, hide the weapon.
- **The data**: the contracts of the task givers of this base (`axr_task_manager`, read only), the news (callback
  `on_news_received`, the PDA's log when this script has seen none yet), the factions' relations to the player.

## Input modes

| Mode | When | How |
|---|---|---|
| `mouse` | the engine has `webui.world_surface(view, origin, du, dv)` (core v2): chosen by itself | while the view is focused its dialog does not draw it; each mouse event is a ray from the camera through the cursor onto the screen plane → page pixels (off the screen: mouse leave). The game cursor moves over the screen, the page gets real mouse events and the keyboard; Esc or the Exit button gives them back |
| `look` | an engine without `webui.world_surface` | the crosshair is the pointer: camera ray ∩ screen → `wt.ptr {x, y}`; left button → `wt.click` (the page clicks the element there), wheel → `wt.wheel` (the page scrolls the list there); fire/aim/reload are eaten while at the terminal; the legs and the mouse look stay; Use / Esc / a step back leave |

In `look` the page draws its pointer (a ring: a page in a texture has no system cursor); in `mouse` the game cursor
stays visible over the screen (the engine feeds the dialog the mouse only while it is shown), the page shows the hover.

## Performance

- One view and one texture per terminal (one terminal per level), 1024 × 768.
- `fps = 4` in `addon.ltx`, `webui.frame_rate(view, 60)` while used, back to 4 after. The page runs no animation, so
  an idle terminal paints only when its clock changes (a game minute), new data comes or the prompt shows.
- Further than 35 m the view is `webui.hidden` (no paints at all; the screen keeps its last frame).
- The crosshair test is a few vector operations a frame (one static ray only when the crosshair is on a screen).

## Config (`mod_system_webui_world_terminal.ltx`)

```ini
[webui_world_terminal]
l01_escape = -212.95, -22.54, -126.20       ; x, y, z [, heading: where the screen looks, degrees]
```

With the developer mod `mods/webui_demo` **Shift+End** moves the terminal of the level to the point under the crosshair (the screen toward
the player), keeps it in the save and prints the config line into the log (`~ world_terminal: ...`). The default
places come from tables with food on them in `configs\items\settings\dynamic_item_spawn.ltx` (the coordinates are
real; that they are good spots is a guess — check them in the game).

## Switching off, removing

`webui_addon world_terminal off`: the terminals go at once (`on_webui_event("", "addons")`), on again: they come back.
Removing the mod leaves nothing in the saves but a small table of hand placements in the script's own save data.

## Messages (Lua ↔ page)

Lua → page: `wt.board {base, faction_name, level, time, contracts[{id, title, giver, descr, about, taken, story}],
news[{time, caption, text}], factions[{id, name, rel, state, host, mine}], player}`, `wt.mode {mode: idle|look|mouse}`,
`wt.near {on}`, `wt.ptr {x, y, inside}`, `wt.click {x, y}`, `wt.wheel {x, y, d}`, `wt.time {time}`.
Page → Lua: `wt.ready`, `wt.refresh`, `wt.exit`.

In a plain browser (`terminal.html` through `kit/tools/preview_server.py`) the page shows made-up data and works
with the mouse; `wtTest(msg)` in the console plays a message of Lua.
