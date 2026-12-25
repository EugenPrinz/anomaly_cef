---
title: Компоненты
description: Справочник компонентов UI-кита webui - окна, вкладки, кнопки, поля ввода, списки, меню, диалоги, уведомления.
lead: Компонент — это функция `ui.<имя>(props)`, которая возвращает элемент страницы. Вместо значения свойства можно передать сигнал: при его изменении компонент обновляется автоматически.
---

@fig kit-components.webp "Витрина UI-кита с текстурами игры. Просмотр в браузере с тестовыми данными"

## Пример

```js
import kit, { ui, h, signal, toast } from '/kit/js/kit.js';

const volume = signal(0.7);
const mode = signal('quiet');

document.body.append(ui.panel({
	title: 'Рация',
	body: h('div', { class: 'kit-col' },
		ui.field({ label: 'Громкость', control: ui.slider({ min: 0, max: 1, step: 0.05, value: volume }) }),
		ui.field({ label: 'Режим', control: ui.select({
			options: [{ value: 'quiet', label: 'Тихий' }, { value: 'loud', label: 'Громкий' }],
			value: mode,
		}) }),
		ui.button({ label: 'Проверить связь', variant: 'primary', onClick: () => toast('Связь установлена') })),
}));
```

## Окна и контейнеры {#containers}

| Компонент | Описание | Основные свойства |
|---|---|---|
| `window` | Окно с заголовком. Клавиша `Esc` закрывает последнее открытое окно | `title`, `sub`, `icon`, `tools`, `body`, `footer`, `closable`, `onClose`, `width`, `height`, `x`, `y`, `center`, `draggable`, `animate` |
| `panel`, `card` | Контейнер с заголовком | `title`, `body` |
| `tabs` | Вкладки. Содержимое создаётся при первом открытии | `items: [{ id, label, icon, badge, content }]`, `value`, `onChange` |

Если `onClose` возвращает `false`, окно остаётся открытым.

## Элементы управления {#controls}

| Компонент | Описание | Основные свойства |
|---|---|---|
| `button` | Кнопка. Варианты: `primary`, `ghost`, `danger` | `label`, `icon`, `variant`, `size`, `hotkey`, `tip`, `disabled`, `active`, `onClick` |
| `closeButton` | Кнопка закрытия | `onClick` |
| `input`, `textarea` | Текстовые поля. Сигнал в `value` обновляется при вводе | `value`, `placeholder`, `type`, `prefix`, `suffix`, `onInput`, `onChange`, `onEnter` |
| `select` | Выбор из списка | `options: [{ value, label, disabled }]`, `value`, `onChange` |
| `checkbox`, `toggle` | Флажок и переключатель | `label`, `checked`, `onChange`, `disabled` |
| `slider` | Ползунок | `min`, `max`, `step`, `value`, `format`, `onInput`, `onChange` |
| `field` | Подпись и пояснение к элементу управления | `label`, `aside`, `control`, `hint` |

## Отображение данных {#display}

| Компонент | Описание | Основные свойства |
|---|---|---|
| `progress` | Индикатор выполнения или запаса | `value`, `max`, `label`, `showValue`, `variant`, `segments`, `auto` |
| `badge` | Метка | `text`, `variant` |
| `kv` | Список «параметр — значение» | `rows: [[имя, значение]]` |
| `spinner` | Индикатор загрузки | — |
| `key` | Клавиша, назначенная действию | `bind: 'kUSE'` или `text: 'R'` |
| `text` | Строка локализации игры | `id: 'st_ui_trade'`, `fallback` |
| `itemTooltip` | Карточка предмета | объект предмета |
| `itemGrid` | [Сетка предметов](wiki:kit-grid) | — |

## Список {#list}

Компонент `list` предназначен для длинных списков: в документ добавляются только видимые строки. Высоту списка определяет родительский элемент.

| Свойство | Описание |
|---|---|
| `items` | Массив, сигнал или коллекция |
| `render(item, row)` | Функция построения строки |
| `key`, `rowHeight` | Ключ элемента и высота строки |
| `value`, `onSelect` | Ключ выбранной строки и обработчик выбора |
| `onActivate`, `onContext` | Обработчики двойного щелчка (или `Enter`) и контекстного меню |
| `sort`, `filter`, `empty`, `zebra` | Сортировка, отбор, текст пустого списка, чередование фона |

## Меню, диалоги и уведомления {#overlays}

| Вызов | Результат |
|---|---|
| `kit.toast(text)` | Показывает уведомление. Принимает также объект `{ title, text, kind, timeout }` |
| `kit.confirm(text, opts)` | Запрашивает подтверждение, возвращает `Promise<boolean>` |
| `kit.prompt(text, opts)` | Запрашивает строку, возвращает `Promise<string \| null>` |
| `kit.amount({ max, value })` | Запрашивает количество предметов, возвращает `Promise<number \| null>` |
| `kit.modal({ title, body, buttons })` | Открывает диалог с произвольным содержимым |
| `kit.contextMenu({ items, x, y })` | Открывает меню, возвращает идентификатор выбранного пункта |
| `kit.contextMenu.bind(root, selector, fn)` | Связывает меню с правой кнопкой мыши, клавишей меню и кнопкой X геймпада |
| `kit.tooltip.attach(root, selector, fn)` | Добавляет подсказку с произвольным содержимым |

Простая текстовая подсказка задаётся атрибутом `data-tip` любого элемента.

## Замена компонентов {#override}

Функция `kit.override(имя, fn(props, base))` заменяет компонент во всех окнах, функция `kit.extend(имя, fn(el, props))` дополняет созданный элемент. Применение этих функций в аддоне описано в разделе [«Расширение страниц»](wiki:extend#module).
