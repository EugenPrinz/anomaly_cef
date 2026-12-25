# webui kit — набор для игровых окон на HTML

Кит — то, из чего строится каждое web-окно игры: дизайн-система в стиле Anomaly (тёмная, янтарные акценты), компоненты,
маленькое реактивное состояние, фокус для клавиатуры и геймпада, данные игры из Lua и страничная часть API аддонов.
Обычные ES-модули и CSS: без сборки, без npm, работает офлайн, грузится из `gamedata\webui\kit\` как `https://webui.local/kit/...`.

Витрина всех компонентов — `kit/showcase.html` (в игре — **Scroll Lock** с модом `mods/webui_demo`, см. ниже; в браузере — тоже, с данными-заглушками).

## Состав

```
kit/
  kit.css                 одна ссылка на весь CSS (tokens + base + components + grid)
  css/tokens.css          ВСЕ цвета, размеры, шрифты, анимации — переменные --kit-*
  css/base.css            основа страницы (прозрачный фон, фокус-рамка, скроллбары, утилиты .kit-row/.kit-col/...)
  css/components.css      окна, вкладки, кнопки, поля, список, оверлеи, тосты
  css/grid.css            сетка предметов
  css/skin.css            родной вид: компоненты в текстурах игры (только когда движок их отдаёт)
  themes/pda.css          зелёный экран КПК        themes/contrast.css  крупно и контрастно
  themes/compact.css      мельче и плотнее, без анимаций (сочетается с любой цветовой темой)
  js/kit.js               точка входа: import kit from '/kit/js/kit.js'
  js/state.js             signal / effect / computed / batch / store / collection
  js/dom.js               h() — построение элементов, fmt, placeAt/placeBy
  js/bridge.js            сообщения с Lua (window.webui), запрос-ответ, подписки, mock
  js/game.js              данные игры: game.actor(), game.inventory(id), game.act(), game.item(), game.t(), game.key()
  js/focus.js             клавиатура и геймпад (пространственная навигация)
  js/layers.js            стек слоёв (меню, диалоги): Esc, клик мимо, ловушка фокуса
  js/registry.js          реестр компонентов: define / override / extend / ui.<имя>
  js/addons.js            темы, слоты виджетов, хуки, загрузчик аддонов
  js/textures.js          текстуры игры: регионы атласов, склейка рамок, переменные скина (kit.tex)
  js/icons3d.js           прозрачные окна под 3D-модели предметов (конвенция 'cells' / 'no3d' / 'i3d')
  js/scroll.js            прокрутка: список, который крутят, становится отдельным слоем (плавно рядом с игрой); колесо после упора в край
  js/tutorial.js          обучение: уроки со спотлайтом по данным (JSON), F1 — уроки окна; css/tutorial.css
  js/mock.js              «игра понарошку» для браузера (актор, рюкзак, тайник, торговец, склад на 3000, API игры)
  js/api_catalog.js       белый список API игры как данные (генерируется tools/gen_api.lua)
  game.d.ts               типы JS SDK для VS Code (генерируется)
  tools/gen_api.lua       генератор api_catalog.js и game.d.ts из scripts/webui_kit_api.script
  tools/preview_server.py предпросмотр в браузере с настоящими текстурами игры (эмулирует URL движка)
  examples/addon/         пример модуля аддона (виджет, хук, extend)
  examples/lockpick/      пример аддона на JS SDK без Lua: мини-игра «Взлом замка»
  js/ui/controls.js       button, closeButton, input, textarea, select, checkbox, toggle, slider, progress, field,
                          badge, kv, key, text, spinner
  js/ui/window.js         window, panel, card, tabs
  js/ui/list.js           list — виртуальный список
  js/ui/overlays.js       tooltip, itemTooltip, contextMenu, modal/confirm/prompt/amount, toast
  js/ui/grid.js           itemGrid — сетка предметов (DnD между сетками, поворот, слоты, клавиатура/геймпад, 3D)
  showcase.html/.js       витрина
scripts/webui_kit.script  Lua: сериализаторы, протокол kit.*, действия, права, витрина
scripts/webui_kit_api.script  Lua: белый список API игры для JS (права, схемы, лимиты), диспетчер, события, хранилище
```

## Окно из кита за минуту

Страница `gamedata\webui\mymod\shop.html`. Движок отдаёт страницы с CSP `script-src 'self' 'wasm-unsafe-eval'`:
встроенный `<script>…</script>`, `eval` и `new Function` не работают, код — только файлами (inline-стили можно).

```html
<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<link rel="stylesheet" href="/kit/kit.css">
<script type="module" src="shop.js"></script>
</head><body></body></html>
```

`gamedata\webui\mymod\shop.js`:

```js
import kit, { ui, h, game, computed, toast, confirm } from '/kit/js/kit.js';

await kit.boot({ page: 'mymod.shop' });          // фокус, подсказки, тема (?theme=pda), аддоны страницы; в браузере — mock

const me = game.inventory('actor');               // collection предметов + info (money, weight, ...)
const npc = game.inventory('trader');             // имя 'trader' Lua связал с id торговца (webui_kit.allow)

const grid = (inv, id, to) => ui.itemGrid({
  id, cols: 10, rows: 8, items: inv.items,
  onMove: async ({ item, from, to: target }) => from === target || (await game.act('move', item.id, { to })).ok,
  onContext: (item, x, y) => kit.contextMenu({ title: item.name, x, y, items: [
    { id: 'use', label: 'Использовать', disabled: item.cat !== 'consumable', onSelect: () => game.act('use', item.id) },
  ] }),
});

document.body.append(ui.window({
  title: 'Торговец', center: true, width: 1400, height: 820,
  body: h('div', { class: 'kit-row', style: 'align-items:flex-start' },
    grid(me, 'actor', 'actor'), grid(npc, 'trader', 'trader'),
    ui.panel({ title: 'Деньги', body: h('b', { class: 'kit-accent', text: computed(() => kit.fmt.money(me.info.money.value)) }) })),
  onClose: () => { kit.bridge.send('close'); return false; },   // Lua закроет вид
}));
```

Lua:

```lua
webui_kit.allow("shop", trader:id(), "trader")      -- странице можно читать и менять инвентарь торговца
webui.open("shop", "mymod/shop.html"); webui.hud("shop", true); webui.focus("shop", true)
webui_bridge.on("shop", function(m) if m.type == "close" then webui.close("shop") end end)
```

Больше ничего не нужно: подписки, дельты, перерисовка только изменившихся предметов, 3D-окна, тултипы, меню,
перетаскивание между сетками, клавиатура и геймпад — внутри кита.

## Предпросмотр в браузере

Модули ES не грузятся с `file://`: нужен любой локальный сервер с корнем в `gamedata\webui\` (тот же корень, что
`https://webui.local/` в игре, поэтому пути `/kit/...` одинаковы):

```
python -m http.server 8080 -d mods\webui\gamedata\webui
```

и `http://localhost:8080/kit/showcase.html`. Без `window.webui` кит включает `html.kit-preview` (фон за прозрачными
частями) и `js/mock.js` — «игру понарошку», отвечающую на тот же протокол. Параметры адреса: `?theme=pda`,
`?tab=grid` (витрина), `?debug=1` (лог сообщений в консоль), `?addons=addons/x/main.js,...` (аддоны без Lua).
Страница может дать свой mock: `kit.boot({ mock: (msg, emit) => ... })` или отключить его: `mock: false`.

## Язык страницы (`js/lang.js`)

Движок отдаёт страницам язык игры как `navigator.language`, поэтому он известен сразу, до первого сообщения из Lua:

```js
import kit from '/kit/js/kit.js';
kit.tx('Закрыть', 'Close');     // русский текст - в русской и украинской игре, английский - в любой другой
kit.lang;                       // 'ru' | 'en'
```

В обычном браузере язык задаёт адрес: `?lang=en`, `?lang=ru`. Названия предметов, уровней и группировок так не
переводят: они приходят из таблицы строк игры уже на нужном языке. Сайты (`sites`) получают язык Windows.
Имя и описание аддона на двух языках - ключи `name_rus`, `description_rus` в `addon.ltx`.

## Дизайн-система

- **Всё — переменные** `--kit-*` в `css/tokens.css`: поверхности (`--kit-bg`, `--kit-bg-2`, `--kit-bg-overlay`),
  линии, текст, акцент и состояния (`--kit-accent`, `--kit-good/warn/bad/info`), цвета категорий предметов
  (`--kit-cat-weapon`…), шрифты (`--kit-font`, `--kit-fs*`), размеры (`--kit-control-h`, `--kit-row-h`,
  `--kit-cell`, отступы, радиусы), тени, длительности анимаций, z-слои. Тема — файл, который переопределяет только
  переменные. Переменные каскадируются: `style="--kit-cell: 56px"` на контейнере меняет размер клеток только в нём.
- **Страница прозрачна.** Где ничего не нарисовано, видна игра. Оверлеи (подсказка, меню, диалог) непрозрачны.
- **Масштаб.** Вид во весь экран всегда 1080 CSS px в высоту: размеры в px соответствуют 1080p.
- **Правило перерисовки (важно для нашего рендера).** CEF шлёт движку грязные прямоугольники; большая перерисовка =
  копия большого куска кадра = рывок. Поэтому: анимируются только маленькие элементы (opacity/transform, коротко);
  окна появляются без анимации всей площади (`animate: true` — по желанию); полосы прогресса меняют `transform`, а не
  ширину; список и сетка трогают только изменившиеся строки/предметы; скрытые вкладки `hidden` (не рисуются);
  `contain: layout paint` на окнах, предметах, строках. `--kit-anim: 0s` (тема `compact`) выключает анимации совсем.
  Не используйте `backdrop-filter`, большие `box-shadow` на анимируемых элементах и бесконечные анимации на больших площадях.
- **Фокус-рамка** видна только при работе с клавиатуры/геймпада (`body.kit-kbd`), мышь её не показывает.

## Компоненты (`ui.<имя>(props)` → элемент)

Любой prop, который может меняться, можно передать **сигналом** — компонент будет следовать за ним сам.
Методы компонента висят на элементе как `el.kit*`.

| Компонент | Главное |
|---|---|
| `window` | `{ title, sub, icon, tools, body, footer, flush, closable, onClose(reason) → false оставляет, esc, width, height, x, y, center, draggable, animate, static }`; `el.kitBody`, `el.kitClose()`, `el.kitTitle` (сигнал). Esc закрывает последнее открытое окно, если нет слоёв. |
| `panel`, `card` | `{ title, body }` — коробки без управления |
| `tabs` | `{ items: [{ id, label, icon, badge, content: el \| () => el }], value, onChange, fill, pad, hint }` — страницы создаются при первом показе; LB/RB геймпада переключают первые вкладки в области фокуса |
| `button` | `{ label, icon, variant: primary\|ghost\|danger, size: 'sm', hotkey, tip, disabled, active, onClick }` |
| `closeButton` | ✕ |
| `input`, `textarea` | `{ value (сигнал — двусторонне), placeholder, type, prefix, suffix, onInput, onChange, onEnter }` — печатные клавиши не доходят до горячих клавиш страницы |
| `select` | `{ options: [{ value, label, disabled }], value, onChange }` — свой список в слое (не нативный popup): тот же вид, геймпад |
| `checkbox`, `toggle` | `{ label, checked, onChange, disabled }` |
| `slider` | `{ min, max, step, value, format, onInput, onChange }` — нативный range, оформленный; геймпад ←/→ меняет значение |
| `progress` | `{ value, max, label, showValue, format, variant, thick, segments, auto (цвет по значению), over (красный сверх max) }` |
| `field` | `{ label, aside, control, hint }` |
| `badge`, `kv`, `spinner` | метка; строки «ключ — значение» (`rows`, можно сигналом); крутилка |
| `key` | `{ bind: 'kUSE' }` — клавиша действия, как её назначил игрок (Lua `dik_to_keyname`); `{ text: 'R' }` |
| `text` | `{ id: 'st_ui_trade', fallback }` — строка игры (переводит Lua, запросы пачками) |
| `list` | виртуальный список: `{ items: массив \| сигнал \| collection, render(item, row), key, rowHeight, value (выбранный ключ), onSelect, onActivate, onContext, empty, zebra, sort, filter }`. В DOM только видимые строки (на 3000 строк — около 35 элементов). Высоту даёт родитель. Клавиши: ↑↓, PgUp/PgDn, Home/End, Enter; у края стрелка уводит фокус дальше |
| `itemGrid` | см. «Сетка предметов» |
| `itemTooltip` | карточка предмета (тултип сетки и списков); удобная точка для аддонов |
| `toastItem` | вид одного уведомления |

Функции: `kit.tooltip.show(content, x, y | anchor)`, `.hide()`, `.attach(root, selector, fn)`; любой элемент с
`data-tip="..."` получает простую подсказку. `kit.contextMenu({ items, x, y | anchor, title }) → Promise<id>`
(`items`: `{ id, label, icon, hotkey, disabled, danger, checked, onSelect }` или `'-'`); `kit.contextMenu.bind(root,
selector, fn)` — ПКМ, клавиша меню, Shift+F10, X геймпада. `kit.modal({ title, body, buttons, danger }) → Promise`,
`kit.confirm(text, opts) → Promise<bool>`, `kit.prompt(text, opts) → Promise<string|null>`,
`kit.amount({ max, value }) → Promise<number|null>` (сколько из стопки), `kit.toast(text | { title, text, kind, timeout })`.

## Состояние (`js/state.js`)

```js
const hp = signal(0.8);                  // hp.value читать/писать; hp.peek() — без подписки
effect(() => bar.kitSet(hp.value));      // перезапускается, когда меняется прочитанный сигнал
const pct = computed(() => Math.round(hp.value * 100));
batch(() => { a.value = 1; b.value = 2; });   // одно обновление
const s = store({ money: 0 }); s.set({ money: 500 }); s.money.value   // сигнал на ключ; ключи создаются при чтении
const c = collection(it => it.id); c.reset(items); c.patch(set, del)  // предметы по id: неизменившиеся объекты
                                                                       // остаются теми же → список/сетка их не трогают
```

Эффекты одного тика собираются в микрозадачу: десять изменений — одно обновление DOM. `h()` и компоненты принимают
сигналы в props и в детях (`h('b', { text: sig })`, `h('div', null, sig)`). Привязывайте **маленькие** вещи (текст,
атрибут, строку), а не «перерисовать окно». Не создавайте элементы внутри `effect` — для коллекций есть `list` и `itemGrid`.

## Фокус: клавиатура и геймпад (`js/focus.js`)

- Стрелки — к ближайшему элементу в этом направлении (пространственная навигация) внутри области фокуса (верхний
  модальный слой или страница). Tab/Shift+Tab в модальном слое не выходят из него.
- Enter/Space — нажать; Esc — закрыть верхний слой, иначе событие `kit:escape` (его ловит последнее окно).
- Компоненты со своими стрелками помечены `data-kit-arrows` (список, сетка) и сами уводят фокус у края.
- Геймпад: D-pad/левый стик — стрелки (с автоповтором), A — Enter, B — Esc, X — контекстное меню элемента в фокусе,
  Y — `kit:pad-y` (в сетке — «использовать»), LB/RB — `kit:tab` (вкладки), LT/RT — `kit:page` (листать список),
  Start/Back — `kit:start`/`kit:back`.
  Источники: Gamepad API браузера (опрашивается, пока подключён) **и** сообщение из Lua
  `{ type = "kit.pad", button = "a" }` — в движке XInput сейчас выключен (каталог, §4.2), поэтому чтение кнопок
  движком/Lua и пересылка странице — запасной путь; кит одинаково работает с обоими.

## Сетка предметов (`ui.itemGrid`) и 3D-окна

```js
ui.itemGrid({
  id: 'actor', cols: 10, rows: 8, autoRows: true,     // растёт под предметы (+2 пустых ряда); false — фиксированная
  items,                                              // массив | сигнал | collection: { id, w, h, sec, name, cat, count, cond, mag, ... }
  slot: { label: 'Оружие' },                          // слот экипировки: один предмет на весь прямоугольник cols×rows
  accepts: (item, fromGrid) => true,
  onMove: ({ item, from, to, x, y, rot, swap }) => …, // слышит ЦЕЛЕВАЯ сетка; false / Promise<false> — откат
  onDropOutside: (item) => …,                         // ИСТОЧНИК: бросили мимо всех сеток («на землю»)
  onUse, onContext(item, x, y), onHover, onSelect, render(item, el), tooltip: true, icons3d: true,
  layoutKey: 'mymod.stash',                           // помнить раскладку (localStorage)
})
```

- Мышь: тащить (порог 4 px), **R** — повернуть (при перетаскивании или под курсором), ПКМ — меню, двойной клик — `onUse`.
- Клавиатура/геймпад: стрелки — курсор по клеткам/предметам; Enter/A — взять, стрелки — нести (за край — в соседнюю
  сетку в этом направлении), Enter/A — положить, Esc/B — отмена, R — повернуть, E/Y — использовать, меню/X — меню.
- Между сетками предмет сразу прячется в источнике и ждёт на новом месте в цели, пока данные (Lua) не подтвердят
  перенос (или 3 с) — без мигания. Положения предметов — забота страницы (в Anomaly у предметов нет координат в рюкзаке).
- **3D.** Предмет с `sec` — прозрачное окно; кит, когда что-то сдвинулось (скролл, перетаскивание, новая раскладка),
  шлёт через `webui.sendFrame` (метка кадра страницы) `{ type: 'cells', cells: [{ k: 'i<id>', sec, rot, x, y, w, h }], hover }`
  (доли экрана) — конвенция `webui_icons3d.script`: Lua страницы делает `icons = webui_icons3d.new(view, { on_missing })`
  и в обработчике сообщений `icons:layout(seq, m.cells, m.hover)`, каждый кадр `icons:update()` (пример — витрина в
  `webui_kit.script`); модели сдвигаются в том же игровом кадре, что и страница. Ответ `{ type: 'no3d', secs }`
  — у этих секций модели нет, кит рисует глиф/иконку. **Подтверждение:** Lua шлёт `{ type: 'i3d', keys: [...] }` — весь
  набор ключей, чья модель реально на экране, когда он меняется (`webui_kit.send_drawn(view, icons, last)` делает это по
  объекту `webui_icons3d`). Пока ключа там нет, ячейка показывает родную иконку — модель, которая так и не появилась,
  оставляет иконку, а не пустую клетку; с ключом ячейка получает `kit-item--3d-on` и становится прозрачной.
  **Прозрачность под моделями:** пока 3D возможны, у сетки класс `kit-grid-wrap--3d`, и всё, что под ней, не рисует фон —
  рамка сетки, панель, окно (через `:has()`, скрытая вкладка не в счёт); шапка окна и полоса вкладок свой фон сохраняют.
  Свой элемент страницы с фоном под 3D-сеткой должен делать так же. Окна вне видимой области прокрутки не отправляются. В браузере
  моделей нет — показываются иконки или глифы (`kit.icons3d.configure({ preview: true })` — прозрачные окна и там).
  Слои кита (тултип, меню, диалог) непрозрачны и закрывают модели — их движок рисует ПОД страницей.
  Ячейка, которую обрезает её область прокрутки, уходит с `clip: { x, y, w, h }` (видимая часть, доли экрана) — только
  когда движок сказал, что режет модели по ней (`i3d { clip: true }`); до того такая ячейка показывает плоскую иконку.
  На DX8–DX10 моделей нет: `webui_icons3d` сам говорит об этом странице, и кит показывает иконки игры.
- **Тексты игры.** Строки игры несут разметку CUIStatic: `%c[ui_gray_1]` (цвет по имени из `color_defs.xml`),
  `%c[a,r,g,b]`, `%c[default]`, `\n` (два символа) — перенос. `kit.gameText(s)` → фрагмент с цветными `<span>` и `<br>`
  (пустые строки по краям убраны, слишком тёмные цвета игры чуть осветлены для тёмных окон), `kit.gameTextPlain(s)` —
  текст без разметки. Описание в `itemTooltip` идёт через `gameText`.
- **Иконки.** Без 3D — родная иконка `/icon/<section>.png` от движка (раздел «Родные текстуры игры»), пока её нет —
  глиф из двух букв в цвете категории; `game.icon.resolver = (item) => url` — своя логика.

## Данные игры (`js/game.js` ↔ `scripts/webui_kit.script`)

```js
const actor = game.actor();            // store: actor.hp.value, .stamina, .radiation, .bleeding, .psy, .satiety, .thirst,
                                       // .sleep, .money, .weight, .max_weight, .overweight, .name, .community,
                                       // .community_name, .rank, .reputation, .level, .level_id, .time, .alive
const inv = game.inventory('actor');   // { items: collection, info: store({ money, weight, max_weight, owner, loaded, error }) }
await game.act('move', id, { to: 'box' })   // → { ok, error }; действия: use, drop, move, equip (slot), unequip, unload
const full = await game.item(id)       // + desc, upgrades: [{ sec, name }]
game.t('st_ui_trade') / game.key('kUSE')    // сигналы строки и названия клавиши (запросы пачками)
```

Предмет: `{ id, sec, name, short, cat (weapon|ammo|outfit|artefact|device|consumable|quest|misc), w, h, ico: {x,y}
(клетки inv_grid_x/y), weight, cost, cond (0..1), count (патроны в пачке), uses, max_uses, mag: {n, max}, upg (число
улучшений), slot (в каком слоте актора), belt, quest, desc / upgrades (в полном) }`.

### Протокол (один для всех страниц)

| Направление | Сообщение |
|---|---|
| стр → Lua | `{ type: 'kit.req', rid, op, args }`; ops: `actor`, `inv {id}`, `item {id}`, `act {act, id, to, slot}`, `addons {page}`, `strings {ids}`, `keys {binds}` |
| Lua → стр | `{ type: 'kit.res', rid, ok, data \| error }` |
| стр → Lua | `{ type: 'kit.sub', topic: 'actor' \| 'inv', id, every }`, `{ type: 'kit.unsub', topic, id }` |
| Lua → стр | `{ type: 'kit.actor', data }` — только изменившиеся ключи, не чаще `every` (500 мс) |
| Lua → стр | `{ type: 'kit.inv', id, full: true, items, owner, money, weight, max_weight }`, затем дельты `{ type: 'kit.inv', id, set: [...], del: [ids], money, weight, max_weight }` — по колбэкам инвентаря сразу, иначе проверка раз в `every` (1000 мс) |
| стр → Lua | `{ type: 'kit.ready', page, addons }` после `kit.boot` |
| Lua → стр | `{ type: 'kit.theme', name, vars }`, `{ type: 'kit.pad', button }`, `{ type: 'no3d', secs }`, `{ type: 'i3d', keys }` |
| стр → Lua | `{ type: 'cells', cells, hover }` (3D-окна, через `webui.sendFrame`) |

Пустая таблица Lua приходит как `{}` (Lua не отличает пустой массив) — `game.js` это учитывает.

### Lua (`webui_kit.script`)

```lua
webui_kit.actor()                         -- таблица актора (то же, что получают страницы)
webui_kit.item(obj, { upgrades = true, desc = true })
webui_kit.inventory(owner_or_id, opts)    -- актор, NPC, торговец, ящик
webui_kit.act(view, { act = "move", id = 123, to = "box" })     -- → ok, err
webui_kit.allow(view, id, "box")          -- права страницы на чужой инвентарь (+ имя, которым страница его зовёт)
webui_kit.forbid(view[, id])
webui_kit.set_theme("pda", { ["--kit-accent"] = "#6edc82" }[, view])
webui_kit.addons_provider = function(page) return { { id = "x", module = "addons/x/main.js" } } end
webui_kit.open_showcase()                 -- Scroll Lock с модом mods/webui_demo
```

Права: страница всегда может актора и только те чужие инвентари, что Lua разрешил её виду (`allow`). Действия идут
теми же вызовами движка, что и у `ui_inventory` (`eat`, `drop_item`, `transfer_item`, `move_to_slot/ruck/belt`,
`force_unload_magazine`), поэтому `actor_on_item_*` и прочие колбэки других модов срабатывают как обычно.
Подписки живут, пока вид открыт; при `loaded`/`closed` вида они сбрасываются (страница подписывается заново).

## API аддонов — страничная часть

> Регистрация аддонов (папка `gamedata\webui\addons\<папка>\addon.ltx`: страницы окон, HUD-виджеты, расширения
> страниц — `module`, `pages`, `css`, темы), приоритеты, конфликты и режимы native/web — движок, этап 1a
> (`docs\webui\addon_api.md`, `webui_bridge.addons()/route()/open_window()`). Ниже — как аддон живёт **внутри страницы**.

**Модуль аддона** — `gamedata\webui\addons\<аддон>\main.js` (путь любой, под `gamedata\webui\`):

```js
export default {
  id: 'my_addon',
  pages: ['inventory', 'trade'],          // id страниц ('*' — все)
  css: ['style.css'],                     // относительно модуля
  async setup(kit, page) {                // page: { id, params, url, inGame }
    // 1. правка компонента для всех окон, которые его используют
    kit.override('itemTooltip', (item, base) => {
      const el = base(item);
      el.append(kit.h('div', { class: 'kit-accent', text: `★ ${Math.round(item.cost / item.weight)} RU/кг` }));
      return el;
    });
    kit.extend('window', (el, props) => { /* после создания: добавить кнопку в шапку и т. п. */ });
    // 2. виджет в слот страницы (порядок — order; слот может появиться позже — виджет встанет сам)
    kit.widget({ id: 'my_addon.rad', slot: 'hud.right', order: 10, create: () => kit.ui.panel({ title: 'Радиация', body: '…' }) });
    // 3. точки расширения страницы (хуки): пункт в меню предмета
    kit.hooks.add('inventory.itemMenu', (items, ctx) => { items.push({ id: 'x', label: 'Моё', onSelect() {} }); });
    // 4. тема
    kit.theme.set({ '--kit-accent': '#4fb3b0' });        // или kit.theme.use('/addons/my_addon/theme.css')
    // 5. свои сообщения с Lua — тип с префиксом id аддона
    kit.bridge.on('my_addon.data', (m) => …); kit.bridge.send('my_addon.ask', { … });
  },
};
```

**Как страница грузит аддоны.** `kit.boot({ page: '<id>' })` спрашивает Lua `kit.req op='addons' {page}` и для
каждого элемента `{ id, module, css, theme }` подключает CSS и `import()` модуль, вызывает `setup(kit, page)` до того,
как `boot` вернёт управление (значит, переопределения действуют на всё, что страница строит после `boot`). Порядок —
порядок списка (приоритеты/before/after решает Lua-реестр). Ошибка одного аддона пишется в лог и не ломает страницу.
Без Lua: `?addons=a.js,b.js` в адресе или `kit.boot({ addonList: [...] })`.

Кто отвечает на `addons`: `webui_kit.addons_provider(page)`, если задан, иначе реестр движка —
`webui_addons.page_list(page)`, который ставит `webui_bridge.script` (`webui_bridge.addons_for_page`: аддоны из
`addon.ltx` с `module`, подходящие по `pages`, в порядке загрузки) — массив `{ id, module, css = {...}, pages }`.

**Что страница обязана дать аддонам** (соглашение для всех окон):
- `page` id в `kit.boot` (как у ролей окна в каталоге: `inventory`, `trade`, `loot`, `pda`, `main_menu`, `hud`…);
- **слоты** `kit.slot('<page>.<место>')` в местах, куда разумно добавлять (боковая панель, шапка, низ); для HUD — `hud.left`, `hud.right`, `hud.top`, `hud.bottom`;
- **хуки** перед показом списков, которые моды захотят дополнить: `<page>.itemMenu` (пункты меню предмета, ctx `{ item, grid }`), `<page>.itemStats` (строки статов), `<page>.tabs` (вкладки) — `kit.hooks.run(name, value, ctx)`;
- строить через `ui.*` (а не руками) всё, что аддон может захотеть заменить.

**Темы.** Темы аддонов (`theme` в `addon.ltx`) движок сам подключает в каждую страницу после её стилей
(`https://webui.local/__themes.css`; страница отказывается от них `<meta name="webui-themes" content="off">`).
Тема — CSS-файл, который переопределяет только `--kit-*` (так он переживает обновления кита). На странице:
`kit.theme.use(name)` — `kit/themes/<name>.css`, путь или URL; `kit.theme.set(vars)` — переменные поверх всего;
Lua может сменить тему всем страницам кита: `webui_kit.set_theme(name, vars)`.

## Обучение (`js/tutorial.js`)

Уроки окон — данными, без кода: шаг подсвечивает часть окна (`data-tut="<имя>"` или CSS-селектор), остальное
затемнено (только картинка: ввод получает страница), карточка «Назад / Далее / Пропустить», шаг может ждать действия
(щелчок, клавиша, событие страницы). `kit.boot` подключает уроки сам; F1 — список уроков окна. Формат файла,
триггеры, ожидания и `[tutorial]` в `addon.ltx` — `docs\webui\addon_api.md`, «Обучение». Уроки игры —
встроенный аддон `gamedata\webui\addons\tutorial\` (выключен — уроков игры нет).

```js
// страница: только якоря и события - уроки пишет кто угодно
h('div', { class: 'my-bag', 'data-tut': 'mymod.bag' });
document.dispatchEvent(new CustomEvent('kit:tut', { detail: 'mymod.sorted' }));   // шаг { wait: { event: 'mymod.sorted' } }
kit.tutorial.start('mymod.basics'); kit.tutorial.help(); header.append(kit.tutorial.button());   // «?»
```

Прогресс общий для всех сохранений (`localStorage` + `appdata\webui_tutorial.ltx` через `scripts\webui_tutorial.script`).
`?tutorial=off` — страница без уроков; в браузере `?tutaddons=tutorial,x` (чьи `[tutorial]` читать; по умолчанию `tutorial`), `?tutfiles=addons/x/t.json`, `?lang=en`.

## Родные текстуры игры (вид как у нативных окон)

Кит не рисует своей графики: рамки окон, кнопки, вкладки, поля, флажки, полосы, полосы прокрутки, подсветка ячеек и
иконки предметов берутся из атласов игры, которые отдаёт движок (этап 1a):

| URL | Что |
|---|---|
| `/tex-regions.json` | регионы атласов из `configs\ui\textures_descr\*.xml`: `{ version, regions: { id: { file, x, y, w, h } } }` (плоский `{ id: {...} }` тоже понимается); при повторе id побеждает более поздний по имени файл описаний, id без учёта регистра |
| `/tex/<file>.png` | текстура игры как PNG (`file` — как в descr: `ui/ui_common`) |
| `/tex-region/<id>.png` | один регион, вырезанный |
| `/icon/<section>.png` | иконка предмета в инвентаре |

`js/textures.js` (`kit.tex`) читает регионы при `kit.boot` (ждёт до 0,8 с, чтобы страница не мигнула плоской) и для
каждой части кита ставит переменные `--kit-skin-<часть>[-e|h|t|d]`, `-slice`, `-w` и класс `html.kit-tex-<часть>`;
`css/skin.css` одевает компоненты по ним. Рамки из 9 регионов (`_lt _t _rt _l _back _r _lb _b _rb`) и из 3
(`_b _back _e`) один раз склеиваются на canvas в одну картинку для `border-image`: края тянутся, середина тиражируется,
как у `CUIFrameWindow`. Кнопки — четыре состояния X-Ray: `e` обычная, `h` наведение, `t` нажата/выбрана, `d` выключена.
Если движок текстур не отдаёт (обычный браузер) или региона нет, часть остаётся в плоском виде `tokens.css`.

| Часть кита | Регион(ы) | Откуда в игре |
|---|---|---|
| окно (`window`) | `ui_inGame2_demo_player_info_window` (9) | окна сведений/демо |
| панель, карточка | `ui_icons_PDA_dialog_frame` (9) | рамки диалогов КПК |
| список, многострочное поле, обёртка сетки | `ui_inGame2_listbox` (9) | списки опций/серверов |
| подсказка, меню | `ui_icons_PDA_tooltips` (9, ×0,5) | подсказки КПК |
| модальный диалог | `ui_inGame2_message_box` | `message_box.xml` |
| кнопка | `ui_button_ordinary_{e,h,t,d}` | `message_box.xml` |
| главная кнопка | `ui_inGame2_Mp_bigbuttone_{e,h,t,d}` | кнопки меню |
| вкладка | `ui_button_tablist_{e,h,t,d}` (`t` — выбранная) | вкладки опций |
| поле ввода, select | `ui_inGame2_edit_box_1` (3); кнопка списка `ui_cb_button_{e,h}` | `message_box.xml`, комбобоксы |
| флажок | `ui_checker_{e,h,t,d}` (лампа) | флажки опций |
| полоса прогресса | маска `ui_inGame2_inventory_status_bar` / `_progress_bar`, цвет — вариант | `ui_inventory.xml` |
| прокрутка | `ui_scroll_box_back`, `ui_scroll_back_back` | `scroll_bar.xml` |
| ячейка: наведение / выбор / цель переноса | `ui_button_inv_h` / `ui_button_inv_t` | `ui_grid` (ячейки инвентаря) |
| число в стопке | `ui_item_count_back` | `utils.xml` |
| пустой слот экипировки | `ui_cb_listbox` (9) | список комбобокса |
| иконка предмета | `/icon/<section>.png` | `ui_icon_equipment` (`inv_grid_*`) |

- **Иконки.** В сетке предмет без 3D (модели нет, 3D выключено, браузер) показывает родную иконку `<img>`,
  вписанную в свой прямоугольник (у повёрнутого — повёрнутую); пока она грузится или если её нет — глиф.
  `game.icon.resolver = (item) => url` — своя логика.
- **Перекрасить/заменить.** `kit.boot({ skin: { btn: { image: 'ui_button_main01_{s}', states: 'ehtd', slice: [0, 20, 0, 20] } } })`
  или `kit.tex.skin({...})` до `boot`; `null` у части — плоский вид; `kit.boot({ skin: false })` или `?skin=flat` —
  без текстур вовсе. Любой элемент с `data-tex="<регион>"` получает регион фоном; `kit.tex.css(id)` — то же стилем.
  Темы (`--kit-*`) по-прежнему управляют цветами текста, акцента, плоских частей.
- **Предпросмотр с настоящими текстурами в браузере:** `kit\tools\preview_server.py` эмулирует эти URL по
  установке Anomaly (распаковывает `textures_ui.db0` конвертером установки, нужен Pillow):

  ```
  python mods\webui\gamedata\webui\kit\tools\preview_server.py --game F:\Anomaly-1.5.3-Full.2 --port 8080
  ```

  Обычный `python -m http.server` — плоский вид (заглушка). **Для 1a:** формат ответов этого сервера — тот, который
  кит ждёт от движка.

## JS SDK игры — «lua_help для страниц, с оговорками»

Механики можно писать на JS без своего Lua: страница вызывает функции игры по их Lua-именам, но только из белого
списка (`scripts\webui_kit_api.script`), асинхронно, с проверкой прав и аргументов на стороне игры.

```js
import kit, { game } from '/kit/js/kit.js';
await kit.boot({ page: 'lockpick.main' });

await game.call('actor.money');                  // любая функция каталога по имени
await game.actor.give_money(500);                // то же через пространства имён: actor, level, ini, alife, news, ui,
await game.level.name();                         // item, storage, api; game.translate_string / get_game_time / time
const t = await game.level.get_target_obj();     // объекты приходят хэндлами { $obj, sec, name, kind } ...
if (t) await t.health();                         // ... с методами game_object.*
await game.object(id).section();
const [a, b] = await game.batch([['actor.money'], ['level.name']]);   // одно сообщение: [{ ok, data } | { ok: false, error }]
const off = game.on('money_change', (e) => console.log(e.delta));      // события игры
await game.storage.set('best', { time: 3.4 });   // своё хранилище, лежит в сохранении игры
try { await game.alife.create_in_actor('medkit', 2); }
catch (e) { if (e instanceof kit.GameError) console.log(e.code, e.message); }   // E_PERMISSION, E_ARGS, ...
```

- **Каталог** — `scripts\webui_kit_api.script` (96 функций, 12 событий, 16 прав). Имена — как в `lua_help`:
  `actor.*` (методы `db.actor`), `game_object.*` (первый аргумент — объект), `level.*`, `game.*`, `ini.*`
  (`SYS_GetParam`), `alife.*`, `news.*`, `ui.*`, `item.*`, `storage.*`, `api.*` (`api.list()` — что доступно этой странице).
- **Права.** Каждая функция помечена read/write и правом. Чтение (`game.read`, `actor.read`, `inventory.read`,
  `world.read`) есть у всех; запись — `inventory.write`, `money.write`, `actor.write`, `spawn`, `world.write`,
  `ui.notify`, `ui.window`, `storage` — только выданная. **Кто решает — движок:** каждое сообщение приходит в Lua с
  отправителем (папка аддона для страниц `addons/<папка>/`, `core` для остальных страниц игры), и диспетчер на каждый
  вызов спрашивает `webui_bridge.context(view)`:
  - страница игры (`core`) может всё (доверие как к Lua-скриптам сборки);
  - страница аддона — чтение + то, что объявлено в `[addon] permissions = money.write, ui.notify`. Состояние права —
    `webui.permission_state(аддон, право)`: `on` | `off` | `ask` | `undeclared`. Объявленные опасные (`inventory.write`,
    `money.write`, `actor.write`, `spawn`, `world.write`, `network`) начинают с **`ask`**: первый такой вызов ждёт
    ответа игрока. Диспетчер сначала проверяет аргументы и лимиты (неверный вызов ничего не спрашивает), затем
    `webui_bridge.ask_permission(view, аддон, право, fn)` — вопрос задаёт сама игра (`core/consent.html` в своей вьюхе,
    аддон её не видит и не нажмёт); страница получает `{type:'kit.wait', rid, ms: 65000}` и держит промис дольше;
    «Разрешить всегда» → `on` (сохраняется), «Только сейчас» → этот вызов (и ждавшие с ним), «Запретить», Esc, 60 с →
    `E_PERMISSION` до перезапуска игры. После ответа аргументы проверяются ещё раз (мир мог измениться). Игрок
    переключает права и сам: `webui_permission <аддон> <право> on|off|ask|default`. Необъявленное — отказ без вопроса.
    Страница без отправителя (`""`) — только чтение. Ничего про права внутри страниц аддонов кит не рисует.
  - **Модуль аддона внутри страницы игры** (`module` из `addon.ltx`, `[extend]`) получает свой `kit.game`
    (`game.as('<аддон>')`): его вызовы несут `via: '<аддон>'`, и игра даёт права этого аддона (и спрашивает от его
    имени), хранилище — его. `via` учитывается только в страницах игры и только для аддона, у которого в реестре есть
    модуль или `[extend]`; в странице аддона `via` игнорируется — она всегда действует как свой аддон (иначе аддон A
    читал бы хранилище B). Это защита от ошибок честных аддонов, не от враждебного кода в странице игры.
    `[extend]`-скрипт получает свой `game`, если кладёт в очередь объект: `webuiExtend.push({ addon: 'my_addon', setup(kit, page) {…} })`.
  - модуль грузится только в страницы из своего `pages` манифеста — решается до `import()`; `pages` модуля может
    список только сузить. `?addons=` в адресе работает **только в браузере**: в игре список даёт только реестр (иначе
    страница аддона открыла бы страницу игры со своим модулем).
  - лимиты (120 вызовов/с, батч ≤ 64, лимиты функций) — на аддон (`via` или аддон страницы), а не на вьюху; у страниц
    игры — на вьюху.
  - каждый вызов уходит в `webui_bridge.audit(view, fn, ok, code)` — под `-dbg` он в логе.
  - старые действия кита (`kit.req op='act'`: use/drop/move/equip/unequip/unload) требуют `inventory.write` без
    вопроса (`webui_kit_api.permitted`); аддону — `game.call('actor.transfer', …)` и т. п., там спросят.
  Со старым движком (нет `webui_bridge.context`) — чтение + `webui_kit_api.grant(view, {...}, ns)` из Lua; окно аддона,
  открытое `webui_kit_api.open_window`, получает права из реестра (`granted`).
- **Проверки (в игре, до вызова):** число и типы аргументов, диапазоны (`give_money` −100000..100000), длины и
  форматы строк, существование секции (и что это предмет), объект в сети, предмет у игрока, контейнер открыт этой
  страницей или в 3 м от игрока; лимиты: 120 вызовов/с на вид, батч ≤ 64, для важных записей свой лимит (деньги —
  10 в минуту, спавн — 20, время — 5). Каждая функция под `pcall`: ошибка — ответ `E_FAILED`, не вылет. Строка со
  страницы никогда не исполняется как Lua: имя функции — только ключ таблицы каталога.
- **Ошибки** — `GameError` с `code`: `E_UNKNOWN`, `E_PERMISSION` (и отказ игрока), `E_ARGS`, `E_NOT_FOUND`, `E_RATE`, `E_FAILED`,
  `E_BATCH`, `E_TIMEOUT` (нет ответа за 5 с), `E_OFFLINE` (нет игры и мока). Простые ошибки аргументов страница
  ловит сама до отправки (по `js/api_catalog.js`).
- **События** (`game.on`): `actor_hit`, `actor_death`, `money_change`, `sleep`, `item_use`, `item_take`, `item_drop`,
  `npc_death`, `level_change`, `hour_change` — каждое требует своего права на чтение.
- **Хранилище** (`storage`): ключ `[A-Za-z0-9_.-]{1,64}`, значение — JSON до 16 КБ, на аддон до 256 КБ (ключи + значения)
  и 256 ключей; пространство имён — папка аддона; пишется в сохранение (`save_state`/`load_state`). Значение уходит
  JSON-текстом (`{ $json }`) и хранится им же: `[]`, `null`, точность чисел сохраняются.
- **Хэндлы объектов:** методы `game_object.*` важнее полей — `obj.name()` спрашивает игру, `obj.data.name` — то, что
  пришло с хэндлом; `obj.id`, `obj.sec`, `obj.$obj` — поля. Пустая таблица Lua там, где каталог обещает список
  (`string[]`, `GameObject[]`), на странице — `[]`.
- **Протокол:** `{type:'kit.call', rid, fn, args, via?}` / `{type:'kit.batch', rid, calls:[{fn, args}], via?}` →
  `{type:'kit.res', rid, ok, data | error:{code, message}}`; `{type:'kit.on'|'kit.off', event}` → `{type:'kit.event', event, data}`. Lua → страница `{type:'kit.hello'}`: повтори свои `kit.on` / `kit.sub` (страница загрузилась или скрипты игры начались заново); кит отвечает сам.
- **Типы для VS Code:** `kit/game.d.ts` (сигнатуры, права и ограничения в подсказках). Он и `js/api_catalog.js`
  генерируются из каталога: `lua webui\kit\tools\gen_api.lua` (из `mods\webui\gamedata`) — после правки каталога.
- **В браузере** `mock.js` отвечает на тот же протокол с теми же правами, схемами, лимитами и кодами ошибок; по
  умолчанию выдано всё, `?perms=money.write,storage` — только эти права + чтение (проверить, что манифест полон);
  права модулей аддонов (`via`) — `?addonperms=my_addon:storage+ui.notify;other:spawn` (по умолчанию — только чтение);
  `?ask=money.write,spawn` — эти права в состоянии «спросить»: вместо вопроса игры — диалог-заглушка браузера.
- **Пример** — `kit\examples\lockpick\` («Взлом замка»: `addon.ltx` + `lockpick.html/js/css`, без Lua): платит деньги
  за вскрытый замок (`money.write`), пишет новость в КПК (`ui.notify`), хранит рекорды (`storage`). Установка —
  скопировать папку в `gamedata\webui\addons\lockpick\` и `webui_reload`; открыть — витрина → «Темы и аддоны» →
  «Окна аддонов» или `webui_kit_api.open_window("lockpick.main")`. В браузере: `/kit/examples/lockpick/lockpick.html`.
- **Окно из разговора с NPC — без своего Lua.** В `addon.ltx` аддона:
  ```ini
  [dialog]                    ; ещё: [dialog:<имя>]
  text   = Давай поменяемся?  ; фраза игрока (текст или id строки st_)
  answer = Показывай.         ; ответ NPC (необязательно)
  window = barter.main        ; окно этого аддона
  who    = stalker            ; stalker (любой живой сталкер или торговец) | trader (только торговцы) | any
  reach  = 6                  ; м: дальше — окно закроется само
  ```
  Кит сам делает фразу (DXML, файлы игры не меняются: `scripts\modxml_webui_kit_dialogs.script`,
  `scripts\webui_kit_dialog.script`), условие (аддон включён, окно в режиме web, NPC жив, не враг, не ранен, нужного
  вида) и действие: разговор закрывается, окно открывается «с этим NPC». На странице: `kit.page.params.npc` (id),
  `game.inventory('npc')` и `actor.transfer(item, 'npc')` — инвентарь NPC на время окна; событие `npc_gone`
  (`{ npc, why: far|dead|hostile|gone }`), через 1 с окно закрывается само. Из Lua то же — `webui_kit_api.open_window(id,
  { npc = id, reach = 6, <имя> = значение })` (остальные параметры — в `kit.page.params`); со страницы NPC не передать.
- **Ящик или труп рядом — вживую:** `game.call('container.open', id)` (`inventory.read`, открытый ящик или труп в 3 м,
  не больше 4 сразу) — и `game.inventory(id)` шлёт его изменения, как разрешённый Lua; `container.close(id)` — хватит.
  Отойти дальше 4 м, закрыть/запереть ящик, пропасть трупу — слежение снимается само, событие `container_gone`
  (`{ id, why: far|closed|gone }`). `actor.nearby` отдаёт у существ `alive`, у ящиков `open`, у всех `lootable`.
- **Характеристики как в родной подсказке:** `game.item.stats(id)` → `{ group, slot, rows: [{ key, name, track, value,
  bar | num, text, neg }], ammo, addons }` — те же числа и тексты, что `utils_ui.UIInfoItem` (с улучшениями и
  износом); `game.item.params(id, ['rpm', 'hit_power', …])` — параметры секции с улучшениями (до 24). Право `inventory.read`.
- **Эффекты** (права `screen.fx`, `camera.fx`, `sound.play` — объявить в `[addon] permissions`; игрок
  включает/выключает их в менеджере аддонов, без вопроса):
  - `screen.pp_play(file, cyclic)` — постобработка игры `anims\<file>.ppe`, → id; `screen.pp_factor(id, 0..1)`, `screen.pp_stop(id)`;
  - `screen.fx_set({ duality {h,v} 0..0.2, noise {intensity 0..1, grain 0.1..2, fps}, blur, gray 0..1, color_base/color_gray
    {r,g,b} 0..1, color_add {r,g,b} -1..1 }, slot 0..3, fade_ms)` — постобработка движка (только на уровне; слоты
    складываются), `screen.fx_clear(slot | -1, fade_ms)`;
  - `screen.displace(map_page, strength 0..1)` — искажение экрана: `map_page` — страница аддона из его папки, Lua открывает
    её в маленьком невидимом виде (480×270) и отдаёт движку как карту (R,G — сдвиг, 0.5 — нет; B — размытие; A — маска),
    в искажение самой игры (марево, аномалии; DX11). Одна карта на игру, `strength` 0 — выключить;
  - `camera.play(file, cyclic)` — анимация камеры `anims\<file>.anm` (`camera_effects\…`), → id; `camera.stop(id)`;
    `camera.shake(amplitude 0..1, period_ms, duration_ms)` — тряска движка до ±1.5°, гаснет к концу, одна на страницу,
    0 — стоп; прицел и ввод не трогает;
  - `sound.play(file, volume 0..1, looped)` — 2D-звук игры `sounds\<file>.ogg` (громкость — доля игровой), → id; `sound.stop(id)`.
  Файл — любой файл игры по пути (буквы, цифры, `_`, `\`; должен существовать). На вид не больше 4 постобработок,
  2 анимаций камеры, 8 звуков; всё останавливается само при закрытии страницы, выключении аддона или права.
- **Разговор с NPC** (окно `talk` движка, зеркало родного окна): `game.talk.state(from_n)` — `{ open, npc, mode, trade,
  upgrade, can_break, covered, seq, log: [{ n, who, name, text }], questions: [{ id, text, num, final }] }` (`world.read`,
  любой странице); `game.talk.ask(id)`, `trade()`, `upgrade()`, `close()` — без вопроса, но только окну разговора (вид
  `talk`) и страницам игры, остальным `E_PERMISSION`. Событие `talk` `{ kind: open|update|covered|uncovered|close, seq,
  state }` — в `state` уже изменения с прошлого события этой страницы. `game_object.rank_name / reputation_name` — как
  в окне персонажа (и для игрока). Клавиши — `game.key('kUSE')`, `kQUIT`, `kSPRINT_TOGGLE`.
- **NPC в каталоге** (`world.read`): `game_object.profile_name / character_rank / character_icon / goodwill /
  general_goodwill / relation / community_goodwill / is_trader`; запись — `game_object.change_goodwill(npc, -20..20)`,
  право `relations.write` (опасное: спросит игра), 10 в минуту, только NPC окна или в 6 м.
- **Настройки аддона:** окно `<папка>.settings` своей папки (`[windows] lockpick.settings = settings.html`) — в менеджере
  у аддона кнопка «Настроить»; окно открывается поверх менеджера с фокусом, закрывается само (`close` / Esc), фокус
  возвращается менеджеру.
- **Встроенные аддоны** (`[addon] builtin = 1`, им верит список движка: меню, КПК, обучение): в менеджере со значком
  «встроенный», выключаются (тогда открывается родное окно игры), не удаляются. Только они могут объявить права
  `addons.manage` (менеджер аддонов из своей страницы), `addons.host` (`via` — модули и дополнения других аддонов в своих
  страницах), `ui.windows` (любые окна; включает `ui.window`), `tasks.write`, `map.write`, `map.actions`, `options.write`, `saves.write`,
  `game.control`. Игрока о них не спрашивают; у обычного аддона кит их отклоняет, даже если движок пропустил.
  Пока движок не сообщает `builtin`, встроенными считаются папки из списка кита: `menu`, `pda`, `tutorial`.
  Lua: `webui_kit_api.is_builtin(folder)`, `webui_kit_api.BUILTIN_PERMS`, `webui_kit_api.permitted(view, perm)`.
- **Пустые списки из Lua.** У Lua одна таблица на всё: пустой список приходит как `{}`. `kit.asList(v)` — список из
  того, что пришло (`{}` / null → `[]`, объект с ключами 1..n → значения по порядку); коллекции, результаты каталога
  с типом `...[]`, `talk.state` и событие `talk` уже приведены. В своих сообщениях (свой Lua → своя страница) — оборачивайте
  списки в `kit.asList`.
- **Ответы при загрузке уровня.** Пока Lua ничего не сказал странице, её вызовы не истекают
  по таймауту (до 60 с): страница, загруженная во время загрузки уровня, получит ответы, когда игра снова запустит скрипты.
- **События аддона из Lua:** `webui_kit_api.register_event(name, perm, doc, owner?)` — страницы подписываются
  `game.on(name, fn)` (имя, которого нет в каталоге страницы, тоже уходит в Lua), Lua шлёт
  `webui_kit_api.emit_event(name, data)` (→ был ли слушатель; `has_listeners(name)` — проверить до дорогих данных).
  С `owner` событие получают только страницы этого аддона и страницы игры.
- **Функции аддона для себя:** `webui_kit_api.register{ …, owner = "<папка аддона>" }` — другие аддоны её не видят
  (`E_UNKNOWN`), страницы игры видят.
- **Функции аддона из Lua** (`webui_kit_api.register`) страница зовёт так же: `game.call('barter.npc', …)` — имя, которого нет в `js/api_catalog.js`, уходит в Lua (неизвестное Lua вернёт `E_UNKNOWN`).
- **3D в своей странице кита:** одна строка в Lua — `webui_kit.icons(view)` (сообщения `cells`, обновление каждый кадр, `no3d`, уборка при закрытии вида).
- **Инвентари NPC** несут `slot` (надето, 1..13) и `active` (в руках) — как у игрока; страница может спрятать надетое из торговли.
- **Расширение каталога** аддоном с Lua: `webui_kit_api.register{ name = "myaddon.thing", perm = "...", kind = "read",
  args = {...}, ret = "...", doc = "...", fn = function(ctx, ...) end }` (права — только из списка `PERMISSIONS`).

### Что решено с этапом 1a (спецификация — `docs\webui\addon_api.md`, «JS SDK» и «Безопасность»)

1. **Права из манифеста** читает движок: `webui_bridge.addons()[i]` несёт `permissions` (объявленные), `granted`
   (что есть сейчас, с учётом переключателей игрока) и `hosts`; проверка — `webui.permission(addon, perm)`.
2. **Чья страница.** `window.webui` есть только у кадров `https://webui.local/`, процесс браузера перепроверяет URL
   каждого сообщения; в Lua — `webui_bridge.context(view)` / `source(view)` / `permitted(view, perm)`.
3. **Модули аддонов в чужой странице** — права хозяина и `via` (меньшее), см. выше; настоящая изоляция (свой origin
   на аддон, `postMessage` с хозяином) — в планах 1a.
4. **Диспетчер** — этот (`on_webui_message` в `webui_kit_api`); `webui_bridge.register_api(catalog, call)` только
   хранит каталог для генератора и документации (`webui_bridge.api_catalog()`). Вход генератора —
   `webui_kit_api.catalog_data()`; `tools/gen_api.lua` строит `js/api_catalog.js` и `game.d.ts`.
5. **CSP** на всех ответах: `script-src 'self' 'wasm-unsafe-eval'` — без встроенных `<script>`, `eval`, `new Function`
   (стили inline можно); `connect-src 'self'` (+ хосты аддонов с включённым `network`). Запросы не к `webui.local`,
   `data:`, `blob:` или разрешённому хосту отменяются, переходы тоже. Страницы кита это проходят.
6. Lua шлёт `{type:'webui.vars', vars:{'--health': …}}` — его применяет прослойка движка к `<html>`; кит не отдаёт этот
   тип слушателям `'*'`.
7. Описания (`doc`) в каталоге — UTF-8 (для генератора); на страницы через мост они не уходят.

## Менеджер аддонов (`pages/addons.html`, `scripts/webui_kit_addons.script`)

Страница игры, где игрок включает и выключает аддоны WebUI и меняет их опасные права (спрашивать / разрешено /
запрещено). Открывается кнопкой «Аддоны WebUI» в главном меню (добавлена через колбэк `main_menu_on_init`, само меню
не тронуто: `configs\ui\ui_webui_kit_mm.xml`, строки `ui_st_webui_kit.xml`) и из витрины: «Темы и аддоны» →
«Менеджер аддонов»; из Lua — `webui_kit_addons.open()`.
- Показывает: имя, версию, автора, описание (с разметкой игры), что аддон добавляет (окна, HUD, дополнения окон, модуль
  страниц, тема), конфликты, ошибку манифеста; переключатель; опасные права с тремя состояниями.
- Права меняются сразу (`webui.set_permission`). Включение/выключение копится на странице и уходит одним
  сообщением по «Применить»: игра применяет все переключения в одном кадре одной перезагрузкой реестра и всех открытых
  страниц (эта тоже перезагружается и перечитывает список). Выключенный аддон не грузит ничего, все его права — «off».
- Менять может только страница игры: Lua отвечает только виду `kit-addons` и только отправителю `core`. Сама страница
  не грузит модули аддонов (`boot({ addons: false })`) и темы аддонов (`<meta name="webui-themes" content="off">`).
- Протокол: `addons.list` / `addons.perm {folder, perm, state}` / `addons.apply {enabled: {папка: bool}}` /
  `addons.close` → `kit.res`; Lua → страница `addons.changed` (после событий игры `addons` и `permission`). Без `webui.set_addon_enabled` (старый движок)
  переключатели только показывают состояние.

## Задержки: толчок, оптимистичный UI, первый кадр (docs\webui\sdk_ideas.md §6)

- **Толчок вместо опроса.** Lua шлёт изменения инвентаря и игрока в следующем игровом кадре после колбэка игры
  (взял, выбросил, слот, ящик…) или действия страницы; редкая проверка (2 с) ловит то, у чего колбэка нет (износ,
  патроны). У каждого `kit.inv` / `kit.actor` есть `v` (+1 на сообщение подписки); пропуск — страница сама шлёт
  `kit.sub` и получает полный снимок.
- **Оптимистичный UI.** `game.act('move'|'drop'|'use'|'equip'|'unequip'|'unload', …)` меняет данные страницы сразу
  (предмет уходит, переезжает, надевается), ответ с ошибкой возвращает как было; `{ optimistic: false }` — ждать игру.
  `game.actor.give_money(n)` сразу меняет деньги. Сетка при этом не ждёт: перенос и выбрасывание видны в тот же кадр.
- **Первый кадр из известного.** Скин — из кэша (`localStorage`) в первом кадре; инвентарь игрока и его состояние —
  последние известные данные, живые приходят кадром позже; вкладки строятся заранее, в свободное время; витрина между
  открытиями не выгружается (Lua прячет вид: `{type:'kit.visible', on}`).
- **Замер.** Каждое сообщение страницы несёт `ts` (время отправки, мс эпохи); ответ и толчок, вызванные им, несут его
  обратно. `kit.latency()` — по операциям: отправка → ответ (`p50/p95`) и ответ → первый кадр (`paint50/95`); с `-dbg`
  страница раз в 5 с шлёт отчёт `{type:'kit.lat', ops}`, Lua пишет его в лог строкой `~ webui lat [вид] …`.

## Как будет строиться окно игры из кита (порядок работы)

1. Страница: `kit.boot({ page })`, данные — `game.*` (или свои `kit.req` ops в Lua, если данных нет в ките),
   разметка — `ui.window` + `ui.tabs` + панели; места для аддонов — `kit.slot`, `kit.hooks.run`.
2. Lua: открыть вид (`webui.open/hud/focus`), выдать права (`webui_kit.allow`), закрыть по `close`/`blur`.
   Замена нативного окна, пауза, `Register_UI`, режим native/web — шлюз этапа 1a.
3. Предпросмотр и вёрстка — в браузере с mock; затем в игре. `?debug=1` — лог протокола.

## Ограничения и открытые вопросы

- Шрифтов игры у страниц нет (растровые шрифты `fonts.ltx`); текстуры и иконки — через URL движка (раздел «Родные текстуры»).
- `webui_bridge.on(view, fn)` хранит **одного** обработчика на вид: кит слушает общий колбэк `on_webui_message`,
  поэтому не мешает странице и её Lua-скрипту.
- Геймпад: работает ли Gamepad API в off-screen CEF — не проверено; путь через `kit.pad` из Lua есть в любом случае.
- Анимации окон и затемнение под модальным диалогом перерисовывают большую площадь один раз — допустимо; постоянных
  анимаций на больших площадях в ките нет.
