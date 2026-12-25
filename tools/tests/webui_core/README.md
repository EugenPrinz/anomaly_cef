# The core logic of webui without the game

    tools\tests\webui_core\build_and_run.bat

- `test_health.cpp`: `src/xrGame/ext/webui/webui_health.h` (a page that never paints, a view that stopped painting,
  the crash limit, the first frame on the screen).
- `menu_test.lua`: the real `webui_menu.script` and `webui_bridge.script` over a fake engine (LuaJIT of the NuGet
  package of the build, or `LUAJIT`): the browser late by 22 s, a page never ready, a load error, a page crash, a failed
  start, `when_ready`, the log lines of `open_window`, no raw `%d` in the log. `VERBOSE=1` prints the log.
- `mode_test.lua`: the HUD scripts and the world terminal in the native mode.
- `slices_test.lua`: the long work of the menu in parts of a few ms a frame (the saves, the tree of the options).
- `parts_test.lua`: the 3D icons show only the scope, silencer and launcher the weapon has on.
- `consent_test.lua`: a window stays open under a question of a permission.
