<div align="center">

# ☢ anomaly_cef

### Web UIs for S.T.A.L.K.E.R. Anomaly on the Chromium Embedded Framework

[Русский](README.md) · [Українська](README.uk.md) · **English**

![status](https://img.shields.io/badge/status-experiment-orange)
![engine](https://img.shields.io/badge/engine-xray--monolith-555)
![cef](https://img.shields.io/badge/CEF-156.0.34-4285F4)
![render](https://img.shields.io/badge/render-DX11-0a7bbb)
![game](https://img.shields.io/badge/Anomaly-1.5.3-8b0000)
![license](https://img.shields.io/badge/license-GPLv3%20%2B%20GSC-blue)

<img src="docs/webui/img/inventory-3d.png" width="860" alt="Grid inventory with live 3D item models">

*The game's interfaces are plain web pages: HTML, CSS, JS, WebGL and WASM, drawn straight into engine textures.*

</div>

---

## What it is

**anomaly_cef** is an experimental fork of the Anomaly 1.5.3 engine ([xray-monolith](https://github.com/themrdemonized/xray-monolith))
that lets you build the game's interfaces as web pages. CEF renders the pages off-screen, straight into engine textures:
over the HUD, in windows, in the main menu, on the loading screen and even on models in the world.

- 🧩 **Addons instead of file edits.** A window, a HUD widget, a theme or a new mechanic is a folder with `addon.ltx`
  and pages. Addons replace and extend each other's windows without conflicts, and the player turns them on and off in the menu.
- 🛡 **Secure by default.** Addons are untrusted: CSP without `eval`, no network access, and the game asks the player
  before an addon first uses a dangerous permission.
- 🔁 **The native UI is still there.** On first launch the player chooses the old or the new windows. If a page fails
  to load, the game opens the native window instead.

> **Status:** early experiment, single-player only. A lot already works in game, a lot is still being polished, and the API may change.

## Features

<table>
<tr>
<td width="50%" valign="top">

**Engine**
- three paint paths: `cpu`, `shared`, `gpu` (D3D11 shared textures);
- pages and 3D synced to the game frame;
- **studio 3D preview** of items: its own camera and lighting per cell, no weather;
- anchoring elements to points in the world (heads, items) right from C++;
- page post-effects: blur, double vision, noise, color, distortion map, camera shake;
- frame rate set per window;
- fast startup: CEF on its own thread, warm-up in the menu;
- profiling: timing of every stage, long frames in the log.

</td>
<td width="50%" valign="top">

**For modders**
- **the game's JS SDK** with permissions — game functions for pages, like `lua_help` but with checks; `game.d.ts` typings;
- **UI kit** built on the game's own textures: windows, buttons, grids, lists, tooltips;
- window replacement, extending another addon's window (`[extend]`), themes, lines in NPC dialogs, custom events;
- declarative tutorial lessons, no code;
- WebAssembly and Web Workers for heavy logic;
- hot reload of pages, DevTools with `-dbg`.

</td>
</tr>
</table>

## Bundled addons

| Addon | What it does | |
|---|---|---|
| **Main menu** | main menu, options, saves, the "old / new interface" choice | built-in |
| **PDA** | tasks, level and global map, map spots, journal, pinned tasks | built-in |
| **Tutorial** | lessons that highlight UI elements, using your key bindings | built-in |
| **Grid inventory** | grids, containers side by side, rotation, stacks, 3D models | test |
| **Item comparison** | a "vs. equipped" card, a window for 4 items with a chart | test |
| **Barter** | trading items with traders — a new mechanic **without a single line of its own Lua** | test |
| **Web HUD** | bars, ammo, compass, layout editor (F8) | test |
| **Pinned tasks** | task tracker on the HUD | test |
| **Screen effects** | blood, radiation, psy, damage in WebGL + engine post-effects | test |
| **World interaction** | markers over items and NPCs, radial action menu | test |
| **Enemy HP** | health bars over enemies | test |
| **Base terminal** | a page on an in-world monitor, operated with the crosshair as a pointer | test |
| **Loading screen** | loading screen driven by real progress, with themes and animation | in progress |
| **Dialog (web)** | a new NPC dialog window | in progress |

<div align="center">
<img src="docs/webui/img/item-compare.webp" width="430" alt="Item comparison">
<img src="docs/webui/img/wasm-workers.png" width="430" alt="WebAssembly and Web Workers in game">
</div>

## Quick start

```powershell
git clone --recursive https://github.com/EugenPrinz/anomaly_cef.git
```

1. Download **CEF 156.0.34** minimal for windows64
   (`cef_binary_156.0.34+g69a489b+chromium-156.0.8078.129_windows64_minimal`) from
   <https://cef-builds.spotifycdn.com/index.html> and unpack it into `src/3rd party/cef/`.
2. Build the CEF wrapper and the page process:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1
   ```
3. Build the engine with the module (requires Visual Studio 2022):
   ```powershell
   & "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe" src\engine-vs2022.sln /p:Configuration=DX11 /p:Platform=x64 /p:EnableWebUI=true /m
   ```
4. Install into the game (`<игра>` is the game folder): `_build\_game\bin_dbg\AnomalyDX11.exe` → `<игра>\bin\`,
   `mods\webui\gamedata\` → `<игра>\gamedata\`, plus the CEF runtime (about 400 MB):
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 -GameDir "D:\Games\Anomaly"
   ```
5. Run `AnomalyDX11.exe` specifically (not the AVX build from the launcher); add `-dbg` for debugging.

Full details, with verification and known issues: [docs/webui/BUILD.md](docs/webui/BUILD.md).

## Your own addon in a minute

`gamedata/webui/addons/hello/addon.ltx`:

```ini
[addon]
name        = Hello, Zone
version     = 1.0
requires    = 2

[hud]
hello_widget = widget.html
```

`widget.html` is an ordinary page. Scripts go only in separate files (inline `<script>` is blocked by the CSP);
game data comes through the kit's JS SDK:

```js
import kit, { h, game, computed } from '/kit/js/kit.js';

await kit.boot({ page: 'hello.widget' });
const actor = game.actor();          // live data: updates by itself when it changes in the game
document.body.append(h('div', {
  text: computed(() => `Health: ${Math.round(actor.hp.value * 100)}%`) }));
```

Next: the [addon guide](docs/webui/addon_api.md) and the [UI kit with the SDK](mods/webui/gamedata/webui/kit/README.md).

## Documentation

| | Русский | Українська | English |
|---|---|---|---|
| Contents | [docs/webui](docs/webui/README.md) | [uk](docs/webui/uk/README.md) | [en](docs/webui/en/README.md) |
| Building and installing | [BUILD](docs/webui/BUILD.md) | [BUILD](docs/webui/uk/BUILD.md) | [BUILD](docs/webui/en/BUILD.md) |
| Addons: format, permissions, security | [addon_api](docs/webui/addon_api.md) | [addon_api](docs/webui/uk/addon_api.md) | [addon_api](docs/webui/en/addon_api.md) |
| UI kit and JS SDK | [kit](mods/webui/gamedata/webui/kit/README.md) | [kit](docs/webui/uk/kit.md) | [kit](docs/webui/en/kit.md) |
| Engine API (Lua, console) | [engine](docs/webui/ru/engine_api.md) | [engine](docs/webui/uk/engine_api.md) | [engine](src/xrGame/ext/webui/README.md) |

## Console

| Command | |
|---|---|
| `webui_mode web\|native` | the whole game on the new or the native interfaces |
| `webui_window <id> web\|native\|default` | mode of a single window, e.g. `webui_window pda native` |
| `webui_addon <папка> on\|off` | enable or disable an addon (by its folder name); with no arguments, list addons |
| `webui_permission <аддон> <право> ask\|on\|off` | an addon's permissions (addon, permission, value) |
| `webui_list` | windows, addons, widgets, conflicts |
| `webui_reload`, `webui_autoreload 1` | reload addons and pages from disk |
| `webui_stats` | frame and per-stage latency stats |
| `webui_devtools <вьюха>` | DevTools for a page view (only with `-dbg`) |

## Limitations

- Single-player and Windows x64 only. Full support on DX11 (DX10: `cpu` only; DX9: no pages).
- Chromium processes run without the OS sandbox (in CEF 156 it requires launching the game through `bootstrap.exe`),
  so addons have the same trust level as Lua mods. Remote content is blocked.
- The CEF runtime adds about 400 MB to the game.

## Licenses

- Our webui code (`src/xrGame/ext/webui/`, `webui_*` in the renderer and engine, `mods/webui/`, `docs/webui/`, `tools/*webui*`) —
  **GNU GPL v3** ([LICENSE](LICENSE)).
- The X-Ray engine and the rest of the tree are GSC Game World code under [License.txt](License.txt): non-commercial
  use only. Third-party libraries are under their own licenses.
- CEF is BSD; Chromium has its own licenses (`LICENSE.txt`, `CREDITS.html` in the CEF distribution).

Details: [NOTICE.md](NOTICE.md). This is a non-commercial project, not affiliated with GSC Game World. S.T.A.L.K.E.R. is
a trademark of GSC Game World.

## Acknowledgements

[GSC Game World](https://www.gsc-game.com/) — for X-Ray and the Zone · the Anomaly team ·
[themrdemonized/xray-monolith](https://github.com/themrdemonized/xray-monolith) and the authors of modded exes ·
[CEF](https://bitbucket.org/chromiumembedded/cef) and Chromium.
