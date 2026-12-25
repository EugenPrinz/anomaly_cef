---
title: Швидкий старт з UI-кітом
description: Створення вікна на UI-кіті webui - під'єднання, перше вікно обміну предметами, перегляд у браузері, склад файлів.
lead: UI-кіт — це набір компонентів, оформлених у стилі гри. Він складається з модулів ES і файлів CSS, не потребує збирання, npm і під'єднання до інтернету.
---

@demo src="kit/showcase.html" addr="https://webui.local/kit/showcase.html" poster="kit-components.webp" caption="Вітрина UI-кіта. На сайті використовується спрощене оформлення без текстур гри. У грі вітрина відкривається клавішею Scroll Lock." w=1400 h=820

## Перше вікно {#quick}

У прикладі створюється вікно торговця з двома сітками предметів. Сторінка `gamedata\webui\mymod\shop.html` під'єднує стилі UI-кіта та модуль:

```html
<!doctype html>
<html lang="uk">
<head>
	<meta charset="utf-8">
	<link rel="stylesheet" href="/kit/kit.css">
	<script type="module" src="shop.js"></script>
</head>
<body></body>
</html>
```

Файл `gamedata\webui\mymod\shop.js` описує вміст вікна:

```js
import kit, { ui, h, game, computed } from '/kit/js/kit.js';

await kit.boot({ page: 'mymod.shop' });

const player = game.inventory('actor');
const trader = game.inventory('trader');

const grid = (inventory, id) => ui.itemGrid({
	id, cols: 10, rows: 8, items: inventory.items,
	onMove: async ({ item, from }) => from === id || (await game.act('move', item.id, { to: id })).ok,
	onContext: (item, x, y) => kit.contextMenu({ title: item.name, x, y, items: [
		{ id: 'use', label: 'Використати', disabled: item.cat !== 'consumable', onSelect: () => game.act('use', item.id) },
	] }),
});

document.body.append(ui.window({
	title: 'Торговець', center: true, width: 1400, height: 820,
	body: h('div', { class: 'kit-row', style: 'align-items: flex-start' },
		grid(player, 'actor'),
		grid(trader, 'trader'),
		ui.panel({ title: 'Гроші', body: h('b', { text: computed(() => kit.fmt.money(player.info.money.value)) }) })),
	onClose: () => { kit.bridge.send('close'); return false; },
}));
```

Lua-скрипт дозволяє сторінці доступ до інвентарю торговця та відкриває вікно:

@same 3

UI-кіт самостійно отримує зміни даних, оновлює змінені предмети, відображає 3D-моделі, підказки та меню, обробляє перетягування, клавіатуру й геймпад.

## Перегляд у браузері {#preview}

Сторінки можна розробляти без запуску гри. Запустіть локальний вебсервер із коренем у папці `gamedata\webui\`:

@same 4

Вітрина доступна за адресою `http://localhost:8080/kit/showcase.html`. Поза грою UI-кіт використовує імітацію: вбудований модуль відповідає на запити сторінки тестовими даними.

| Параметр адреси | Дія |
|---|---|
| `?theme=pda` | Вмикає тему |
| `?tab=grid` | Відкриває вказану вкладку вітрини |
| `?addons=addons/x/main.js` | Завантажує модулі аддонів |
| `?debug=1` | Записує повідомлення в консоль браузера |

Власні тестові дані задає параметр `kit.boot({ mock: (msg, emit) => … })`.

::: note Перегляд із текстурами гри
Скрипт `kit\tools\preview_server.py` передає сторінці текстури та значки зі встановленої гри. Для роботи потрібні Python і бібліотека Pillow: `python preview_server.py --game "D:\Games\Anomaly" --port 8080`.
:::

## Склад {#files}

| Файл або папка | Призначення |
|---|---|
| `kit.css` | Єдина точка під'єднання стилів |
| `css/tokens.css` | Змінні оформлення: кольори, розміри, шрифти, анімація |
| `themes/` | Готові теми: `pda`, `contrast`, `compact` |
| `js/kit.js` | Точка входу. Експортує всі модулі UI-кіта |
| `js/state.js` | [Сигнали та колекції](wiki:kit-state) |
| `js/game.js` | [Дані гри](wiki:kit-data) і виклики [JS SDK](wiki:sdk) |
| `js/ui/` | [Компоненти](wiki:kit-components) і [сітка предметів](wiki:kit-grid) |
| `js/addons.js` | [Слоти, хуки та завантаження модулів](wiki:extend) |
| `js/tutorial.js` | [Уроки](wiki:tutorials) |
| `js/mock.js` | Імітація гри для перегляду у браузері |
| `game.d.ts` | [Описи типів](wiki:sdk#types) для редактора коду |
| `examples/` | Приклади: модуль аддона та мінігра на JS SDK |
| `showcase.html` | Вітрина компонентів |
