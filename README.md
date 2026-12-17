# anomaly_cef — веб-интерфейсы для S.T.A.L.K.E.R. Anomaly на CEF

> **English summary.** An experimental fork of the Anomaly 1.5.3 engine ([xray-monolith](https://github.com/themrdemonized/xray-monolith))
> that renders game interfaces as HTML/CSS/JS pages through the Chromium Embedded Framework (off-screen, into engine
> textures). It adds a page/addon system for modders, a JS game SDK with permissions, live 3D item previews in pages,
> pages on world models, and keeps the native UI as a fallback. Single-player only. Work in progress.

Эксперимент: интерфейсы игры как обычные веб-страницы. Движок рисует их через CEF прямо в свои текстуры — поверх HUD,
в окнах, в главном меню и даже на моделях в мире. Родные интерфейсы не удаляются: игрок выбирает старую или новую
систему, а если веб-часть не работает, игра сама открывает родное окно.

**Статус:** ранний эксперимент, только одиночная игра. Ядро, UI-кит, JS SDK и система аддонов работают в игре; перенос
родных интерфейсов ещё не начат (сначала шлифовка). Возможны баги и изменения API.

## Что умеет

- **Страницы в игре.** HUD-виджеты, окна с фокусом и вводом, страницы в главном меню, страницы на моделях в мире
  (терминалы, экраны). Прозрачность, анимации, любые шрифты, полный Unicode.
- **Три способа отрисовки:** `cpu`, `shared` и `gpu` (общие текстуры D3D11, без копирования через процессор).
- **Живые 3D-модели предметов в страницах.** Отдельный «студийный» проход: своя камера и свет на каждую ячейку, без
  погоды и ночной экспозиции, модели грузятся в фоне, в ячейке крутится индикатор, пока модель не готова.
- **Синхронизация с кадром:** модели и страница сдвигаются в одном кадре игры (метка кадра в пикселях страницы).
- **Система аддонов.** Аддон — папка с `addon.ltx`, страницами, стилями и JS. Может заменить окно, добавить HUD-виджет,
  расширить чужую страницу, подключить тему. Приоритеты, конфликты в лог, горячая перезагрузка (`webui_reload`).
- **JS SDK игры** — функции игры для страниц (по образцу `lua_help`, но с правами): актёр, инвентарь, предметы, мир,
  новости КПК, хранилище аддона в сохранении. Типы для редактора — `game.d.ts`.
- **Безопасность.** Аддоны считаются недоверенными: мост к игре только у страниц `https://webui.local/` и только в
  главном фрейме, отправитель определяется движком, CSP без `eval` и встроенных скриптов, сеть закрыта (кроме хостов,
  разрешённых игроком), WebRTC выключен, опасные права (деньги, предметы, спавн, сеть) запрашиваются у игрока при
  первом использовании. Песочницы ОС для процессов страниц пока нет (см. «Ограничения»).
- **Текстуры игры в страницах:** `https://webui.local/tex/...`, области атласов (`/tex-regions.json`,
  `/tex-region/<id>.png`), иконки предметов (`/icon/<section>.png`) — новые окна выглядят как родные.
- **Состояние игры как CSS-переменные:** `--health`, `--radiation`, `--psy`, `--bleeding`, `--stamina`, `--emission`.
- **WebAssembly и Web Workers** работают (проверено в игре); тяжёлая логика может жить в фоне, не трогая кадр.
- **Замеры:** `webui_stats` — время каждого звена (страница → игра → Lua → кадр → экран), длинные кадры в логе.

## Что внутри

| Путь | Что это |
|---|---|
| `src/xrGame/ext/webui/` | модуль движка: CEF-бэкенд, вьюхи, ввод, Lua-API, консольные команды, реестр аддонов |
| `src/xrGame/ext/webui/helper/` | `webui_helper.exe` — процесс страниц CEF с JS-мостом `window.webui` |
| `src/Layers/xrRenderDX10/webui_preview.cpp` | студийный проход 3D-превью (DX11) |
| `src/xrEngine/webui_textures.h`, правки в `SH_Texture*`, `dx10SH_Texture.cpp` | текстуры `$webui$<вьюха>` в рендере |
| `mods/webui/gamedata/scripts/` | Lua: мост (`webui_bridge`), диспетчер SDK (`webui_kit_api`), 3D-иконки, демо |
| `mods/webui/gamedata/webui/kit/` | UI-кит и JS SDK: компоненты, скин на текстурах игры, `game.js`, `game.d.ts` |
| `mods/webui/gamedata/webui/addons/` | тестовые аддоны: `hud_web` (HUD, компас, редактор раскладки), `grid_inventory` (сеточный инвентарь), `barter` (бартер без своего Lua), `hud_fx` (экранные эффекты на WebGL, в работе) |
| `mods/webui/gamedata/webui/demo/`, `labs/` | демо-страницы и тесты (сеточный инвентарь, WASM/воркеры) |
| `mods/webui/gamedata/shaders/r3/webui_preview*` | шейдеры студийного превью |
| `docs/webui/` | документация (ниже) |
| `tools/build_webui_cef.ps1`, `tools/deploy_webui_cef.ps1` | сборка обвязки CEF и установка рантайма в игру |

Всё остальное — движок Anomaly [xray-monolith](https://github.com/themrdemonized/xray-monolith) (ветка
`all-in-one-vs2022-wpo`, коммит `c57fe5b9`) без изменений, кроме однострочных хуков `[ext:webui]` и записей в
проектах.

## Документация

| Документ | О чём |
|---|---|
| [`src/xrGame/ext/webui/README.md`](src/xrGame/ext/webui/README.md) | API модуля: Lua-функции `webui.*`, консольные команды, режимы, текстуры, безопасность |
| [`docs/webui/addon_api.md`](docs/webui/addon_api.md) | формат аддонов (`addon.ltx`), окна, HUD, расширения, темы, права и модель угроз |
| [`mods/webui/gamedata/webui/kit/README.md`](mods/webui/gamedata/webui/kit/README.md) | UI-кит и JS SDK игры: компоненты, данные, события, примеры |
| [`mods/webui/gamedata/webui/kit/game.d.ts`](mods/webui/gamedata/webui/kit/game.d.ts) | типы SDK для редактора |
| [`docs/webui/sdk_ideas.md`](docs/webui/sdk_ideas.md) | дорожная карта, решения, замеры, что выяснено по безопасности |
| [`docs/webui/ui_catalog.md`](docs/webui/ui_catalog.md) | каталог всех интерфейсов игры (для переноса) |
| [`mods/webui/gamedata/webui/addons/hud_web/README.md`](mods/webui/gamedata/webui/addons/hud_web/README.md) | пример большого аддона: HUD с компасом и редактором раскладки |
| [`docs/webui/BUILD.md`](docs/webui/BUILD.md) | сборка, установка в игру, проверка, известные проблемы |
| [`docs/xray-monolith-README.md`](docs/xray-monolith-README.md) | исходный README движка xray-monolith |

## Сборка

Нужны Windows x64, Visual Studio 2022 (MSVC v143, CMake) и Anomaly 1.5.3.

0. Клонировать с подмодулем: `git clone --recursive https://github.com/EugenPrinz/anomaly_cef.git`
   (или `git submodule update --init` в уже клонированном).
1. Скачать **CEF 156.0.34** minimal для windows64 — `cef_binary_156.0.34+g69a489b+chromium-156.0.8078.129_windows64_minimal`
   с <https://cef-builds.spotifycdn.com/index.html> — и распаковать в `src/3rd party/cef/` (в репозитории его нет).
2. Собрать обвязку CEF и процесс страниц:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1
   ```
3. Собрать движок с включённым модулем (страницы `shared`/`gpu` и 3D-превью — только DX11):
   ```powershell
   & "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe" src\engine-vs2022.sln /p:Configuration=DX11 /p:Platform=x64 /p:EnableWebUI=true /m
   ```
   Без `EnableWebUI=true` собирается обычный движок без CEF. Результат — `_build\_game\bin_dbg\AnomalyDX11.exe`.
4. Установить в игру: exe — в `<игра>\bin\`, содержимое `mods\webui\gamedata\` — в `<игра>\gamedata\`, рантайм CEF
   и `webui_helper.exe` — в `<игра>\bin\cef\` (около 400 МБ):
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 -GameDir "D:\Games\Anomaly"
   ```

Подробности, проверка и известные проблемы — [`docs/webui/BUILD.md`](docs/webui/BUILD.md).

## Быстрый старт в игре

- Запуск с `-dbg` открывает DevTools страниц (`webui_devtools <вьюха>`); без него DevTools недоступны.
- **Insert** — сеточный инвентарь, **Home** — демо-панель, **Scroll Lock** — витрина UI-кита, **F8** — редактор
  раскладки HUD (аддон `hud_web`).
- Консоль:

| Команда | |
|---|---|
| `webui_mode web\|native` | вся игра на новых или родных интерфейсах |
| `webui_window <id> web\|native\|default` | режим одного окна (например, `webui_window hud native`) |
| `webui_list` | вьюхи, аддоны, окна, конфликты |
| `webui_reload`, `webui_autoreload 1` | перечитать аддоны и страницы с диска |
| `webui_permission <аддон> <право> ask\|on\|off` | права аддонов |
| `webui_open <вьюха> <страница>`, `webui_close <вьюха>` | открыть страницу вручную |
| `webui_stats` | замеры: кадры, задержки по звеньям |
| `webui_paint cpu\|shared\|gpu` | способ отрисовки |

## Свой аддон за минуту

`gamedata/webui/addons/my_addon/addon.ltx`:

```ini
[addon]
name        = Мой аддон
version     = 1.0
requires    = 2
permissions = ui.notify, storage

[hud]
my_widget = widget.html
```

`widget.html` — обычная страница (скрипты только файлами, встроенные `<script>` запрещены CSP); данные игры — через
JS SDK кита (`kit/js/game.js`). Дальше — [`docs/webui/addon_api.md`](docs/webui/addon_api.md) и
[`kit/README.md`](mods/webui/gamedata/webui/kit/README.md). Пример без Lua — `kit/examples/lockpick/`.

## Ограничения

- Только одиночная игра, Windows x64; полноценно — рендер DX11 (DX10 — только `cpu`, DX9 — без страниц).
- Процессы страниц Chromium работают без песочницы ОС: в CEF 156 песочница на Windows требует запускать игру через
  `bootstrap.exe` как DLL. Аддоны поэтому имеют тот же уровень доверия, что и Lua-моды; удалённый контент закрыт.
- Рантайм CEF добавляет к игре около 400 МБ.

## Лицензии

- **Код этого эксперимента** (модуль `src/xrGame/ext/webui/`, `src/xrEngine/webui_textures.h`,
  `src/Layers/xrRenderDX10/webui_preview.cpp`, `mods/webui/`, `docs/webui/`, `tools/*webui*`) — **GNU GPL v3**,
  см. [`LICENSE`](LICENSE).
- **Движок X-Ray** и всё остальное дерево — проприетарный код GSC Game World на условиях [`License.txt`](License.txt)
  (некоммерческое использование), с правками сообщества xray-monolith; сторонние библиотеки в `sdk/` и
  `src/3rd party/` — под своими лицензиями.
- **CEF** — BSD, Chromium — свои лицензии (`LICENSE.txt` и `CREDITS.html` в дистрибутиве CEF).
- Подробно — [`NOTICE.md`](NOTICE.md).

Проект некоммерческий. S.T.A.L.K.E.R. — торговая марка GSC Game World; проект с ней не связан.

## Благодарности

[GSC Game World](https://www.gsc-game.com/) за X-Ray, команде Anomaly, [themrdemonized/xray-monolith](https://github.com/themrdemonized/xray-monolith)
и всем авторам modded exes, [CEF](https://bitbucket.org/chromiumembedded/cef) и Chromium.
