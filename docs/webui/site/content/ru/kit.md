---
title: Быстрый старт с UI-китом
description: Создание окна на UI-ките webui - подключение, первое окно обмена предметами, просмотр в браузере, состав файлов.
lead: UI-кит — это набор компонентов, оформленных в стиле игры. Он состоит из модулей ES и файлов CSS, не требует сборки, npm и подключения к интернету.
---

@demo src="kit/showcase.html" addr="https://webui.local/kit/showcase.html" poster="kit-components.webp" caption="Витрина UI-кита. На сайте используется упрощённое оформление без текстур игры. В игре витрина открывается клавишей Scroll Lock." w=1400 h=820

## Первое окно {#quick}

В примере создаётся окно торговца с двумя сетками предметов. Страница `gamedata\webui\mymod\shop.html` подключает стили UI-кита и модуль:

```html
<!doctype html>
<html lang="ru">
<head>
	<meta charset="utf-8">
	<link rel="stylesheet" href="/kit/kit.css">
	<script type="module" src="shop.js"></script>
</head>
<body></body>
</html>
```

Файл `gamedata\webui\mymod\shop.js` описывает содержимое окна:

```js
import kit, { ui, h, game, computed } from '/kit/js/kit.js';

await kit.boot({ page: 'mymod.shop' });

const player = game.inventory('actor');
const trader = game.inventory('trader');

const grid = (inventory, id) => ui.itemGrid({
	id, cols: 10, rows: 8, items: inventory.items,
	onMove: async ({ item, from }) => from === id || (await game.act('move', item.id, { to: id })).ok,
	onContext: (item, x, y) => kit.contextMenu({ title: item.name, x, y, items: [
		{ id: 'use', label: 'Использовать', disabled: item.cat !== 'consumable', onSelect: () => game.act('use', item.id) },
	] }),
});

document.body.append(ui.window({
	title: 'Торговец', center: true, width: 1400, height: 820,
	body: h('div', { class: 'kit-row', style: 'align-items: flex-start' },
		grid(player, 'actor'),
		grid(trader, 'trader'),
		ui.panel({ title: 'Деньги', body: h('b', { text: computed(() => kit.fmt.money(player.info.money.value)) }) })),
	onClose: () => { kit.bridge.send('close'); return false; },
}));
```

Lua-скрипт разрешает странице доступ к инвентарю торговца и открывает окно:

```lua
webui_kit.allow("shop", trader:id(), "trader")
webui.open("shop", "mymod/shop.html")
webui.hud("shop", true)
webui.focus("shop", true)
webui_bridge.on("shop", function(msg)
	if msg.type == "close" then webui.close("shop") end
end)
```

UI-кит самостоятельно получает изменения данных, обновляет изменившиеся предметы, отображает 3D-модели, подсказки и меню, обрабатывает перетаскивание, клавиатуру и геймпад.

## Просмотр в браузере {#preview}

Страницы можно разрабатывать без запуска игры. Запустите локальный веб-сервер с корнем в папке `gamedata\webui\`:

```powershell
python -m http.server 8080 -d mods\webui\gamedata\webui
```

Витрина доступна по адресу `http://localhost:8080/kit/showcase.html`. Вне игры UI-кит использует имитацию: встроенный модуль отвечает на запросы страницы тестовыми данными.

| Параметр адреса | Действие |
|---|---|
| `?theme=pda` | Включает тему |
| `?tab=grid` | Открывает указанную вкладку витрины |
| `?addons=addons/x/main.js` | Загружает модули аддонов |
| `?debug=1` | Записывает сообщения в консоль браузера |

Собственные тестовые данные задаёт параметр `kit.boot({ mock: (msg, emit) => … })`.

::: note Просмотр с текстурами игры
Скрипт `kit\tools\preview_server.py` передаёт странице текстуры и значки из установленной игры. Для работы требуются Python и библиотека Pillow: `python preview_server.py --game "D:\Games\Anomaly" --port 8080`.
:::

## Состав {#files}

| Файл или папка | Назначение |
|---|---|
| `kit.css` | Единая точка подключения стилей |
| `css/tokens.css` | Переменные оформления: цвета, размеры, шрифты, анимация |
| `themes/` | Готовые темы: `pda`, `contrast`, `compact` |
| `js/kit.js` | Точка входа. Экспортирует все модули UI-кита |
| `js/state.js` | [Сигналы и коллекции](wiki:kit-state) |
| `js/game.js` | [Данные игры](wiki:kit-data) и вызовы [JS SDK](wiki:sdk) |
| `js/ui/` | [Компоненты](wiki:kit-components) и [сетка предметов](wiki:kit-grid) |
| `js/addons.js` | [Слоты, хуки и загрузка модулей](wiki:extend) |
| `js/tutorial.js` | [Уроки](wiki:tutorials) |
| `js/mock.js` | Имитация игры для просмотра в браузере |
| `game.d.ts` | [Описания типов](wiki:sdk#types) для редактора кода |
| `examples/` | Примеры: модуль аддона и мини-игра на JS SDK |
| `showcase.html` | Витрина компонентов |
