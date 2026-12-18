<div align="center">

# 📚 webui documentation

[Русский](../README.md) · [Українська](../uk/README.md) · **English**

*Translated from Russian; if they differ, the Russian text is authoritative.*

</div>

Web UIs for S.T.A.L.K.E.R. Anomaly on CEF: how to build it, how the engine side works, how to write addons.

## Where to start

| You are… | Read |
|---|---|
| 🎮 **A player** who wants to install and play | [Building and installing](BUILD.md) → the "Installing into the game" section |
| 🧩 **A modder** who wants your own window, widget or mechanic | [Addons: format, permissions, security](addon_api.md) → [UI kit and JS SDK](kit.md) |
| 🔧 **An engine developer** | [Engine API](../../../src/xrGame/ext/webui/README.md) → [Building](BUILD.md) |

## Documents

| Document | Covers |
|---|---|
| [BUILD.md](BUILD.md) | building CEF and the engine, installing into the game, verification, known issues |
| [addon_api.md](addon_api.md) | `addon.ltx`, windows, HUD widgets, `[extend]`, themes, dialogs, lessons, permissions, threat model |
| [UI kit and JS SDK](kit.md) | components, the skin built on game textures, `game.*`, events, examples |
| [game.d.ts](../../../mods/webui/gamedata/webui/kit/game.d.ts) | SDK typings for your editor |
| [Engine API](../../../src/xrGame/ext/webui/README.md) | `webui.*` Lua functions, console, modes, textures, security (the module's README, written in English) |
| [sdk_ideas.md](../sdk_ideas.md) | roadmap, decisions, measurements (Russian only) |
| [ui_catalog.md](../ui_catalog.md) | catalog of all the game's interfaces to be ported (Russian only) |

## Bundled addons

Every addon has its own `README.md` in its folder: [`mods/webui/gamedata/webui/addons/`](../../../mods/webui/gamedata/webui/addons/).
Good examples to start with:

- `kit/examples/lockpick` — a small mini-game on the SDK, no Lua;
- `addons/barter` — a whole mechanic without a single line of its own Lua;
- `addons/item_compare` — extending another addon's window with `[extend]`;
- `addons/hud_web` — a HUD widget with a layout editor.

> The primary documentation language is Russian. The Ukrainian and English translations are made from a snapshot and may
> lag behind; if they differ, the Russian text is authoritative.
