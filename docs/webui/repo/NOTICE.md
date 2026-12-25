# Licensing notice

This repository mixes code under different licenses. The `LICENSE` file (GNU GPL v3) does **not** cover the whole tree.

## GNU GPL v3 (`LICENSE`)

The web UI experiment written for this repository:

- `src/xrGame/ext/webui/` (the engine module, the CEF backend, `helper/webui_helper.cpp`)
- `src/xrEngine/webui_textures.h`
- `src/Layers/xrRenderDX10/webui_preview.cpp`
- `mods/webui/` (scripts, pages, the UI kit, the JS SDK, addons, shaders `webui_preview*`)
- `docs/webui/`
- `tools/build_webui_cef.ps1`, `tools/deploy_webui_cef.ps1`

## GSC Game World license (`License.txt`)

The X-Ray engine source and everything else in this tree, including the one-line `[ext:webui]` hooks and the webui
changes inside engine files (`SH_Texture.*`, `dx10SH_Texture.cpp`, `HUDManager.cpp`, `Level.cpp`,
`GamePersistent.cpp`, `script_engine_export.cpp`, project files), remain proprietary GSC Game World code under
`License.txt`: redistribution allowed with the notice, **no commercial use**. The engine includes changes by the
xray-monolith / modded exes community (see `docs/xray-monolith-README.md`).

## Third parties

- Libraries under `sdk/` and `src/3rd party/` keep their own licenses.
- Chromium Embedded Framework (not stored here; downloaded for the build): BSD license. Chromium and its components:
  their own licenses, listed in `LICENSE.txt` and `CREDITS.html` of the CEF distribution — ship those files with the CEF
  runtime.

S.T.A.L.K.E.R. is a trademark of GSC Game World. This project is not affiliated with GSC Game World. Non-commercial.
