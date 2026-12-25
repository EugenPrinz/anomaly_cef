# tutorial — уроки интерфейсов игры (встроенный аддон webui)

Содержимое обучения: уроки в JSON, объявленные в `addon.ltx` секцией `[tutorial]` — тем же форматом, что у любого
аддона (`docs\webui\addon_api.md`, «Обучение»). Движок уроков — в ките (`kit/js/tutorial.js`, `kit.boot` подключает
его в каждой странице), Lua — `scripts\webui_tutorial.script` (список уроков включённых аддонов, копия прогресса).

| Файл | Уроки (id `tutorial.<id>`) | Окно |
|---|---|---|
| `lessons/intro.json` | `intro` — новый интерфейс, как вернуть родные окна, F1 (один раз, в первом web-окне; `webui_tutorial.on_ui_choice("web")` показывает снова) | все, кроме HUD |
| `lessons/inventory.json` | `inv.basics`, `inv.stacks`, `inv.near`, `inv.over` | `inventory` (аддон grid_inventory) |
| `lessons/pda.json` | `pda.basics`, `pda.list` (список заданий, закрепить на HUD) | `pda` (аддон pda) |
| `lessons/hud.json` | `hud.editor` (редактор HUD) | `hud` (аддон hud_web) |
| `lessons/addons.json` | `addons.manager` | менеджер аддонов |
| `lessons/compare.json` | `compare.hover`, `compare.window` | inventory, barter.main (аддон item_compare) |
| `lessons/barter.json` | `barter.basics` | `barter.main` (аддон barter) |

Уроки окна аддона показываются, только пока включены и этот аддон, и сам `tutorial`. Якоря `data-tut` и события
`kit:tut` ставят владельцы страниц (список — в описании формата). Выключить все уроки игры — переключатель аддона
«Обучение» в менеджере аддонов или `webui_addon tutorial off`. Предпросмотр: любая страница кита в браузере читает
`addons/tutorial/addon.ltx` сама (`?tutaddons=`).
