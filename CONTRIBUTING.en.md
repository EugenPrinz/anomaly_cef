# Contributing

[Русский](CONTRIBUTING.md) · [Українська](CONTRIBUTING.uk.md) · **English**

Thank you for wanting to help. This page says what we accept, how the repository is laid out and what to check before a pull
request.

## Ways to help

- **Bugs.** Open an issue: what you did, what you expected, what happened, your video card, the renderer (DX8–DX11), your mod
  list. Attach the newest `xray_*.log`, `webui_cef.log` and the `.mdmp` file, if there is one, from `appdata\logs`. Look through
  the logs first: they may hold personal data, such as your Windows user name.
- **Addons and pages.** New windows, widgets, themes, lessons.
- **Documentation and translations.** Russian, Ukrainian, English.
- **The engine.** Fixes and new functions of the webui module, fixes of bugs of X-Ray itself.

Before a large piece of work (a new window, a new API function, a change of the `addon.ltx` format) open an issue and describe the
idea. Small fixes can be sent right away.

## What is where

| Folder | What |
|---|---|
| `src/xrGame/ext/webui/` | the engine module, CEF, the page process |
| `mods/webui/gamedata/webui/kit/` | the UI kit and the JS SDK |
| `mods/webui/gamedata/webui/addons/` | the addons of the release |
| `mods/webui/gamedata/scripts/` | the Lua part, the `webui_*.script` files |
| `mods/webui_demo/` | demos and debug keys, not in the release |
| `docs/webui/` | the documentation and the sources of the site |
| `tools/`, `tools/tests/webui_*` | building, packing a release, tests |

## What must not be in a pull request

- **Files of the original repository in `mods/webui`.** The `gamedata/` folder at the root belongs to the Modded Exes. We do not
  change it, copy it or ship it. `tools/pack_webui.ps1` checks this and stops.
- **Files of the game itself:** configs, scripts, textures, models. For a texture of the game use the kit (`kit/js/textures.js`), to
  change an XML use DXML.
- **Built files:** exe, dll, pdb, CEF, the `_build` folder.
- **Other people's code and art** without a license compatible with GPLv3. Name the source in the description.
- **Unrelated changes:** reformatting of files, edits of other engine systems.

## The engine

1. All webui code lives in `src/xrGame/ext/webui/`. In the other engine files, one call marked `[ext:webui]` where possible.
2. A build without `EnableWebUI=true` must compile and work as before.
3. The main thread does not wait for the browser. If a page fails to load or CEF does not start, the native window opens.
4. Check more than DX11: on DX8 and DX9 the CPU paints the pages, on DX8–DX10 there are no 3D models in the cells.
5. If you fixed a bug of X-Ray itself, add a row to `docs/webui/engine_fixes.md`: what the player saw, the cause, the file.

## Pages and addons

1. An addon is a folder with `addon.ltx`. Give the name and the description in Russian and English and add a `README.md`.
2. Scripts go into files of their own. An inline `<script>`, `eval` and code loaded from the network are forbidden.
3. Ask only for the permissions the addon can not work without. A refusal of the player must not break the page.
4. An addon can be switched off at any time: the native window and HUD must come back by themselves.
5. **No hotkeys of your own.** Use the keys of the game, the menu of an item or the Settings button of the addons manager
   (`webui_kit_addons.register_settings`). Debug keys go into `mods/webui_demo` only.
6. Use the components of the kit: they already handle themes, focus, scale and language.
7. A hidden page must not paint anything. An animation that never stops needs a measurement to justify it.

## Security

Addons are not trusted. Do not weaken the checks of the message source, the permissions, the CSP or the list of sites. Do not use
`loadstring` in Lua on data that came from a page. Every new SDK function that changes the game needs a permission.

If you found a vulnerability, do not write the details in a public issue. Open an issue that asks for contact, without details.

## Style

- Code and comments are in English, in the style of the lines around them. Indentation is tabs.
- `.script` files and the Russian `configs/text/rus/*.xml` are **Windows-1251** with CRLF line ends. JS, HTML, CSS and Markdown are UTF-8.
- Page texts are both Russian and English: `tx('Русский', 'English')`.
- If a function, a command or a key changed, update the documentation in the same pull request. Russian is the main language. If you
  can not translate, say so and we will do it.

## Checks

1. Build the project with the [guide](docs/webui/en/BUILD.md). The fast build is enough to check a change: `tools\build_dev.ps1`.
2. The pages of the kit open in a normal browser without the game:
   `python mods/webui/gamedata/webui/kit/tools/preview_server.py`. How to run the tests is in `tools/tests/webui_*/README.md`.
3. Check the change in the game: with `webui_mode web` and with `webui_mode native`, loading a save and changing the level.
4. Look at the log: there must be no new `! webui` lines.

## Pull requests

- One pull request, one topic. Branch from `main`.
- The commit title: `webui: what changed`.
- In the description: why, what changed, what was checked and on which renderer, what was **not** checked. Add a screenshot for a
  window, and numbers before and after for speed.
- If an AI helped, say so. You answer for the code you send.

## License

By sending a change you agree to release it under the license of the part it changes: the webui code under GNU GPL v3
([LICENSE](LICENSE)), the engine files under the [License.txt](License.txt) of GSC Game World. See [NOTICE.md](NOTICE.md). The
project is non-commercial.
