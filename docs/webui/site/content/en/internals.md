---
title: Architecture
description: The architecture of webui - processes and threads, the path of a frame from Chromium to the X-Ray renderer, paint modes, file storage, performance measurement.
lead: Chromium paints a page off screen into a shared texture of the graphics card. The renderer of the engine uses this texture when it builds a game frame.
---

## Overview {#overview}

```
Lua: webui.*  ──►  webui.cpp  ──►  webui_backend_cef.cpp  ──►  webui_helper.exe
                   registry,       windowless CEF browsers,     pages, V8,
                   permissions,    frame reception              window.webui
                   input                  │
                                          ▼
X-Ray renderer  ◄──  texture $webui$<view>  ◄──  finished page frame
```

| Component | Purpose |
|---|---|
| Game process | Controls the browser, checks permissions, handles messages and passes input |
| `webui_helper.exe` | Runs pages, painting and service tasks of Chromium. Provides pages with the `window.webui` object |
| Addon registry | Reads manifests and determines window pages, the load order and conflicts. Works without the browser too |

## Threads and frames {#threads}

Chromium uses its own threads and does not occupy the main thread of the game. Three buffers are created for each page: the browser writes a new frame to one, the second contains a finished frame, and the renderer uses the third. As a result, neither the browser nor the game waits for the other.

The browser starts in the background, beginning in the main menu. Windows opened before it is ready are displayed in their original version.

Pages do not create windows over the game. JavaScript dialogs, browser context menus and `window.open` are disabled, and `<select>` lists are displayed inside the frame. DevTools are the only separate window.

## Paint modes {#paint}

The mode is set by the `webui_paint` command:

| Mode | Page painting | Transfer to the game |
|---|---|---|
| `gpu` | On the graphics card. The default mode | Copying of the shared texture on the graphics card |
| `shared` | On the processor | Upload to the shared texture by a browser thread, then copying on the graphics card |
| `cpu` | On the processor | Upload of the changed area by the main thread of the game |

The `gpu` and `shared` modes require DirectX 11. In DirectX 10 and in case of a graphics card error, `cpu` is used and the reason is written to the log. When the mode changes, open pages are reloaded.

## Synchronization with game frames {#game-frames}

In the `gpu` mode the game decides when a page is painted. In each frame it first passes messages and input to the page, then starts painting and uses the newest finished frame. This lets a page display the data of the current game frame.

The `webui_game_frames 0` command turns synchronization off: pages are painted by the browser timer. This value is intended for performance comparison.

## Files and addresses {#files}

| Address or path | Content |
|---|---|
| `https://webui.local/<path>` | The file `gamedata\webui\<path>`. Virtual folders of Mod Organizer 2 are supported, `.db` archives are not |
| `https://webui.local/tex/…`, `/icon/…` | [Game textures and icons](wiki:kit-themes#game-textures) |
| `<game>\bin\cef\` | Chromium files and `webui_helper.exe` |
| `<game>\webui_cache\` | The browser profile: `localStorage` and cookies |
| `appdata\logs\webui_cef.log` | The Chromium log |

Pages are loaded from disk without caching. When serving HTML, the engine adds themes and extensions to `<head>`.

## Game state in CSS {#css}

The `<html>` element of each page has CSS variables that are updated when the state of the player changes:

| Variable | Value |
|---|---|
| `--health`, `--stamina` | Health and stamina, from 0 to 1 |
| `--radiation`, `--psy`, `--bleeding` | Radiation, psi influence and bleeding, from 0 to 1 |
| `--emission` | An emission: 0 or 1 |

@same 2

## Performance measurement {#stats}

| Tool | Purpose |
|---|---|
| `webui_stats` | The frame count and latency of each page: message delivery, Lua processing time, the time from input to a frame and from a frame to the screen |
| `-webui_bench` | Comparison of the paint modes |
| The `~ webui: long frame` message | Written if a game frame took longer than 50 ms. Contains the time spent by webui |

The results depend on the computer and the content of the pages, so the documentation does not give reference values.

@fig wasm-workers.webp "A test page in the game: WebAssembly and workers are available; eval, the network and WebRTC are blocked"
