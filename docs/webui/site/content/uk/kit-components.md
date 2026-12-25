---
title: Компоненти
description: Довідник компонентів UI-кіта webui - вікна, вкладки, кнопки, поля введення, списки, меню, діалоги, сповіщення.
lead: Компонент — це функція `ui.<ім'я>(props)`, яка повертає елемент сторінки. Замість значення властивості можна передати сигнал: після його зміни компонент оновлюється автоматично.
---

@fig kit-components.webp "Вітрина UI-кіта з текстурами гри. Перегляд у браузері з тестовими даними"

## Приклад

```js
import kit, { ui, h, signal, toast } from '/kit/js/kit.js';

const volume = signal(0.7);
const mode = signal('quiet');

document.body.append(ui.panel({
	title: 'Рація',
	body: h('div', { class: 'kit-col' },
		ui.field({ label: 'Гучність', control: ui.slider({ min: 0, max: 1, step: 0.05, value: volume }) }),
		ui.field({ label: 'Режим', control: ui.select({
			options: [{ value: 'quiet', label: 'Тихий' }, { value: 'loud', label: 'Гучний' }],
			value: mode,
		}) }),
		ui.button({ label: "Перевірити зв'язок", variant: 'primary', onClick: () => toast("Зв'язок установлено") })),
}));
```

## Вікна та контейнери {#containers}

| Компонент | Опис | Основні властивості |
|---|---|---|
| `window` | Вікно із заголовком. Клавіша `Esc` закриває останнє відкрите вікно | `title`, `sub`, `icon`, `tools`, `body`, `footer`, `closable`, `onClose`, `width`, `height`, `x`, `y`, `center`, `draggable`, `animate` |
| `panel`, `card` | Контейнер із заголовком | `title`, `body` |
| `tabs` | Вкладки. Вміст створюється під час першого відкриття | `items: [{ id, label, icon, badge, content }]`, `value`, `onChange` |

Якщо `onClose` повертає `false`, вікно залишається відкритим.

## Елементи керування {#controls}

| Компонент | Опис | Основні властивості |
|---|---|---|
| `button` | Кнопка. Варіанти: `primary`, `ghost`, `danger` | `label`, `icon`, `variant`, `size`, `hotkey`, `tip`, `disabled`, `active`, `onClick` |
| `closeButton` | Кнопка закриття | `onClick` |
| `input`, `textarea` | Текстові поля. Сигнал у `value` оновлюється під час введення | `value`, `placeholder`, `type`, `prefix`, `suffix`, `onInput`, `onChange`, `onEnter` |
| `select` | Вибір зі списку | `options: [{ value, label, disabled }]`, `value`, `onChange` |
| `checkbox`, `toggle` | Прапорець і перемикач | `label`, `checked`, `onChange`, `disabled` |
| `slider` | Повзунок | `min`, `max`, `step`, `value`, `format`, `onInput`, `onChange` |
| `field` | Підпис і пояснення до елемента керування | `label`, `aside`, `control`, `hint` |

## Відображення даних {#display}

| Компонент | Опис | Основні властивості |
|---|---|---|
| `progress` | Індикатор виконання або запасу | `value`, `max`, `label`, `showValue`, `variant`, `segments`, `auto` |
| `badge` | Мітка | `text`, `variant` |
| `kv` | Список «параметр — значення» | `rows: [[ім'я, значення]]` |
| `spinner` | Індикатор завантаження | — |
| `key` | Клавіша, призначена дії | `bind: 'kUSE'` або `text: 'R'` |
| `text` | Рядок локалізації гри | `id: 'st_ui_trade'`, `fallback` |
| `itemTooltip` | Картка предмета | об'єкт предмета |
| `itemGrid` | [Сітка предметів](wiki:kit-grid) | — |

## Список {#list}

Компонент `list` призначений для довгих списків: у документ додаються лише видимі рядки. Висоту списку визначає батьківський елемент.

| Властивість | Опис |
|---|---|
| `items` | Масив, сигнал або колекція |
| `render(item, row)` | Функція побудови рядка |
| `key`, `rowHeight` | Ключ елемента та висота рядка |
| `value`, `onSelect` | Ключ вибраного рядка та обробник вибору |
| `onActivate`, `onContext` | Обробники подвійного клацання (або `Enter`) і контекстного меню |
| `sort`, `filter`, `empty`, `zebra` | Сортування, відбір, текст порожнього списку, чергування тла |

## Меню, діалоги та сповіщення {#overlays}

| Виклик | Результат |
|---|---|
| `kit.toast(text)` | Показує сповіщення. Приймає також об'єкт `{ title, text, kind, timeout }` |
| `kit.confirm(text, opts)` | Запитує підтвердження, повертає `Promise<boolean>` |
| `kit.prompt(text, opts)` | Запитує рядок, повертає `Promise<string \| null>` |
| `kit.amount({ max, value })` | Запитує кількість предметів, повертає `Promise<number \| null>` |
| `kit.modal({ title, body, buttons })` | Відкриває діалог із довільним вмістом |
| `kit.contextMenu({ items, x, y })` | Відкриває меню, повертає ідентифікатор вибраного пункту |
| `kit.contextMenu.bind(root, selector, fn)` | Пов'язує меню з правою кнопкою миші, клавішею меню та кнопкою X геймпада |
| `kit.tooltip.attach(root, selector, fn)` | Додає підказку з довільним вмістом |

Просту текстову підказку задає атрибут `data-tip` будь-якого елемента.

## Заміна компонентів {#override}

Функція `kit.override(ім'я, fn(props, base))` замінює компонент у всіх вікнах, функція `kit.extend(ім'я, fn(el, props))` доповнює створений елемент. Застосування цих функцій в аддоні описано в розділі [«Розширення сторінок»](wiki:extend#module).
