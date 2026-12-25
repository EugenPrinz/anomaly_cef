# The start of CEF outside the game

`cef_bench.cpp` starts CEF with the settings and the switches of `src/xrGame/ext/webui/webui_backend_cef.cpp`
(`init_on_thread`) and prints one line: the ms of each step from the start of the process, and what the disk did
(hard faults and bytes read by ours and by Defender).

Build (CMake of Visual Studio; the CEF wrapper of the engine's build must exist):

    cmake -S tools/tests/webui_cef -B _build/cef_bench/build2 -G "Visual Studio 17 2022" -A x64
    cmake --build _build/cef_bench/build2 --config Release

Run:

    cef_bench <bin\cef> <profile dir | -> [prep=none|read|image|keep|few] [sw=switch[=v]]... [nopage]
              [kill=renderer|gpu] [eat=<MB>] [wait=<s>]
    cef_bench busy <kb per read> <threads>       a busy disk: random unbuffered reads of the game's archives
    run.ps1 -Root <folder> [-Prep few] [-N 3]    cold runs: each on a fresh copy of bin\cef written past the cache

- `prep=read` reads all of bin\cef (what the game did before 23.12); `prep=few` maps and holds only the files the start
  needs (what the game does now, `warm_files` in webui.cpp).
- `kill=renderer|gpu` kills the page or the GPU process after the first frame: the line says whether
  `OnRenderProcessTerminated` came, the reload, and the next frame (`repaint` / `NO_REPAINT`, then an Invalidate).
- `eat=<MB>` takes and touches that much memory after the prep, `wait=<s>` pauses (the game loading its menu).
- `MODS=1` lists the files of bin\cef loaded as modules by all the processes.

The results of 23.12 are in `docs/webui/notes/2026-12-23_core.md`.

# From the data of the game to the pixels of a page

`latency_bench.cpp` (the same build, target `latency_bench`): a loop of game frames sends a number each frame, the page
puts it into a pixel, OnAcceleratedPaint reads it. It compares the clock of CEF with BeginFrames sent by the game, and
the latch at the start of a frame with the latch just before the UI.

    latency_bench <bin\cef> [game=60] [cpu=8] [gpu=10] [n=180] [pad=<KB>] [cases=now60,timer120,ext,extlate]

The game must be closed (it needs the GPU for itself). Results: `docs/webui/notes/2026-12-24_latency.md`.

More: `wake=<n>` shows a hidden page n times (suspended by `WasHidden`, or only left without BeginFrames);
`sw=<switch>,<switch>` adds switches of Chromium.

# The real backend without the game

`backend_test.cpp` compiles `src/xrGame/ext/webui/webui_backend_cef.cpp` itself: data to picture, hidden pages, a game
that stands, the rates, a resize, a reload, a page preloaded hidden.

    backend_test <bin\cef> <work dir> site youtube|google [query] [seconds]

opens a real site (the network is needed) and counts its pictures each second; the title tells what the page itself sees
(the time of the video, `raf` - the frames of its main thread: a number that stands means a frozen page). `SITE_GPU=1` -
painted as in the game, `WEBUI_SW="-name;name=value"` - without a switch of Chromium or with one more.

    backend_test <bin\cef> <folder for its page and profile> [game | cef | idle | stress [rounds] | reload]

- no mode: `game` (frames made for the game) and `cef` (`webui_game_frames 0`), each with checks; exit code 1 on a failure
- `idle`: ms from the data to the picture for a page that stood still, at 60, 100 and 200 fps
- `stress`: animation, a standing game, rates, hides, resizes and reloads in rounds; every step must answer within a second
- `BT_VERBOSE=1` prints each time
- `scroll [sec]`: a long list scrolled with the mouse moving, in each paint mode: the pictures a second
- `wheel [webui folder] [page]`: single notches of the wheel: the time to the first picture and the pictures a notch. With a
  page of the kit (`wheel <repo>\mods\webui\gamedata\webui addons/grid_inventory/inventory.html`) it runs on its demo data;
  the preview server has to be up on port 8093; `CSS=...` adds styles
- `back`: "back" and "forward" of a site
- `PAINT=cpu|shared` instead of gpu, `PLAIN=1` shared textures without a mutex (DX10), `CANT_OPEN=1` a renderer that can't
  open them, `GPU_MS=<n>` a GPU load of n ms a frame. Not with the game running: the load is then measured wrong

Mode `screen` (`backend_test <cef> <work dir> screen`, 15 s): the layer of the loading screen over a small window, the main
thread stands for 0.7 s at a time, the page must go on (over 45 frames a second, no gap of 60 ms), then the layer closes.
Mode `site` with a video also turns its full screen on and leaves it as Esc does.

# Clicks that wait, pages that stand (24.12)

    backend_test <cef> <work dir> stand [seconds]     the frames of a page are taken away; the backend must wake it
    backend_test <cef> <work dir> tabs [seconds]      a made-up page: a big scaled map, tabs, the mouse moving, clicks
    backend_test <cef> <work dir> open [rounds]       a page opened again and again next to others
    backend_test <cef> <work dir> pda <gamedata\webui> <fixture_eng.json> [seconds] [seed]

`pda` is the real page of the PDA with the answers of its script (`tools/tests/webui_pda/out/fixture_eng.json`) and the
textures of the game: start `kit/tools/preview_server.py --port 8093` first. Any mode with `GPU_MS=<ms>`: a game that
draws that long each frame (22 - the GPU is full).

A page that gets no frames, for sure: `SITE_GPU=1 WEBUI_KEEP_SWITCH=1 SITE_KICK=<none|washidden|hidden|pause|resize|invalidate|focus>
backend_test ... site youtube v=<id> 28` - after some seconds the main thread of YouTube gets none; `SITE_KICK` is tried on it.
Give a new work folder one run first: the first start on an empty profile is slow (up to 10 s on a hard disk).
