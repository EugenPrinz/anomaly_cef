[Русский](../../../mods/webui/gamedata/webui/kit/README.md) · **Українська** · [English](../en/kit.md)

*Переклад з російської; у разі розбіжностей правильним є оригінал.*

# webui kit — набір для ігрових вікон на HTML

Кит — це те, з чого будується кожне web-вікно гри: дизайн-система в стилі Anomaly (темна, з бурштиновими акцентами),
компоненти, невеликий реактивний стан, фокус для клавіатури й геймпада, дані гри з Lua та сторінкова частина API аддонів.
Звичайні ES-модулі та CSS: без збирання, без npm, працює офлайн, вантажиться з `gamedata\webui\kit\` як `https://webui.local/kit/...`.

Вітрина всіх компонентів — `kit/showcase.html` (у грі — **Scroll Lock** з модом розробника `mods/webui_demo`; у браузері — теж, з даними-заглушками).

## Склад

```
kit/
  kit.css                 одне посилання на весь CSS (tokens + base + components + grid)
  css/tokens.css          УСІ кольори, розміри, шрифти, анімації — змінні --kit-*
  css/base.css            основа сторінки (прозоре тло, рамка фокуса, смуги прокрутки, утиліти .kit-row/.kit-col/...)
  css/components.css      вікна, вкладки, кнопки, поля, список, оверлеї, тости
  css/grid.css            сітка предметів
  css/skin.css            рідний вигляд: компоненти в текстурах гри (лише коли рушій їх віддає)
  themes/pda.css          зелений екран КПК        themes/contrast.css  велико й контрастно
  themes/compact.css      дрібніше й щільніше, без анімацій (поєднується з будь-якою кольоровою темою)
  js/kit.js               точка входу: import kit from '/kit/js/kit.js'
  js/state.js             signal / effect / computed / batch / store / collection
  js/dom.js               h() — побудова елементів, fmt, placeAt/placeBy
  js/bridge.js            повідомлення з Lua (window.webui), запит-відповідь, підписки, mock
  js/game.js              дані гри: game.actor(), game.inventory(id), game.act(), game.item(), game.t(), game.key()
  js/focus.js             клавіатура й геймпад (просторова навігація)
  js/layers.js            стек шарів (меню, діалоги): Esc, клік повз, пастка фокуса
  js/registry.js          реєстр компонентів: define / override / extend / ui.<имя>
  js/addons.js            теми, слоти віджетів, хуки, завантажувач аддонів
  js/textures.js          текстури гри: регіони атласів, склеювання рамок, змінні скіна (kit.tex)
  js/icons3d.js           прозорі вікна під 3D-моделі предметів (конвенція 'cells' / 'no3d' / 'i3d')
  js/scroll.js            прокручування: список, який крутять, стає окремим шаром (плавно поруч із грою); колесо після краю списку
  js/tutorial.js          навчання: уроки з прожектором за даними (JSON), F1 — уроки вікна; css/tutorial.css
  js/mock.js              «гра понарошку» для браузера (актор, рюкзак, схованка, торговець, склад на 3000, API гри)
  js/api_catalog.js       білий список API гри як дані (генерує tools/gen_api.lua)
  game.d.ts               типи JS SDK для VS Code (генерується)
  tools/gen_api.lua       генератор api_catalog.js і game.d.ts зі scripts/webui_kit_api.script
  tools/preview_server.py попередній перегляд у браузері зі справжніми текстурами гри (емулює URL рушія)
  examples/addon/         приклад модуля аддона (віджет, хук, extend)
  examples/lockpick/      приклад аддона на JS SDK без Lua: мінігра «Злам замка»
  js/ui/controls.js       button, closeButton, input, textarea, select, checkbox, toggle, slider, progress, field,
                          badge, kv, key, text, spinner
  js/ui/window.js         window, panel, card, tabs
  js/ui/list.js           list — віртуальний список
  js/ui/overlays.js       tooltip, itemTooltip, contextMenu, modal/confirm/prompt/amount, toast
  js/ui/grid.js           itemGrid — сітка предметів (DnD між сітками, поворот, слоти, клавіатура/геймпад, 3D)
  showcase.html/.js       вітрина
scripts/webui_kit.script  Lua: серіалізатори, протокол kit.*, дії, дозволи, вітрина
scripts/webui_kit_api.script  Lua: білий список API гри для JS (дозволи, схеми, ліміти), диспетчер, події, сховище
```

## Вікно з кита за хвилину

Сторінка `gamedata\webui\mymod\shop.html`. Рушій віддає сторінки з CSP `script-src 'self' 'wasm-unsafe-eval'`:
вбудований `<script>…</script>`, `eval` і `new Function` не працюють, код — лише файлами (inline-стилі можна).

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

await kit.boot({ page: 'mymod.shop' });          // фокус, підказки, тема (?theme=pda), аддони сторінки; у браузері — mock

const me = game.inventory('actor');               // collection предметів + info (money, weight, ...)
const npc = game.inventory('trader');             // ім'я 'trader' Lua пов'язав з id торговця (webui_kit.allow)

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
  onClose: () => { kit.bridge.send('close'); return false; },   // Lua закриє вид
}));
```

Lua:

```lua
webui_kit.allow("shop", trader:id(), "trader")      -- сторінці можна читати й змінювати інвентар торговця
webui.open("shop", "mymod/shop.html"); webui.hud("shop", true); webui.focus("shop", true)
webui_bridge.on("shop", function(m) if m.type == "close" then webui.close("shop") end end)
```

Більше нічого не потрібно: підписки, дельти, перемальовування лише змінених предметів, 3D-вікна, підказки, меню,
перетягування між сітками, клавіатура й геймпад — усе всередині кита.

## Попередній перегляд у браузері

ES-модулі не вантажаться з `file://`: потрібен будь-який локальний сервер з коренем у `gamedata\webui\` (той самий корінь,
що й `https://webui.local/` у грі, тому шляхи `/kit/...` однакові):

```
python -m http.server 8080 -d mods\webui\gamedata\webui
```

і `http://localhost:8080/kit/showcase.html`. Без `window.webui` кит вмикає `html.kit-preview` (тло за прозорими
частинами) і `js/mock.js` — «гру понарошку», що відповідає на той самий протокол. Параметри адреси: `?theme=pda`,
`?tab=grid` (вітрина), `?debug=1` (журнал повідомлень у консоль), `?addons=addons/x/main.js,...` (аддони без Lua).
Сторінка може дати свій mock: `kit.boot({ mock: (msg, emit) => ... })` або вимкнути його: `mock: false`.

## Дизайн-система

- **Усе — змінні** `--kit-*` у `css/tokens.css`: поверхні (`--kit-bg`, `--kit-bg-2`, `--kit-bg-overlay`),
  лінії, текст, акцент і стани (`--kit-accent`, `--kit-good/warn/bad/info`), кольори категорій предметів
  (`--kit-cat-weapon`…), шрифти (`--kit-font`, `--kit-fs*`), розміри (`--kit-control-h`, `--kit-row-h`,
  `--kit-cell`, відступи, радіуси), тіні, тривалості анімацій, z-шари. Тема — файл, який перевизначає лише
  змінні. Змінні каскадуються: `style="--kit-cell: 56px"` на контейнері змінює розмір клітинок лише в ньому.
- **Сторінка прозора.** Де нічого не намальовано, видно гру. Оверлеї (підказка, меню, діалог) непрозорі.
- **Масштаб.** Вид на весь екран завжди має 1080 CSS px заввишки: розміри в px відповідають 1080p.
- **Правило перемальовування (важливо для нашого рендера).** CEF надсилає рушію брудні прямокутники; велике
  перемальовування = копія великого шматка кадру = ривок. Тому: анімуються лише малі елементи (opacity/transform, коротко);
  вікна з'являються без анімації всієї площі (`animate: true` — за бажанням); смуги прогресу змінюють `transform`, а не
  ширину; список і сітка чіпають лише змінені рядки/предмети; приховані вкладки `hidden` (не малюються);
  `contain: layout paint` на вікнах, предметах, рядках. `--kit-anim: 0s` (тема `compact`) вимикає анімації зовсім.
  Не використовуйте `backdrop-filter`, великі `box-shadow` на анімованих елементах і нескінченні анімації на великих площах.
- **Рамка фокуса** видна лише під час роботи з клавіатури/геймпада (`body.kit-kbd`), миша її не показує.

## Компоненти (`ui.<имя>(props)` → елемент)

Будь-який prop, що може змінюватися, можна передати **сигналом** — компонент сам стежитиме за ним.
Методи компонента висять на елементі як `el.kit*`.

| Компонент | Головне |
|---|---|
| `window` | `{ title, sub, icon, tools, body, footer, flush, closable, onClose(reason) → false залишає, esc, width, height, x, y, center, draggable, animate, static }`; `el.kitBody`, `el.kitClose()`, `el.kitTitle` (сигнал). Esc закриває останнє відкрите вікно, якщо немає шарів. |
| `panel`, `card` | `{ title, body }` — коробки без керування |
| `tabs` | `{ items: [{ id, label, icon, badge, content: el \| () => el }], value, onChange, fill, pad, hint }` — сторінки створюються під час першого показу; LB/RB геймпада перемикають перші вкладки в області фокуса |
| `button` | `{ label, icon, variant: primary\|ghost\|danger, size: 'sm', hotkey, tip, disabled, active, onClick }` |
| `closeButton` | ✕ |
| `input`, `textarea` | `{ value (сигнал — двобічно), placeholder, type, prefix, suffix, onInput, onChange, onEnter }` — друковані клавіші не доходять до гарячих клавіш сторінки |
| `select` | `{ options: [{ value, label, disabled }], value, onChange }` — власний список у шарі (не нативний popup): той самий вигляд, геймпад |
| `checkbox`, `toggle` | `{ label, checked, onChange, disabled }` |
| `slider` | `{ min, max, step, value, format, onInput, onChange }` — нативний range, оформлений; геймпад ←/→ змінює значення |
| `progress` | `{ value, max, label, showValue, format, variant, thick, segments, auto (колір за значенням), over (червоний понад max) }` |
| `field` | `{ label, aside, control, hint }` |
| `badge`, `kv`, `spinner` | мітка; рядки «ключ — значення» (`rows`, можна сигналом); крутилка |
| `key` | `{ bind: 'kUSE' }` — клавіша дії, як її призначив гравець (Lua `dik_to_keyname`); `{ text: 'R' }` |
| `text` | `{ id: 'st_ui_trade', fallback }` — рядок гри (перекладає Lua, запити пачками) |
| `list` | віртуальний список: `{ items: масив \| сигнал \| collection, render(item, row), key, rowHeight, value (вибраний ключ), onSelect, onActivate, onContext, empty, zebra, sort, filter }`. У DOM лише видимі рядки (на 3000 рядків — близько 35 елементів). Висоту дає батьківський елемент. Клавіші: ↑↓, PgUp/PgDn, Home/End, Enter; біля краю стрілка переводить фокус далі |
| `itemGrid` | див. «Сітка предметів» |
| `itemTooltip` | картка предмета (підказка сітки та списків); зручна точка для аддонів |
| `toastItem` | вигляд одного сповіщення |

Функції: `kit.tooltip.show(content, x, y | anchor)`, `.hide()`, `.attach(root, selector, fn)`; будь-який елемент з
`data-tip="..."` отримує просту підказку. `kit.contextMenu({ items, x, y | anchor, title }) → Promise<id>`
(`items`: `{ id, label, icon, hotkey, disabled, danger, checked, onSelect }` або `'-'`); `kit.contextMenu.bind(root,
selector, fn)` — ПКМ, клавіша меню, Shift+F10, X геймпада. `kit.modal({ title, body, buttons, danger }) → Promise`,
`kit.confirm(text, opts) → Promise<bool>`, `kit.prompt(text, opts) → Promise<string|null>`,
`kit.amount({ max, value }) → Promise<number|null>` (скільки зі стосу), `kit.toast(text | { title, text, kind, timeout })`.

## Стан (`js/state.js`)

```js
const hp = signal(0.8);                  // hp.value читати/писати; hp.peek() — без підписки
effect(() => bar.kitSet(hp.value));      // перезапускається, коли змінюється прочитаний сигнал
const pct = computed(() => Math.round(hp.value * 100));
batch(() => { a.value = 1; b.value = 2; });   // одне оновлення
const s = store({ money: 0 }); s.set({ money: 500 }); s.money.value   // сигнал на ключ; ключі створюються під час читання
const c = collection(it => it.id); c.reset(items); c.patch(set, del)  // предмети за id: незмінені об'єкти
                                                                       // лишаються тими самими → список/сітка їх не чіпають
```

Ефекти одного тіку збираються в мікрозадачу: десять змін — одне оновлення DOM. `h()` і компоненти приймають
сигнали в props і в дочірніх елементах (`h('b', { text: sig })`, `h('div', null, sig)`). Прив'язуйте **малі** речі (текст,
атрибут, рядок), а не «перемалювати вікно». Не створюйте елементи всередині `effect` — для колекцій є `list` і `itemGrid`.

## Фокус: клавіатура й геймпад (`js/focus.js`)

- Стрілки — до найближчого елемента в цьому напрямку (просторова навігація) всередині області фокуса (верхній
  модальний шар або сторінка). Tab/Shift+Tab у модальному шарі не виходять за його межі.
- Enter/Space — натиснути; Esc — закрити верхній шар, інакше подія `kit:escape` (її ловить останнє вікно).
- Компоненти з власними стрілками позначені `data-kit-arrows` (список, сітка) і самі переводять фокус біля краю.
- Геймпад: D-pad/лівий стік — стрілки (з автоповтором), A — Enter, B — Esc, X — контекстне меню елемента у фокусі,
  Y — `kit:pad-y` (у сітці — «використати»), LB/RB — `kit:tab` (вкладки), LT/RT — `kit:page` (гортати список),
  Start/Back — `kit:start`/`kit:back`.
  Джерела: Gamepad API браузера (опитується, поки підключений) **і** повідомлення з Lua
  `{ type = "kit.pad", button = "a" }` — у рушії XInput зараз вимкнено (каталог, §4.2), тому читання кнопок
  рушієм/Lua й пересилання сторінці — запасний шлях; кит однаково працює з обома.

## Сітка предметів (`ui.itemGrid`) і 3D-вікна

```js
ui.itemGrid({
  id: 'actor', cols: 10, rows: 8, autoRows: true,     // росте під предмети (+2 порожні ряди); false — фіксована
  items,                                              // масив | сигнал | collection: { id, w, h, sec, name, cat, count, cond, mag, ... }
  slot: { label: 'Оружие' },                          // слот спорядження: один предмет на весь прямокутник cols×rows
  accepts: (item, fromGrid) => true,
  onMove: ({ item, from, to, x, y, rot, swap }) => …, // чує ЦІЛЬОВА сітка; false / Promise<false> — відкат
  onDropOutside: (item) => …,                         // ДЖЕРЕЛО: кинули повз усі сітки («на землю»)
  onUse, onContext(item, x, y), onHover, onSelect, render(item, el), tooltip: true, icons3d: true,
  layoutKey: 'mymod.stash',                           // пам'ятати розкладку (localStorage)
})
```

- Миша: тягнути (поріг 4 px), **R** — повернути (під час перетягування або під курсором), ПКМ — меню, подвійний клік — `onUse`.
- Клавіатура/геймпад: стрілки — курсор по клітинках/предметах; Enter/A — взяти, стрілки — нести (за край — у сусідню
  сітку в цьому напрямку), Enter/A — покласти, Esc/B — скасувати, R — повернути, E/Y — використати, меню/X — меню.
- Між сітками предмет одразу ховається в джерелі й чекає на новому місці в цілі, доки дані (Lua) не підтвердять
  перенесення (або 3 с) — без мигтіння. Положення предметів — турбота сторінки (в Anomaly предмети не мають координат у рюкзаку).
- **3D.** Предмет із `sec` — прозоре вікно; кит, коли щось зрушилося (прокрутка, перетягування, нова розкладка),
  надсилає через `webui.sendFrame` (мітка кадру сторінки) `{ type: 'cells', cells: [{ k: 'i<id>', sec, rot, x, y, w, h }], hover }`
  (частки екрана) — конвенція `webui_icons3d.script`: Lua сторінки робить `icons = webui_icons3d.new(view, { on_missing })`
  і в обробнику повідомлень `icons:layout(seq, m.cells, m.hover)`, щокадру `icons:update()` (приклад — вітрина в
  `webui_kit.script`); моделі зсуваються в тому самому ігровому кадрі, що й сторінка. Відповідь `{ type: 'no3d', secs }`
  — у цих секцій моделі немає, кит малює гліф/іконку. **Підтвердження:** Lua надсилає `{ type: 'i3d', keys: [...] }` — увесь
  набір ключів, чия модель справді на екрані, коли він змінюється (`webui_kit.send_drawn(view, icons, last)` робить це за
  об'єктом `webui_icons3d`). Поки ключа там немає, клітинка показує рідну іконку — модель, яка так і не з'явилася,
  залишає іконку, а не порожню клітинку; з ключем клітинка отримує `kit-item--3d-on` і стає прозорою.
  **Прозорість під моделями:** поки 3D можливе, сітка має клас `kit-grid-wrap--3d`, і все, що під нею, не малює тло —
  рамка сітки, панель, вікно (через `:has()`, прихована вкладка не враховується); шапка вікна й смуга вкладок своє тло зберігають.
  Власний елемент сторінки з тлом під 3D-сіткою має робити так само. Вікна поза видимою областю прокрутки не надсилаються. У браузері
  моделей немає — показуються іконки або гліфи (`kit.icons3d.configure({ preview: true })` — прозорі вікна й там).
  Шари кита (підказка, меню, діалог) непрозорі й закривають моделі — їх рушій малює ПІД сторінкою.
  Клітинка, яку обрізає її область прокрутки, надсилається з `clip: { x, y, w, h }` (видима частина, частки екрана) — лише
  коли рушій повідомив, що обрізає моделі за нею (`i3d { clip: true }`); до того така клітинка показує пласку іконку.
  На DX8–DX10 моделей немає: `webui_icons3d` сам каже про це сторінці, і кит показує іконки гри.
- **Тексти гри.** Рядки гри несуть розмітку CUIStatic: `%c[ui_gray_1]` (колір за іменем із `color_defs.xml`),
  `%c[a,r,g,b]`, `%c[default]`, `\n` (два символи) — перенесення рядка. `kit.gameText(s)` → фрагмент із кольоровими `<span>` і `<br>`
  (порожні рядки по краях прибрано, надто темні кольори гри трохи освітлено для темних вікон), `kit.gameTextPlain(s)` —
  текст без розмітки. Опис в `itemTooltip` іде через `gameText`.
- **Іконки.** Без 3D — рідна іконка `/icon/<section>.png` від рушія (розділ «Рідні текстури гри»), поки її немає —
  гліф із двох літер у кольорі категорії; `game.icon.resolver = (item) => url` — власна логіка.

## Дані гри (`js/game.js` ↔ `scripts/webui_kit.script`)

```js
const actor = game.actor();            // store: actor.hp.value, .stamina, .radiation, .bleeding, .psy, .satiety, .thirst,
                                       // .sleep, .money, .weight, .max_weight, .overweight, .name, .community,
                                       // .community_name, .rank, .reputation, .level, .level_id, .time, .alive
const inv = game.inventory('actor');   // { items: collection, info: store({ money, weight, max_weight, owner, loaded, error }) }
await game.act('move', id, { to: 'box' })   // → { ok, error }; дії: use, drop, move, equip (slot), unequip, unload
const full = await game.item(id)       // + desc, upgrades: [{ sec, name }]
game.t('st_ui_trade') / game.key('kUSE')    // сигнали рядка й назви клавіші (запити пачками)
```

Предмет: `{ id, sec, name, short, cat (weapon|ammo|outfit|artefact|device|consumable|quest|misc), w, h, ico: {x,y}
(клітинки inv_grid_x/y), weight, cost, cond (0..1), count (набої в пачці), uses, max_uses, mag: {n, max}, upg (кількість
покращень), slot (у якому слоті актора), belt, quest, desc / upgrades (у повному) }`.

### Протокол (один для всіх сторінок)

| Напрямок | Повідомлення |
|---|---|
| стор → Lua | `{ type: 'kit.req', rid, op, args }`; ops: `actor`, `inv {id}`, `item {id}`, `act {act, id, to, slot}`, `addons {page}`, `strings {ids}`, `keys {binds}` |
| Lua → стор | `{ type: 'kit.res', rid, ok, data \| error }` |
| стор → Lua | `{ type: 'kit.sub', topic: 'actor' \| 'inv', id, every }`, `{ type: 'kit.unsub', topic, id }` |
| Lua → стор | `{ type: 'kit.actor', data }` — лише змінені ключі, не частіше за `every` (500 мс) |
| Lua → стор | `{ type: 'kit.inv', id, full: true, items, owner, money, weight, max_weight }`, потім дельти `{ type: 'kit.inv', id, set: [...], del: [ids], money, weight, max_weight }` — за колбеками інвентаря одразу, інакше перевірка раз на `every` (1000 мс) |
| стор → Lua | `{ type: 'kit.ready', page, addons }` після `kit.boot` |
| Lua → стор | `{ type: 'kit.theme', name, vars }`, `{ type: 'kit.pad', button }`, `{ type: 'no3d', secs }`, `{ type: 'i3d', keys }` |
| стор → Lua | `{ type: 'cells', cells, hover }` (3D-вікна, через `webui.sendFrame`) |

Порожня таблиця Lua приходить як `{}` (Lua не відрізняє порожній масив) — `game.js` це враховує.

### Lua (`webui_kit.script`)

```lua
webui_kit.actor()                         -- таблиця актора (те саме, що отримують сторінки)
webui_kit.item(obj, { upgrades = true, desc = true })
webui_kit.inventory(owner_or_id, opts)    -- актор, NPC, торговець, ящик
webui_kit.act(view, { act = "move", id = 123, to = "box" })     -- → ok, err
webui_kit.allow(view, id, "box")          -- дозвіл сторінці на чужий інвентар (+ ім'я, яким сторінка його називає)
webui_kit.forbid(view[, id])
webui_kit.set_theme("pda", { ["--kit-accent"] = "#6edc82" }[, view])
webui_kit.addons_provider = function(page) return { { id = "x", module = "addons/x/main.js" } } end
webui_kit.open_showcase()                 -- вітрина (Scroll Lock з mods/webui_demo)
```

Дозволи: сторінка завжди має доступ до актора і лише до тих чужих інвентарів, які Lua дозволив її виду (`allow`). Дії
виконуються тими самими викликами рушія, що й у `ui_inventory` (`eat`, `drop_item`, `transfer_item`, `move_to_slot/ruck/belt`,
`force_unload_magazine`), тому `actor_on_item_*` та інші колбеки інших модів спрацьовують як зазвичай.
Підписки живуть, поки вид відкритий; на `loaded`/`closed` виду вони скидаються (сторінка підписується знову).

## API аддонів — сторінкова частина

> Реєстрація аддонів (тека `gamedata\webui\addons\<папка>\addon.ltx`: сторінки вікон, HUD-віджети, розширення
> сторінок — `module`, `pages`, `css`, теми), пріоритети, конфлікти й режими native/web — це рушій, етап 1a
> (`docs\webui\addon_api.md`, `webui_bridge.addons()/route()/open_window()`). Нижче — як аддон живе **всередині сторінки**.

**Модуль аддона** — `gamedata\webui\addons\<аддон>\main.js` (шлях будь-який, під `gamedata\webui\`):

```js
export default {
  id: 'my_addon',
  pages: ['inventory', 'trade'],          // id сторінок ('*' — усі)
  css: ['style.css'],                     // відносно модуля
  async setup(kit, page) {                // page: { id, params, url, inGame }
    // 1. зміна компонента для всіх вікон, які його використовують
    kit.override('itemTooltip', (item, base) => {
      const el = base(item);
      el.append(kit.h('div', { class: 'kit-accent', text: `★ ${Math.round(item.cost / item.weight)} RU/кг` }));
      return el;
    });
    kit.extend('window', (el, props) => { /* після створення: додати кнопку в шапку тощо */ });
    // 2. віджет у слот сторінки (порядок — order; слот може з'явитися пізніше — віджет стане сам)
    kit.widget({ id: 'my_addon.rad', slot: 'hud.right', order: 10, create: () => kit.ui.panel({ title: 'Радиация', body: '…' }) });
    // 3. точки розширення сторінки (хуки): пункт у меню предмета
    kit.hooks.add('inventory.itemMenu', (items, ctx) => { items.push({ id: 'x', label: 'Моё', onSelect() {} }); });
    // 4. тема
    kit.theme.set({ '--kit-accent': '#4fb3b0' });        // або kit.theme.use('/addons/my_addon/theme.css')
    // 5. власні повідомлення з Lua — тип із префіксом id аддона
    kit.bridge.on('my_addon.data', (m) => …); kit.bridge.send('my_addon.ask', { … });
  },
};
```

**Як сторінка вантажить аддони.** `kit.boot({ page: '<id>' })` питає Lua `kit.req op='addons' {page}` і для
кожного елемента `{ id, module, css, theme }` підключає CSS та `import()` модуль, викликає `setup(kit, page)` до того,
як `boot` поверне керування (отже, перевизначення діють на все, що сторінка будує після `boot`). Порядок —
порядок списку (пріоритети/before/after вирішує Lua-реєстр). Помилка одного аддона пишеться в журнал і не ламає сторінку.
Без Lua: `?addons=a.js,b.js` в адресі або `kit.boot({ addonList: [...] })`.

Хто відповідає на `addons`: `webui_kit.addons_provider(page)`, якщо заданий, інакше реєстр рушія —
`webui_addons.page_list(page)`, який встановлює `webui_bridge.script` (`webui_bridge.addons_for_page`: аддони з
`addon.ltx` з `module`, що підходять за `pages`, у порядку завантаження) — масив `{ id, module, css = {...}, pages }`.

**Що сторінка зобов'язана дати аддонам** (домовленість для всіх вікон):
- `page` id у `kit.boot` (як у ролей вікна в каталозі: `inventory`, `trade`, `loot`, `pda`, `main_menu`, `hud`…);
- **слоти** `kit.slot('<page>.<место>')` у місцях, куди розумно додавати (бічна панель, шапка, низ); для HUD — `hud.left`, `hud.right`, `hud.top`, `hud.bottom`;
- **хуки** перед показом списків, які моди захочуть доповнити: `<page>.itemMenu` (пункти меню предмета, ctx `{ item, grid }`), `<page>.itemStats` (рядки характеристик), `<page>.tabs` (вкладки) — `kit.hooks.run(name, value, ctx)`;
- будувати через `ui.*` (а не вручну) все, що аддон може захотіти замінити.

**Теми.** Теми аддонів (`theme` в `addon.ltx`) рушій сам підключає до кожної сторінки після її стилів
(`https://webui.local/__themes.css`; сторінка відмовляється від них через `<meta name="webui-themes" content="off">`).
Тема — CSS-файл, який перевизначає лише `--kit-*` (так він переживе оновлення кита). На сторінці:
`kit.theme.use(name)` — `kit/themes/<name>.css`, шлях або URL; `kit.theme.set(vars)` — змінні поверх усього;
Lua може змінити тему всім сторінкам кита: `webui_kit.set_theme(name, vars)`.

## Навчання (`js/tutorial.js`)

Уроки вікон — даними, без коду: крок підсвічує частину вікна (`data-tut="<имя>"` або CSS-селектор), решта
затемнена (лише картинка: введення отримує сторінка), картка «Назад / Далі / Пропустити», крок може чекати на дію
(клацання, клавіша, подія сторінки). `kit.boot` підключає уроки сам; F1 — список уроків вікна. Формат файлу,
тригери, очікування й `[tutorial]` в `addon.ltx` — `docs\webui\addon_api.md`, «Навчання». Уроки гри —
вбудований аддон `gamedata\webui\addons\tutorial\` (вимкнений — уроків гри немає).

```js
// сторінка: лише якорі й події - уроки пише хто завгодно
h('div', { class: 'my-bag', 'data-tut': 'mymod.bag' });
document.dispatchEvent(new CustomEvent('kit:tut', { detail: 'mymod.sorted' }));   // крок { wait: { event: 'mymod.sorted' } }
kit.tutorial.start('mymod.basics'); kit.tutorial.help(); header.append(kit.tutorial.button());   // «?»
```

Прогрес спільний для всіх збережень (`localStorage` + `appdata\webui_tutorial.ltx` через `scripts\webui_tutorial.script`).
`?tutorial=off` — сторінка без уроків; у браузері `?tutaddons=tutorial,x` (чиї `[tutorial]` читати; типово `tutorial`), `?tutfiles=addons/x/t.json`, `?lang=en`.

## Рідні текстури гри (вигляд як у нативних вікон)

Кит не малює власної графіки: рамки вікон, кнопки, вкладки, поля, прапорці, смуги, смуги прокрутки, підсвічування клітинок та
іконки предметів беруться з атласів гри, які віддає рушій (етап 1a):

| URL | Що |
|---|---|
| `/tex-regions.json` | регіони атласів із `configs\ui\textures_descr\*.xml`: `{ version, regions: { id: { file, x, y, w, h } } }` (плаский `{ id: {...} }` теж розуміється); якщо id повторюється, перемагає файл описів, пізніший за іменем, id без урахування регістру |
| `/tex/<file>.png` | текстура гри як PNG (`file` — як у descr: `ui/ui_common`) |
| `/tex-region/<id>.png` | один регіон, вирізаний |
| `/icon/<section>.png` | іконка предмета в інвентарі |

`js/textures.js` (`kit.tex`) читає регіони під час `kit.boot` (чекає до 0,8 с, щоб сторінка не блимнула пласкою) і для
кожної частини кита ставить змінні `--kit-skin-<часть>[-e|h|t|d]`, `-slice`, `-w` і клас `html.kit-tex-<часть>`;
`css/skin.css` одягає компоненти за ними. Рамки з 9 регіонів (`_lt _t _rt _l _back _r _lb _b _rb`) і з 3
(`_b _back _e`) один раз склеюються на canvas в одну картинку для `border-image`: краї розтягуються, середина повторюється,
як у `CUIFrameWindow`. Кнопки — чотири стани X-Ray: `e` звичайна, `h` наведення, `t` натиснута/вибрана, `d` вимкнена.
Якщо рушій текстур не віддає (звичайний браузер) або регіону немає, частина лишається в пласкому вигляді `tokens.css`.

| Частина кита | Регіон(и) | Звідки в грі |
|---|---|---|
| вікно (`window`) | `ui_inGame2_demo_player_info_window` (9) | вікна відомостей/демо |
| панель, картка | `ui_icons_PDA_dialog_frame` (9) | рамки діалогів КПК |
| список, багаторядкове поле, обгортка сітки | `ui_inGame2_listbox` (9) | списки опцій/серверів |
| підказка, меню | `ui_icons_PDA_tooltips` (9, ×0,5) | підказки КПК |
| модальний діалог | `ui_inGame2_message_box` | `message_box.xml` |
| кнопка | `ui_button_ordinary_{e,h,t,d}` | `message_box.xml` |
| головна кнопка | `ui_inGame2_Mp_bigbuttone_{e,h,t,d}` | кнопки меню |
| вкладка | `ui_button_tablist_{e,h,t,d}` (`t` — вибрана) | вкладки опцій |
| поле введення, select | `ui_inGame2_edit_box_1` (3); кнопка списку `ui_cb_button_{e,h}` | `message_box.xml`, комбобокси |
| прапорець | `ui_checker_{e,h,t,d}` (лампа) | прапорці опцій |
| смуга прогресу | маска `ui_inGame2_inventory_status_bar` / `_progress_bar`, колір — варіант | `ui_inventory.xml` |
| прокрутка | `ui_scroll_box_back`, `ui_scroll_back_back` | `scroll_bar.xml` |
| клітинка: наведення / вибір / ціль перенесення | `ui_button_inv_h` / `ui_button_inv_t` | `ui_grid` (клітинки інвентаря) |
| кількість у стосі | `ui_item_count_back` | `utils.xml` |
| порожній слот спорядження | `ui_cb_listbox` (9) | список комбобокса |
| іконка предмета | `/icon/<section>.png` | `ui_icon_equipment` (`inv_grid_*`) |

- **Іконки.** У сітці предмет без 3D (моделі немає, 3D вимкнено, браузер) показує рідну іконку `<img>`,
  вписану у свій прямокутник (у поверненого — повернуту); поки вона вантажиться або якщо її немає — гліф.
  `game.icon.resolver = (item) => url` — власна логіка.
- **Перефарбувати/замінити.** `kit.boot({ skin: { btn: { image: 'ui_button_main01_{s}', states: 'ehtd', slice: [0, 20, 0, 20] } } })`
  або `kit.tex.skin({...})` до `boot`; `null` у частини — плаский вигляд; `kit.boot({ skin: false })` або `?skin=flat` —
  зовсім без текстур. Будь-який елемент із `data-tex="<регион>"` отримує регіон тлом; `kit.tex.css(id)` — те саме стилем.
  Теми (`--kit-*`) як і раніше керують кольорами тексту, акценту, пласких частин.
- **Попередній перегляд зі справжніми текстурами в браузері:** `kit\tools\preview_server.py` емулює ці URL за
  встановленою Anomaly (розпаковує `textures_ui.db0` конвертером із встановленої гри, потрібен Pillow):

  ```
  python mods\webui\gamedata\webui\kit\tools\preview_server.py --game F:\Anomaly-1.5.3-Full.2 --port 8080
  ```

  Звичайний `python -m http.server` — плаский вигляд (заглушка). **Для 1a:** формат відповідей цього сервера — той, який
  кит очікує від рушія.

## JS SDK гри — «lua_help для сторінок, із застереженнями»

Механіки можна писати на JS без власного Lua: сторінка викликає функції гри за їхніми Lua-іменами, але лише з білого
списку (`scripts\webui_kit_api.script`), асинхронно, з перевіркою дозволів і аргументів на боці гри.

```js
import kit, { game } from '/kit/js/kit.js';
await kit.boot({ page: 'lockpick.main' });

await game.call('actor.money');                  // будь-яка функція каталогу за іменем
await game.actor.give_money(500);                // те саме через простори імен: actor, level, ini, alife, news, ui,
await game.level.name();                         // item, storage, api; game.translate_string / get_game_time / time
const t = await game.level.get_target_obj();     // об'єкти приходять хендлами { $obj, sec, name, kind } ...
if (t) await t.health();                         // ... з методами game_object.*
await game.object(id).section();
const [a, b] = await game.batch([['actor.money'], ['level.name']]);   // одне повідомлення: [{ ok, data } | { ok: false, error }]
const off = game.on('money_change', (e) => console.log(e.delta));      // події гри
await game.storage.set('best', { time: 3.4 });   // власне сховище, лежить у збереженні гри
try { await game.alife.create_in_actor('medkit', 2); }
catch (e) { if (e instanceof kit.GameError) console.log(e.code, e.message); }   // E_PERMISSION, E_ARGS, ...
```

- **Каталог** — `scripts\webui_kit_api.script` (96 функцій, 12 подій, 16 дозволів). Імена — як у `lua_help`:
  `actor.*` (методи `db.actor`), `game_object.*` (перший аргумент — об'єкт), `level.*`, `game.*`, `ini.*`
  (`SYS_GetParam`), `alife.*`, `news.*`, `ui.*`, `item.*`, `storage.*`, `api.*` (`api.list()` — що доступно цій сторінці).
- **Дозволи.** Кожна функція позначена як read/write і має свій дозвіл. Читання (`game.read`, `actor.read`, `inventory.read`,
  `world.read`) є в усіх; запис — `inventory.write`, `money.write`, `actor.write`, `spawn`, `world.write`,
  `ui.notify`, `ui.window`, `storage` — лише наданий. **Хто вирішує — рушій:** кожне повідомлення приходить у Lua з
  відправником (тека аддона для сторінок `addons/<папка>/`, `core` для решти сторінок гри), і диспетчер на кожен
  виклик питає `webui_bridge.context(view)`:
  - сторінка гри (`core`) може все (довіра як до Lua-скриптів збірки);
  - сторінка аддона — читання + те, що оголошено в `[addon] permissions = money.write, ui.notify`. Стан дозволу —
    `webui.permission_state(аддон, право)`: `on` | `off` | `ask` | `undeclared`. Оголошені небезпечні (`inventory.write`,
    `money.write`, `actor.write`, `spawn`, `world.write`, `network`) починають з **`ask`**: перший такий виклик чекає
    відповіді гравця. Диспетчер спершу перевіряє аргументи й ліміти (хибний виклик нічого не питає), потім
    `webui_bridge.ask_permission(view, аддон, право, fn)` — питання ставить сама гра (`core/consent.html` у своєму виді,
    аддон його не бачить і не натисне); сторінка отримує `{type:'kit.wait', rid, ms: 65000}` і довше тримає проміс;
    «Дозволити завжди» → `on` (зберігається), «Лише зараз» → цей виклик (і ті, що чекали разом із ним), «Заборонити», Esc, 60 с →
    `E_PERMISSION` до перезапуску гри. Після відповіді аргументи перевіряються ще раз (світ міг змінитися). Гравець
    перемикає дозволи й сам: `webui_permission <аддон> <право> on|off|ask|default`. Неоголошене — відмова без питання.
    Сторінка без відправника (`""`) — лише читання. Нічого про дозволи всередині сторінок аддонів кит не малює.
  - **Модуль аддона всередині сторінки гри** (`module` з `addon.ltx`, `[extend]`) отримує свій `kit.game`
    (`game.as('<аддон>')`): його виклики несуть `via: '<аддон>'`, і гра дає дозволи цього аддона (і питає від його
    імені), сховище — його. `via` враховується лише в сторінках гри й лише для аддона, який має в реєстрі
    модуль або `[extend]`; у сторінці аддона `via` ігнорується — вона завжди діє як свій аддон (інакше аддон A
    читав би сховище B). Це захист від помилок чесних аддонів, а не від ворожого коду в сторінці гри.
    `[extend]`-скрипт отримує свій `game`, якщо кладе в чергу об'єкт: `webuiExtend.push({ addon: 'my_addon', setup(kit, page) {…} })`.
  - модуль вантажиться лише в сторінки зі свого `pages` маніфесту — це вирішується до `import()`; `pages` модуля може
    список лише звузити. `?addons=` в адресі працює **лише в браузері**: у грі список дає тільки реєстр (інакше
    сторінка аддона відкрила б сторінку гри зі своїм модулем).
  - ліміти (120 викликів/с, батч ≤ 64, ліміти функцій) — на аддон (`via` або аддон сторінки), а не на вид; у сторінок
    гри — на вид.
  - кожен виклик іде до `webui_bridge.audit(view, fn, ok, code)` — під `-dbg` він у журналі.
  - старі дії кита (`kit.req op='act'`: use/drop/move/equip/unequip/unload) потребують `inventory.write` без
    питання (`webui_kit_api.permitted`); аддону — `game.call('actor.transfer', …)` тощо, там спитають.
  Зі старим рушієм (немає `webui_bridge.context`) — читання + `webui_kit_api.grant(view, {...}, ns)` з Lua; вікно аддона,
  відкрите `webui_kit_api.open_window`, отримує дозволи з реєстру (`granted`).
- **Перевірки (у грі, до виклику):** кількість і типи аргументів, діапазони (`give_money` −100000..100000), довжини й
  формати рядків, існування секції (і що це предмет), об'єкт у мережі, предмет у гравця, контейнер відкрито цією
  сторінкою або він за 3 м від гравця; ліміти: 120 викликів/с на вид, батч ≤ 64, для важливих записів свій ліміт (гроші —
  10 на хвилину, спавн — 20, час — 5). Кожна функція під `pcall`: помилка — відповідь `E_FAILED`, а не виліт. Рядок зі
  сторінки ніколи не виконується як Lua: ім'я функції — лише ключ таблиці каталогу.
- **Помилки** — `GameError` з `code`: `E_UNKNOWN`, `E_PERMISSION` (і відмова гравця), `E_ARGS`, `E_NOT_FOUND`, `E_RATE`, `E_FAILED`,
  `E_BATCH`, `E_TIMEOUT` (немає відповіді за 5 с), `E_OFFLINE` (немає ні гри, ні мока). Прості помилки аргументів сторінка
  ловить сама до надсилання (за `js/api_catalog.js`).
- **Події** (`game.on`): `actor_hit`, `actor_death`, `money_change`, `sleep`, `item_use`, `item_take`, `item_drop`,
  `npc_death`, `level_change`, `hour_change` — кожна потребує свого дозволу на читання.
- **Сховище** (`storage`): ключ `[A-Za-z0-9_.-]{1,64}`, значення — JSON до 16 КБ, на аддон до 256 КБ (ключі + значення)
  і 256 ключів; простір імен — тека аддона; пишеться в збереження (`save_state`/`load_state`). Значення передається
  JSON-текстом (`{ $json }`) і так само зберігається: `[]`, `null`, точність чисел зберігаються.
- **Хендли об'єктів:** методи `game_object.*` важливіші за поля — `obj.name()` питає гру, `obj.data.name` — те, що
  прийшло з хендлом; `obj.id`, `obj.sec`, `obj.$obj` — поля. Порожня таблиця Lua там, де каталог обіцяє список
  (`string[]`, `GameObject[]`), на сторінці — `[]`.
- **Протокол:** `{type:'kit.call', rid, fn, args, via?}` / `{type:'kit.batch', rid, calls:[{fn, args}], via?}` →
  `{type:'kit.res', rid, ok, data | error:{code, message}}`; `{type:'kit.on'|'kit.off', event}` → `{type:'kit.event', event, data}`. Lua → сторінка `{type:'kit.hello'}`: повтори свої `kit.on` / `kit.sub` (сторінка завантажилась або скрипти гри почались заново); кіт відповідає сам.
- **Типи для VS Code:** `kit/game.d.ts` (сигнатури, дозволи й обмеження в підказках). Він і `js/api_catalog.js`
  генеруються з каталогу: `lua webui\kit\tools\gen_api.lua` (з `mods\webui\gamedata`) — після зміни каталогу.
- **У браузері** `mock.js` відповідає на той самий протокол із тими самими дозволами, схемами, лімітами й кодами помилок;
  типово надано все, `?perms=money.write,storage` — лише ці дозволи + читання (перевірити, що маніфест повний);
  дозволи модулів аддонів (`via`) — `?addonperms=my_addon:storage+ui.notify;other:spawn` (типово — лише читання);
  `?ask=money.write,spawn` — ці дозволи в стані «спитати»: замість питання гри — діалог-заглушка браузера.
- **Приклад** — `kit\examples\lockpick\` («Злам замка»: `addon.ltx` + `lockpick.html/js/css`, без Lua): платить гроші
  за зламаний замок (`money.write`), пише новину в КПК (`ui.notify`), зберігає рекорди (`storage`). Встановлення —
  скопіювати теку в `gamedata\webui\addons\lockpick\` і `webui_reload`; відкрити — вітрина → «Теми й аддони» →
  «Вікна аддонів» або `webui_kit_api.open_window("lockpick.main")`. У браузері: `/kit/examples/lockpick/lockpick.html`.
- **Вікно з розмови з NPC — без власного Lua.** В `addon.ltx` аддона:
  ```ini
  [dialog]                    ; ще: [dialog:<ім'я>]
  text   = Давай поменяемся?  ; репліка гравця (текст або id рядка st_)
  answer = Показывай.         ; відповідь NPC (необов'язково)
  window = barter.main        ; вікно цього аддона
  who    = stalker            ; stalker (будь-який живий сталкер або торговець) | trader (лише торговці) | any
  reach  = 6                  ; м: далі — вікно закриється саме
  ```
  Кит сам робить репліку (DXML, файли гри не змінюються: `scripts\modxml_webui_kit_dialogs.script`,
  `scripts\webui_kit_dialog.script`), умову (аддон увімкнено, вікно в режимі web, NPC живий, не ворог, не поранений, потрібного
  виду) і дію: розмова закривається, вікно відкривається «з цим NPC». На сторінці: `kit.page.params.npc` (id),
  `game.inventory('npc')` і `actor.transfer(item, 'npc')` — інвентар NPC на час роботи вікна; подія `npc_gone`
  (`{ npc, why: far|dead|hostile|gone }`), через 1 с вікно закривається саме. З Lua те саме — `webui_kit_api.open_window(id,
  { npc = id, reach = 6, <имя> = значение })` (решта параметрів — у `kit.page.params`); зі сторінки NPC не передати.
- **Ящик або труп поруч — наживо:** `game.call('container.open', id)` (`inventory.read`, відкритий ящик або труп за 3 м,
  не більше 4 одночасно) — і `game.inventory(id)` надсилає його зміни, як дозволений з Lua; `container.close(id)` — досить.
  Відійти далі ніж на 4 м, закрити/замкнути ящик, зникнення трупа — стеження знімається саме, подія `container_gone`
  (`{ id, why: far|closed|gone }`). `actor.nearby` віддає в істот `alive`, у ящиків `open`, в усіх `lootable`.
- **Характеристики як у рідній підказці:** `game.item.stats(id)` → `{ group, slot, rows: [{ key, name, track, value,
  bar | num, text, neg }], ammo, addons }` — ті самі числа й тексти, що й `utils_ui.UIInfoItem` (з покращеннями та
  зносом); `game.item.params(id, ['rpm', 'hit_power', …])` — параметри секції з покращеннями (до 24). Дозвіл `inventory.read`.
- **Ефекти** (дозволи `screen.fx`, `camera.fx`, `sound.play` — оголосити в `[addon] permissions`; гравець
  вмикає/вимикає їх у менеджері аддонів, без питання):
  - `screen.pp_play(file, cyclic)` — постобробка гри `anims\<file>.ppe`, → id; `screen.pp_factor(id, 0..1)`, `screen.pp_stop(id)`;
  - `screen.fx_set({ duality {h,v} 0..0.2, noise {intensity 0..1, grain 0.1..2, fps}, blur, gray 0..1, color_base/color_gray
    {r,g,b} 0..1, color_add {r,g,b} -1..1 }, slot 0..3, fade_ms)` — постобробка рушія (лише на рівні; слоти
    додаються), `screen.fx_clear(slot | -1, fade_ms)`;
  - `screen.displace(map_page, strength 0..1)` — спотворення екрана: `map_page` — сторінка аддона з його теки, Lua відкриває
    її в маленькому невидимому виді (480×270) і віддає рушію як карту (R,G — зсув, 0.5 — немає; B — розмиття; A — маска),
    у спотворення самої гри (марево, аномалії; DX11). Одна карта на гру, `strength` 0 — вимкнути;
  - `camera.play(file, cyclic)` — анімація камери `anims\<file>.anm` (`camera_effects\…`), → id; `camera.stop(id)`;
    `camera.shake(amplitude 0..1, period_ms, duration_ms)` — трясіння рушія до ±1.5°, згасає до кінця, одне на сторінку,
    0 — стоп; приціл і введення не чіпає;
  - `sound.play(file, volume 0..1, looped)` — 2D-звук гри `sounds\<file>.ogg` (гучність — частка ігрової), → id; `sound.stop(id)`.
  Файл — будь-який файл гри за шляхом (літери, цифри, `_`, `\`; має існувати). На вид не більше 4 постобробок,
  2 анімацій камери, 8 звуків; усе зупиняється саме під час закриття сторінки, вимкнення аддона чи дозволу.
- **Розмова з NPC** (вікно `talk` рушія, дзеркало рідного вікна): `game.talk.state(from_n)` — `{ open, npc, mode, trade,
  upgrade, can_break, covered, seq, log: [{ n, who, name, text }], questions: [{ id, text, num, final }] }` (`world.read`,
  будь-якій сторінці); `game.talk.ask(id)`, `trade()`, `upgrade()`, `close()` — без питання, але лише вікну розмови (вид
  `talk`) і сторінкам гри, іншим `E_PERMISSION`. Подія `talk` `{ kind: open|update|covered|uncovered|close, seq,
  state }` — у `state` уже зміни від попередньої події цієї сторінки. `game_object.rank_name / reputation_name` — як
  у вікні персонажа (і для гравця). Клавіші — `game.key('kUSE')`, `kQUIT`, `kSPRINT_TOGGLE`.
- **NPC у каталозі** (`world.read`): `game_object.profile_name / character_rank / character_icon / goodwill /
  general_goodwill / relation / community_goodwill / is_trader`; запис — `game_object.change_goodwill(npc, -20..20)`,
  дозвіл `relations.write` (небезпечний: спитає гра), 10 на хвилину, лише NPC вікна або в межах 6 м.
- **Налаштування аддона:** вікно `<папка>.settings` своєї теки (`[windows] lockpick.settings = settings.html`) — у менеджері
  в аддона кнопка «Налаштувати»; вікно відкривається поверх менеджера з фокусом, закривається саме (`close` / Esc), фокус
  повертається менеджеру.
- **Вбудовані аддони** (`[addon] builtin = 1`, їм довіряє список рушія: меню, КПК, навчання): у менеджері зі значком
  «вбудований», вимикаються (тоді відкривається рідне вікно гри), не видаляються. Лише вони можуть оголосити дозволи
  `addons.manage` (менеджер аддонів зі своєї сторінки), `addons.host` (`via` — модулі й доповнення інших аддонів у своїх
  сторінках), `ui.windows` (будь-які вікна; містить `ui.window`), `tasks.write`, `map.write`, `map.actions`, `options.write`, `saves.write`,
  `game.control`. Гравця про них не питають; у звичайного аддона кит їх відхиляє, навіть якщо рушій пропустив.
  Поки рушій не повідомляє `builtin`, вбудованими вважаються теки зі списку кита: `menu`, `pda`, `tutorial`.
  Lua: `webui_kit_api.is_builtin(folder)`, `webui_kit_api.BUILTIN_PERMS`, `webui_kit_api.permitted(view, perm)`.
- **Події аддона з Lua:** `webui_kit_api.register_event(name, perm, doc, owner?)` — сторінки підписуються
  `game.on(name, fn)` (ім'я, якого немає в каталозі сторінки, теж іде в Lua), Lua надсилає
  `webui_kit_api.emit_event(name, data)` (→ чи був слухач; `has_listeners(name)` — перевірити до дорогих даних).
  З `owner` подію отримують лише сторінки цього аддона й сторінки гри.
- **Функції аддона для себе:** `webui_kit_api.register{ …, owner = "<папка аддона>" }` — інші аддони її не бачать
  (`E_UNKNOWN`), сторінки гри бачать.
- **Функції аддона з Lua** (`webui_kit_api.register`) сторінка викликає так само: `game.call('barter.npc', …)` — ім'я, якого немає в `js/api_catalog.js`, іде в Lua (невідоме Lua поверне `E_UNKNOWN`).
- **3D у власній сторінці кита:** один рядок у Lua — `webui_kit.icons(view)` (повідомлення `cells`, оновлення щокадру, `no3d`, прибирання під час закриття виду).
- **Інвентарі NPC** несуть `slot` (вдягнене, 1..13) і `active` (у руках) — як у гравця; сторінка може сховати вдягнене з торгівлі.
- **Розширення каталогу** аддоном із Lua: `webui_kit_api.register{ name = "myaddon.thing", perm = "...", kind = "read",
  args = {...}, ret = "...", doc = "...", fn = function(ctx, ...) end }` (дозволи — лише зі списку `PERMISSIONS`).

### Що вирішено з етапом 1a (специфікація — `docs\webui\addon_api.md`, «JS SDK» і «Безпека»)

1. **Дозволи з маніфесту** читає рушій: `webui_bridge.addons()[i]` несе `permissions` (оголошені), `granted`
   (що є зараз, з урахуванням перемикачів гравця) і `hosts`; перевірка — `webui.permission(addon, perm)`.
2. **Чия сторінка.** `window.webui` є лише в кадрів `https://webui.local/`, процес браузера перевіряє URL
   кожного повідомлення ще раз; у Lua — `webui_bridge.context(view)` / `source(view)` / `permitted(view, perm)`.
3. **Модулі аддонів у чужій сторінці** — дозволи господаря і `via` (менші з них), див. вище; справжня ізоляція (свій origin
   на аддон, `postMessage` з господарем) — у планах 1a.
4. **Диспетчер** — цей (`on_webui_message` у `webui_kit_api`); `webui_bridge.register_api(catalog, call)` лише
   зберігає каталог для генератора й документації (`webui_bridge.api_catalog()`). Вхід генератора —
   `webui_kit_api.catalog_data()`; `tools/gen_api.lua` будує `js/api_catalog.js` і `game.d.ts`.
5. **CSP** на всіх відповідях: `script-src 'self' 'wasm-unsafe-eval'` — без вбудованих `<script>`, `eval`, `new Function`
   (inline-стилі можна); `connect-src 'self'` (+ хости аддонів з увімкненим `network`). Запити не до `webui.local`,
   `data:`, `blob:` або дозволеного хоста скасовуються, переходи теж. Сторінки кита це проходять.
6. Lua надсилає `{type:'webui.vars', vars:{'--health': …}}` — його застосовує прошарок рушія до `<html>`; кит не віддає цей
   тип слухачам `'*'`.
7. Описи (`doc`) у каталозі — UTF-8 (для генератора); на сторінки через міст вони не надходять.

## Менеджер аддонів (`pages/addons.html`, `scripts/webui_kit_addons.script`)

Сторінка гри, де гравець вмикає й вимикає аддони WebUI і змінює їхні небезпечні дозволи (питати / дозволено /
заборонено). Відкривається кнопкою «Аддони WebUI» в головному меню (додана через колбек `main_menu_on_init`, саме меню
не змінено: `configs\ui\ui_webui_kit_mm.xml`, рядки `ui_st_webui_kit.xml`) і з вітрини: «Теми й аддони» →
«Менеджер аддонів»; з Lua — `webui_kit_addons.open()`.
- Показує: ім'я, версію, автора, опис (з розміткою гри), що аддон додає (вікна, HUD, доповнення вікон, модуль
  сторінок, тема), конфлікти, помилку маніфесту; перемикач; небезпечні дозволи з трьома станами.
- Дозволи змінюються одразу (`webui.set_permission`). Увімкнення/вимкнення накопичується на сторінці й надсилається одним
  повідомленням за «Застосувати»: гра застосовує всі перемикання в одному кадрі одним перезавантаженням реєстру й усіх відкритих
  сторінок (ця теж перезавантажується й перечитує список). Вимкнений аддон нічого не вантажить, усі його дозволи — «off».
- Змінювати може лише сторінка гри: Lua відповідає лише виду `kit-addons` і лише відправнику `core`. Сама сторінка
  не вантажить модулі аддонів (`boot({ addons: false })`) і теми аддонів (`<meta name="webui-themes" content="off">`).
- Протокол: `addons.list` / `addons.perm {folder, perm, state}` / `addons.apply {enabled: {папка: bool}}` /
  `addons.close` → `kit.res`; Lua → сторінка `addons.changed` (після подій гри `addons` і `permission`). Без `webui.set_addon_enabled` (старий рушій)
  перемикачі лише показують стан.

## Затримки: поштовх, оптимістичний UI, перший кадр (docs\webui\sdk_ideas.md §6)

- **Поштовх (push) замість опитування.** Lua надсилає зміни інвентаря й гравця в наступному ігровому кадрі після колбека гри
  (взяв, викинув, слот, ящик…) або дії сторінки; рідкісна перевірка (2 с) ловить те, що не має колбека (знос,
  набої). Кожне `kit.inv` / `kit.actor` має `v` (+1 на повідомлення підписки); пропуск — сторінка сама надсилає
  `kit.sub` і отримує повний знімок.
- **Оптимістичний UI.** `game.act('move'|'drop'|'use'|'equip'|'unequip'|'unload', …)` змінює дані сторінки одразу
  (предмет зникає, переїжджає, вдягається), відповідь із помилкою повертає як було; `{ optimistic: false }` — чекати на гру.
  `game.actor.give_money(n)` одразу змінює гроші. Сітка при цьому не чекає: перенесення й викидання видно в тому самому кадрі.
- **Перший кадр із відомого.** Скін — із кешу (`localStorage`) у першому кадрі; інвентар гравця і його стан —
  останні відомі дані, живі приходять на кадр пізніше; вкладки будуються заздалегідь, у вільний час; вітрина між
  відкриттями не вивантажується (Lua ховає вид: `{type:'kit.visible', on}`).
- **Вимірювання.** Кожне повідомлення сторінки несе `ts` (час надсилання, мс епохи); відповідь і поштовх, спричинені ним, несуть його
  назад. `kit.latency()` — за операціями: надсилання → відповідь (`p50/p95`) і відповідь → перший кадр (`paint50/95`); з `-dbg`
  сторінка раз на 5 с надсилає звіт `{type:'kit.lat', ops}`, Lua пише його в журнал рядком `~ webui lat [вид] …`.

## Як будуватиметься вікно гри з кита (порядок роботи)

1. Сторінка: `kit.boot({ page })`, дані — `game.*` (або власні `kit.req` ops у Lua, якщо даних немає в киті),
   розмітка — `ui.window` + `ui.tabs` + панелі; місця для аддонів — `kit.slot`, `kit.hooks.run`.
2. Lua: відкрити вид (`webui.open/hud/focus`), видати дозволи (`webui_kit.allow`), закрити за `close`/`blur`.
   Заміна нативного вікна, пауза, `Register_UI`, режим native/web — шлюз етапу 1a.
3. Попередній перегляд і верстка — у браузері з mock; потім у грі. `?debug=1` — журнал протоколу.

## Обмеження й відкриті питання

- Шрифтів гри в сторінок немає (растрові шрифти `fonts.ltx`); текстури й іконки — через URL рушія (розділ «Рідні текстури»).
- `webui_bridge.on(view, fn)` зберігає **один** обробник на вид: кит слухає спільний колбек `on_webui_message`,
  тому не заважає сторінці та її Lua-скрипту.
- Геймпад: чи працює Gamepad API в off-screen CEF — не перевірено; шлях через `kit.pad` з Lua є в будь-якому разі.
- Анімації вікон і затемнення під модальним діалогом перемальовують велику площу один раз — це прийнятно; постійних
  анімацій на великих площах у киті немає.
