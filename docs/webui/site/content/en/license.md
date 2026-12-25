---
title: Licences
description: Licences of the webui project for S.T.A.L.K.E.R. Anomaly - GNU GPL v3, the GSC Game World terms, licences of CEF and Chromium.
lead: The components of the repository are distributed under different terms. The GNU GPL does not apply to all files.
---

| Component | Licence |
|---|---|
| webui code: the engine module, pages, UI kit, SDK, addons, documentation | GNU GPL v3 |
| The X-Ray engine and changes in its files | The GSC Game World licence. Distribution is allowed together with the licence text, **commercial use is prohibited** |
| Chromium Embedded Framework | BSD |
| Chromium and its components | Their own licences, listed in the `LICENSE.txt` and `CREDITS.html` files of the CEF distribution |
| Libraries in the `sdk/` and `src/3rd party/` folders | Their own licences |

The assignment of files to licences is given in [`NOTICE.md`](repo:NOTICE.md). The full texts are in [`LICENSE`](repo:LICENSE) and [`License.txt`](repo:License.txt).

## Terms for addon authors

- An addon that uses the UI kit or contains code of the project is distributed under the GNU GPL v3 together with its source code.
- Textures, sounds and models of the game belong to their copyright holders. Do not include them in an addon without permission. Pages can [use the textures of the installed game](wiki:kit-themes#game-textures).

## Origin of the project

The project is based on [xray-monolith](https://github.com/themrdemonized/xray-monolith), a community-developed version of the X-Ray engine for Anomaly.

S.T.A.L.K.E.R. is a trademark of GSC Game World. The project is non-commercial and is not affiliated with GSC Game World.

## About this site

The site is generated from the files of the repository, does not load external resources and does not use visitor counters. The interactive examples run the code of the UI kit with test data.
