// The showcase of the kit: every component on one page. In the game: webui.open("kit", "kit/showcase.html") (see
// webui_kit.script: the console command / a key opens it); in a browser: serve gamedata\webui\ and open
// /kit/showcase.html (the mock in kit/js/mock.js plays the game). ?theme=pda picks a theme.
import kit, {
	ui, h, signal, effect, computed, game, toast, modal, confirm, prompt, amount, contextMenu, theme, slot, widget,
	hooks, icons3d, fmt, override, extend, bridge, focus,
} from './js/kit.js';
import { names } from './js/registry.js';

await kit.boot({ page: 'kit.showcase' });

const actor = game.actor();

// ------------------------------------------------------------------------------------------------ the HUD widget slot
document.body.append(h('aside', { class: 'sc-hud' }, slot('hud.right', { box: true })));
widget({
	id: 'kit.hud.status', slot: 'hud.right', order: 0,
	create: () => ui.panel({ body: [
		h('div', { class: 'kit-row', style: 'margin-bottom:6px' },
			h('span', { class: 'kit-accent kit-num', style: 'font-size:30px;font-weight:600;letter-spacing:2px', text: actor.time }),
			h('span', { class: 'kit-muted kit-grow kit-ellipsis', style: 'text-align:right', text: actor.level })),
		h('div', { class: 'kit-col', style: 'gap:6px' },
			ui.progress({ label: 'HP', value: actor.hp, auto: true, showValue: true }),
			ui.progress({ label: 'СИЛ', value: actor.stamina, variant: 'info', showValue: true }),
			ui.progress({ label: 'РАД', value: actor.radiation, variant: 'bad', showValue: true })),
		h('div', { class: 'kit-row', style: 'margin-top:8px' },
			h('span', { class: 'kit-muted', text: 'Деньги' }),
			h('span', { class: 'kit-accent kit-grow kit-num', style: 'text-align:right', text: computed(() => fmt.money(actor.money.value)) })),
	] }),
});

// ------------------------------------------------------------------------------------------------------- basics tab
function basics() {
	const name = signal('Меченый');
	const cost = signal(1500);
	const faction = signal('stalker');
	const check = signal(true);
	const tog = signal(false);
	const vol = signal(70);
	const fov = signal(83);
	const prog = signal(0.62);
	return h('div', { class: 'sc-grid2' },
		ui.card({ title: 'Кнопки', body: h('div', { class: 'kit-col' },
			h('div', { class: 'kit-row kit-wrap' },
				ui.button({ label: 'Принять', variant: 'primary', hotkey: 'Enter', onClick: () => toast({ kind: 'good', title: 'Принято', text: 'button({ variant: "primary" })' }) }),
				ui.button({ label: 'Обычная', onClick: () => toast('Обычная кнопка') }),
				ui.button({ label: 'Призрак', variant: 'ghost' })),
			h('div', { class: 'kit-row kit-wrap' },
				ui.button({ label: 'Выбросить', variant: 'danger', onClick: async () => toast((await confirm('Выбросить АК-74?', { danger: true, ok: 'Выбросить' })) ? 'Выброшено' : 'Отмена') }),
				ui.button({ label: 'Мелкая', size: 'sm' }),
				ui.button({ icon: '⚙', tip: 'button({ icon, tip })' }),
				ui.button({ label: 'Выключена', disabled: true })),
			h('div', { class: 'kit-row kit-wrap' },
				ui.button({ label: 'Активная', active: check, onClick: () => { check.value = !check.value; } }),
				h('span', { class: 'kit-muted kit-small', text: 'active: signal — переключается вместе с флажком справа' }))) }),

		ui.card({ title: 'Поля ввода', body: h('div', { class: 'kit-col' },
			ui.field({ label: 'Имя', aside: h('span', { class: 'kit-dim', text: computed(() => `${[...name.value].length} симв.`) }), control: ui.input({ value: name, placeholder: 'Позывной' }) }),
			h('div', { class: 'kit-muted' }, 'Привет, ', h('b', { class: 'kit-accent', text: name }), '!'),
			ui.field({ label: 'Цена', control: ui.input({ type: 'number', value: cost, suffix: 'RU' }), hint: computed(() => `= ${fmt.money(cost.value)}`) }),
			ui.field({ label: 'Заметка', control: ui.textarea({ rows: 2, placeholder: 'Enter — отправить, Shift+Enter — строка', onEnter: (v) => toast({ title: 'Заметка', text: v || '(пусто)' }) }) })) }),

		ui.card({ title: 'Выбор', body: h('div', { class: 'kit-col' },
			ui.field({ label: 'Группировка', control: ui.select({ value: faction, options: [
				{ value: 'stalker', label: 'Одиночки' }, { value: 'dolg', label: 'Долг' }, { value: 'freedom', label: 'Свобода' },
				{ value: 'csky', label: 'Чистое Небо' }, { value: 'ecolog', label: 'Учёные' }, { value: 'monolith', label: 'Монолит', disabled: true }] }) }),
			h('div', { class: 'kit-muted kit-small', text: computed(() => `value: "${faction.value}"`) }),
			h('div', { class: 'kit-row kit-wrap' },
				ui.checkbox({ label: 'Флажок', checked: check }),
				ui.toggle({ label: 'Переключатель', checked: tog }),
				ui.checkbox({ label: 'Нельзя', disabled: true })),
			ui.field({ label: 'Громкость', control: ui.slider({ value: vol, format: (v) => `${v}%` }) }),
			ui.field({ label: 'Поле зрения', control: ui.slider({ min: 55, max: 110, value: fov, format: (v) => `${v}°` }) })) }),

		ui.card({ title: 'Индикаторы', body: h('div', { class: 'kit-col' },
			ui.progress({ label: 'Авто-цвет', value: prog, auto: true, showValue: true }),
			ui.slider({ min: 0, max: 100, value: computed(() => Math.round(prog.value * 100)), onInput: (v) => { prog.value = v / 100; }, format: (v) => `${v}%` }),
			ui.progress({ label: 'Сегменты', value: prog, segments: 10, variant: 'info', thick: true }),
			ui.progress({ label: 'Вес', value: 54, max: 50, over: true, showValue: true, format: (v, m) => `${v}/${m} кг` }),
			h('div', { class: 'kit-row kit-wrap' },
				ui.badge({ text: 'обычный' }), ui.badge({ text: 'NEW', variant: 'accent' }), ui.badge({ text: '+15%', variant: 'good' }),
				ui.badge({ text: 'сломан', variant: 'bad' }), ui.spinner(), h('kbd', { text: 'R' }), h('kbd', { text: 'Esc' })),
			ui.kv({ rows: [['Вес', '3.60 кг'], ['Цена', fmt.money(14500)], ['Магазин', '30 / 30'], ['Состояние', '87%']] }),
			h('div', { class: 'kit-row kit-wrap kit-small kit-muted' },
				ui.key({ bind: 'kUSE' }), ' взять · ', ui.key({ bind: 'kINVENTORY' }), ' ', ui.text({ id: 'st_ui_inventory', fallback: 'инвентарь' }),
				' · ', ui.key({ bind: 'kWPN_RELOAD' }), ' перезарядка')) }));
}

// --------------------------------------------------------------------------------------------------------- list tab
// 3000 rows made here (the virtual list is the point, not the data): the same in a browser and in the game, where no
// inventory is that big. Real sections, so the icons and the tooltips are real.
const LIST_KINDS = [
	['wpn_ak74', 'АК-74', 'weapon', 3.6, 15000, 5, 2], ['wpn_pm', 'ПМ', 'weapon', 0.73, 2400, 2, 1], ['wpn_toz34', 'ТОЗ-34', 'weapon', 3.4, 9000, 6, 1],
	['ammo_5.45x39_fmj', '5.45x39 ПС', 'ammo', 0.36, 380, 1, 1], ['ammo_9x18_fmj', '9x18 ПМ', 'ammo', 0.2, 160, 1, 1], ['ammo_12x70_buck', '12x70 картечь', 'ammo', 0.4, 300, 1, 1],
	['stalker_outfit', 'Куртка сталкера', 'outfit', 5, 12000, 2, 3], ['helm_respirator', 'Респиратор', 'outfit', 0.9, 2400, 2, 2],
	['af_medusa', 'Медуза', 'artefact', 0.5, 4000, 1, 1], ['af_fireball', 'Огненный шар', 'artefact', 0.5, 9000, 1, 1],
	['medkit', 'Аптечка', 'consumable', 0.3, 900, 1, 1], ['bandage', 'Бинт', 'consumable', 0.05, 200, 1, 1], ['bread', 'Хлеб', 'consumable', 0.3, 60, 1, 1],
	['vodka', 'Водка «Казаки»', 'consumable', 0.5, 150, 1, 2], ['antirad', 'Антирад', 'consumable', 0.05, 900, 1, 1],
	['detector_simple', 'Отклик', 'device', 0.4, 1500, 1, 2], ['device_torch', 'Фонарик', 'device', 0.2, 300, 1, 1], ['toolkit_s', 'Набор инструментов', 'misc', 3, 6000, 2, 2],
];
function listRows(n = 3000) {
	let seed = 7;
	const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
	return Array.from({ length: n }, (_, i) => {
		const [sec, name, cat, weight, cost, w, hh] = LIST_KINDS[Math.floor(rnd() * LIST_KINDS.length)];
		return { id: 100000 + i, sec, name: `${name} №${i + 1}`, cat, weight, cost: Math.round(cost * (0.6 + rnd() * 0.8)), w, h: hh,
			cond: cat === 'ammo' ? undefined : Math.round(rnd() * 100) / 100 };
	});
}

function listTab() {
	const rows = listRows();
	const byId = new Map(rows.map((r) => [r.id, r]));
	const q = signal('');
	const cat = signal('all');
	const shown = computed(() => {
		const s = q.value.trim().toLowerCase();
		const c = cat.value;
		return rows.filter((it) => (c === 'all' || it.cat === c) && (!s || it.name.toLowerCase().includes(s) || it.sec.includes(s)));
	});
	const sel = signal(null);
	const details = h('div');
	effect(() => {
		const it = byId.get(sel.value);
		details.replaceChildren(it ? ui.itemTooltip(it) : h('div', { class: 'kit-dim', text: 'Выбери строку: мышь, стрелки, PgUp/PgDn, Home/End; Enter или двойной клик — «использовать».' }));
	});
	const rowsInDom = signal(0);
	const list = ui.list({
		items: shown, value: sel, zebra: true, empty: 'Ничего не найдено',
		render: (it, row) => row.append(
			h('span', { class: `kit-cat-${it.cat}`, style: 'width:8px;height:8px;border-radius:50%;background:var(--kit-c)' }),
			h('span', { class: 'sc-row-name', text: it.name }),
			h('span', { class: 'sc-row-cat', text: kit.categoryName(it.cat) }),
			h('span', { class: 'sc-row-num', text: fmt.kg(it.weight, 2) }),
			h('span', { class: 'sc-row-num', text: fmt.money(it.cost) })),
		onActivate: (it) => toast({ title: 'onActivate', text: it.name }),
		onContext: (it, x, y) => contextMenu({ title: it.name, x, y, items: [{ id: 'info', label: 'Сведения', icon: 'i' }, { id: 'x', label: 'Ничего', disabled: true }] }),
	});
	setInterval(() => { rowsInDom.value = list.querySelectorAll('.kit-list__row:not([hidden])').length; }, 500);
	return h('div', { class: 'sc-list' },
		h('div', { class: 'kit-col kit-grow' },
			h('div', { class: 'kit-row' },
				ui.input({ value: q, placeholder: 'Фильтр по имени или секции…', prefix: '⌕' }),
				ui.select({ value: cat, options: [{ value: 'all', label: 'Все' }, ...['weapon', 'ammo', 'outfit', 'artefact', 'consumable', 'device', 'misc'].map((c) => ({ value: c, label: kit.categoryName(c) }))] }),
				h('span', { class: 'sc-counter', text: computed(() => `${shown.value.length} строк · в DOM ${rowsInDom.value}`) })),
			list),
		h('div', { style: 'width:340px', class: 'kit-panel' }, h('div', { class: 'kit-section-title', text: 'Выбранная строка' }), details));
}

// --------------------------------------------------------------------------------------------------------- grid tab
const SLOTS = [
	{ n: 3, label: 'Оружие', w: 5, h: 2, cats: ['weapon'] },
	{ n: 7, label: 'Броня', w: 2, h: 3, cats: ['outfit'] },
	{ n: 12, label: 'Голова', w: 2, h: 2, cats: ['outfit'] },
	{ n: 9, label: 'Детектор', w: 1, h: 2, cats: ['device'] },
];
function gridTab() {
	const me = game.inventory('actor');
	const box = game.inventory('box');
	const bagItems = computed(() => { me.items.version.value; return me.items.values().filter((it) => !it.slot); });
	const selected = signal(null);
	const done = (r, what) => { if (!r || r.ok === false) { toast({ kind: 'bad', title: what, text: r?.error || 'не вышло' }); return false; } return true; };

	const where = (grid) => (grid.id === 'box' ? 'box' : 'actor');
	const moveTo = (to) => async ({ item, from, to: grid, swap }) => {
		if (from === grid) return true;
		if (where(from) !== to) return done(await game.act('move', item.id, { to }), 'Перенос');
		if (from.id.startsWith('slot') && !grid.id.startsWith('slot')) return done(await game.act('unequip', item.id), 'Снять');
		if (grid.id.startsWith('slot')) return done(await game.act('equip', item.id, { slot: Number(grid.id.slice(4)) }), 'Надеть');
		return true;
	};
	const itemMenu = (item, x, y, grid) => {
		const items = hooks.run('inventory.itemMenu', [
			{ id: 'use', label: 'Использовать', icon: '✚', hotkey: 'E', disabled: item.cat !== 'consumable', onSelect: () => use(item) },
			{ id: 'rotate', label: 'Повернуть', icon: '⟳', hotkey: 'R', disabled: item.w === item.h || grid.id !== 'actor', onSelect: () => grid.rotate(item) },
			{ id: 'unload', label: 'Разрядить', icon: '⏏', disabled: !item.mag || !item.mag.n, onSelect: () => game.act('unload', item.id) },
			{ id: 'info', label: 'Сведения', icon: 'i', onSelect: () => info(item) },
			'-',
			grid.id === 'box'
				? { id: 'take', label: 'Забрать в рюкзак', icon: '⇤', onSelect: () => game.act('move', item.id, { to: 'actor' }) }
				: { id: 'stash', label: 'Положить в тайник', icon: '⇥', onSelect: () => game.act('move', item.id, { to: 'box' }) },
			{ id: 'drop', label: 'Выбросить', icon: '✕', danger: true, onSelect: () => dropItem(item, grid) },
		], { item, grid: grid.id });
		contextMenu({ title: item.name, x, y, items });
	};
	// like the game: no question, gone at once (the grid hides it before Lua answers; a refusal brings it back)
	const dropItem = (item, grid) => {
		const undo = grid.takeOut(item.id);
		return game.act('drop', item.id).then((r) => { if (!done(r, 'Выбросить')) { undo(); return false; } return true; });
	};
	const use = async (item) => { if (item.cat === 'consumable' && done(await game.act('use', item.id), 'Использовать')) toast({ kind: 'good', text: `Использовано: ${item.name}` }); };
	const info = async (item) => {
		const full = await game.item(item.id).catch(() => item);
		modal({ title: full.name, width: 460, body: h('div', { class: 'kit-col' },
			ui.itemTooltip(full),
			full.upgrades?.length ? ui.kv({ rows: full.upgrades.map((u) => ['•', u.name || u]) }) : null),
		buttons: [{ label: 'Закрыть', value: null, variant: 'primary' }] });
	};
	const common = { onUse: use, onSelect: (it) => { selected.value = it; } };

	const bag = ui.itemGrid({ id: 'actor', cols: 10, rows: 7, items: bagItems, layoutKey: 'showcase.actor', accepts: (it, from) => true,
		onMove: moveTo('actor'), onContext: (it, x, y) => itemMenu(it, x, y, bag.kitGrid), onDropOutside: (it) => game.act('drop', it.id).then((r) => done(r, 'Выбросить')), ...common });
	const stash = ui.itemGrid({ id: 'box', cols: 6, rows: 9, items: box.items, layoutKey: 'showcase.box',
		onMove: moveTo('box'), onContext: (it, x, y) => itemMenu(it, x, y, stash.kitGrid), ...common });
	const slots = SLOTS.map((s) => {
		const items = computed(() => { me.items.version.value; return me.items.values().filter((it) => it.slot === s.n); });
		const g = ui.itemGrid({ id: `slot${s.n}`, slot: { label: s.label }, cols: s.w, rows: s.h, items,
			accepts: (it, from) => s.cats.includes(it.cat) && from.id !== 'box',
			onMove: moveTo('actor'), onContext: (it, x, y) => itemMenu(it, x, y, g.kitGrid), ...common });
		return h('div', { class: 'kit-col', style: 'gap:4px' }, h('span', { class: 'kit-section-title', text: s.label }), g);
	});

	const weight = ui.progress({ label: 'Вес', value: me.info.weight, max: me.info.max_weight, over: true, showValue: true, thick: true, format: (v, m) => `${fmt.num(v, 1)} / ${m} кг` });
	const detail = h('div');
	effect(() => { const it = selected.value; detail.replaceChildren(it ? ui.itemTooltip(it) : h('div', { class: 'kit-dim', text: 'Наведи или выбери предмет' })); });
	return h('div', { class: 'sc-inv' },
		h('div', { class: 'kit-col', style: 'min-height:0' }, h('div', { class: 'kit-section-title', text: 'Рюкзак' }), bag),
		h('div', { class: 'sc-equip' }, ...slots),
		h('div', { class: 'kit-col', style: 'min-height:0' }, h('div', { class: 'kit-section-title', text: computed(() => box.info.owner.value?.name || 'Тайник') }), stash),
		h('div', { class: 'kit-col', style: 'flex:1 1 240px;min-width:220px' },
			ui.panel({ body: [weight, h('div', { class: 'kit-row', style: 'margin-top:10px' }, h('span', { class: 'kit-muted', text: 'Деньги' }),
				h('span', { class: 'kit-accent kit-grow kit-num', style: 'text-align:right', text: computed(() => fmt.money(me.info.money.value)) }))] }),
			ui.panel({ title: 'Предмет', body: detail }),
			ui.panel({ title: 'Управление', body: h('div', { class: 'kit-small kit-muted', html:
				'Мышь: тащи, <kbd>R</kbd> — повернуть, ПКМ — меню, двойной клик — использовать, бросить мимо сеток — выбросить.<br>' +
				'Клавиатура/геймпад: стрелки — курсор, <kbd>Enter</kbd>/A — взять и положить, стрелки за край — в соседнюю сетку, <kbd>Esc</kbd>/B — отмена, <kbd>E</kbd>/Y — использовать, меню/X — меню.' }) }),
			h('div', { class: 'kit-row kit-wrap' },
				ui.checkbox({ label: '3D-модели', checked: true, onChange: (v) => { icons3d.enable(v); bag.kitGrid.refresh(); stash.kitGrid.refresh(); } }),
				ui.button({ label: 'Уложить', size: 'sm', onClick: () => bag.kitGrid.arrange() }))));
}

// ------------------------------------------------------------------------------------------------------ overlays tab
function overlaysTab() {
	const area = h('div', { class: 'kit-card', style: 'height:120px;display:flex;align-items:center;justify-content:center', tabindex: 0, 'data-ctx': '' },
		h('span', { class: 'kit-muted', text: 'ПКМ здесь (или клавиша меню / X на геймпаде, когда в фокусе)' }));
	contextMenu.bind(area.parentNode || document.body, '[data-ctx]', () => ({ title: 'Контекстное меню', items: [
		{ id: 'a', label: 'Обычный пункт', icon: '•', onSelect: () => toast('Обычный пункт') },
		{ id: 'b', label: 'С клавишей', icon: '⌘', hotkey: 'Ctrl+B' },
		{ id: 'c', label: 'Отмечен', checked: true },
		{ id: 'd', label: 'Выключен', disabled: true },
		'-',
		{ id: 'e', label: 'Опасный', icon: '✕', danger: true, onSelect: () => toast({ kind: 'bad', text: 'Опасный пункт' }) },
	] }));
	return h('div', { class: 'sc-grid2' },
		ui.card({ title: 'Подсказки', body: h('div', { class: 'kit-row kit-wrap' },
			h('span', { class: 'kit-badge', 'data-tip': 'Простая подсказка: атрибут data-tip', tabindex: 0, text: 'data-tip' }),
			ui.button({ label: 'Подсказка предмета', onClick: (e) => kit.tooltip.show(ui.itemTooltip({ name: 'Медуза', cat: 'artefact', w: 1, h: 1, weight: 0.5, cost: 4000, cond: 0.9 }), e.currentTarget) }),
			ui.button({ label: 'Скрыть', variant: 'ghost', onClick: () => kit.tooltip.hide() })) }),
		ui.card({ title: 'Контекстное меню', body: h('div', { class: 'kit-col' }, area,
			ui.button({ label: 'Меню у кнопки', onClick: async (e) => { const id = await contextMenu({ anchor: e.currentTarget, items: [{ id: 1, label: 'Один' }, { id: 2, label: 'Два' }, { id: 3, label: 'Три' }] }); toast(`Выбрано: ${id ?? 'ничего'}`); } })) }),
		ui.card({ title: 'Диалоги', body: h('div', { class: 'kit-row kit-wrap' },
			ui.button({ label: 'modal', onClick: async () => toast(`modal → ${await modal({ title: 'Выброс', body: 'Скоро выброс! Найдите укрытие.', buttons: [{ label: 'Позже', value: 'later' }, { label: 'Понял', value: 'ok', variant: 'primary' }] })}`) }),
			ui.button({ label: 'confirm', onClick: async () => toast(`confirm → ${await confirm('Продать всё барахло?')}`) }),
			ui.button({ label: 'prompt', onClick: async () => toast(`prompt → ${await prompt('Название метки на карте', { value: 'Тайник у моста' })}`) }),
			ui.button({ label: 'amount', onClick: async () => toast(`amount → ${await amount({ title: 'Переложить патроны', text: '5.45x39 ПС', max: 120, value: 30 })}`) })) }),
		ui.card({ title: 'Уведомления', body: h('div', { class: 'kit-row kit-wrap' },
			ui.button({ label: 'info', onClick: () => toast({ kind: 'info', title: 'КПК', text: 'Новое сообщение от Сидоровича' }) }),
			ui.button({ label: 'good', onClick: () => toast({ kind: 'good', title: 'Задание выполнено', text: '+2500 RU' }) }),
			ui.button({ label: 'warn', onClick: () => toast({ kind: 'warn', title: 'Перегруз', text: 'Вес больше 50 кг' }) }),
			ui.button({ label: 'bad', onClick: () => toast({ kind: 'bad', title: 'Кровотечение', text: 'Используйте бинт' }) }),
			ui.button({ label: 'без таймера', variant: 'ghost', onClick: () => toast({ title: 'Висит до клика', timeout: 0 }) })) }));
}

// --------------------------------------------------------------------------------------------------------- state tab
function stateTab() {
	const N = 300;
	const cells = Array.from({ length: N }, (_, i) => signal(i));
	let mutations = signal(0);
	const board = h('div', { style: 'display:grid;grid-template-columns:repeat(30,1fr);gap:2px;font:10px var(--kit-font-mono)' },
		cells.map((c) => h('div', { class: 'kit-card', style: 'padding:2px;text-align:center', text: c })));
	new MutationObserver((l) => { mutations.value += l.length; }).observe(board, { subtree: true, characterData: true, childList: true });
	const rows = computed(() => Object.entries({ hp: actor.hp.value, stamina: actor.stamina.value, radiation: actor.radiation.value, money: actor.money.value, weight: actor.weight.value, time: actor.time.value })
		.map(([k, v]) => [k, typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v ?? '—')]));
	return h('div', { class: 'sc-grid2' },
		ui.card({ title: 'Сигналы: меняется только то, что изменилось', body: h('div', { class: 'kit-col' },
			h('div', { class: 'kit-row kit-wrap' },
				ui.button({ label: 'Изменить 1 из 300', onClick: () => { const c = cells[Math.floor(Math.random() * N)]; c.value += 1000; } }),
				ui.button({ label: 'Изменить все', onClick: () => kit.batch(() => cells.forEach((c) => { c.value += 1; })) }),
				h('span', { class: 'sc-counter', text: computed(() => `изменений DOM: ${mutations.value}`) })),
			board) }),
		ui.card({ title: 'game.actor() — живые данные из Lua (здесь из mock.js)', body: h('div', { class: 'kit-col' },
			ui.kv({ rows }),
			h('div', { class: 'kit-dim kit-small', text: 'Lua шлёт kit.actor только с изменившимися ключами; страница перерисовывает только связанные узлы.' })) }));
}

// ---------------------------------------------------------------------------------------------- themes / addons tab
function themesTab() {
	const accents = ['#d6aa4c', '#6edc82', '#4fb3b0', '#d0583f', '#9b6bd6', '#e8e2d0'];
	let offTip = null, offWidget = null, offHook = null;
	return h('div', { class: 'sc-grid2' },
		ui.card({ title: 'Тема (kit/themes/*.css)', body: h('div', { class: 'kit-col' },
			h('div', { class: 'kit-row kit-wrap' }, theme.list.map((t) => ui.button({ label: t, size: 'sm', onClick: () => theme.use(t) }))),
			h('div', { class: 'kit-section-title', text: 'theme.set({ "--kit-accent": … })' }),
			h('div', { class: 'kit-row' }, accents.map((c) => h('button', { type: 'button', class: 'sc-swatch', style: { background: c }, title: c, onclick: () => theme.set({ '--kit-accent': c }) })),
				ui.button({ label: 'Сброс', size: 'sm', variant: 'ghost', onClick: () => theme.set({ '--kit-accent': null }) }))) }),
		ui.card({ title: 'Как это делает аддон', body: h('div', { class: 'kit-col' },
			ui.toggle({ label: 'override("itemTooltip") — своя строка в подсказке предмета', onChange: (on) => {
				if (on) offTip = override('itemTooltip', (it, base) => { const el = base(it); if (it.weight) el.append(h('div', { class: 'kit-accent', style: 'margin-top:6px', text: `★ ${fmt.money(Math.round((it.cost || 0) / it.weight))} за кг` })); return el; });
				else offTip?.();
			} }),
			ui.toggle({ label: 'widget({ slot: "hud.right" }) — виджет в HUD', onChange: (on) => {
				if (on) offWidget = widget({ id: 'demo.addon.clock', slot: 'hud.right', order: 10, create: () => ui.panel({ title: 'Виджет аддона', body: h('div', { class: 'kit-row' }, h('span', { text: '☢' }), ui.progress({ value: actor.radiation, variant: 'bad', showValue: true, class: 'kit-grow' })) }) });
				else offWidget?.();
			} }),
			ui.toggle({ label: 'hooks.add("inventory.itemMenu") — пункт в меню предмета', onChange: (on) => {
				if (on) offHook = hooks.add('inventory.itemMenu', (items, ctx) => { items.splice(items.length - 2, 0, { id: 'addon', label: 'Пункт аддона', icon: '★', onSelect: () => toast(`аддон: ${ctx.item.name}`) }); });
				else offHook?.();
			} }),
			h('div', { class: 'kit-dim kit-small', text: 'Наведи на предмет во вкладке «Сетка» или открой его меню.' })) }),
		ui.card({ title: 'Реестр компонентов (ui.<имя>, override / extend)', body: h('div', { class: 'kit-mono kit-small kit-muted', style: 'white-space:normal', text: names().join(', ') }) }),
		ui.card({ title: 'Аддоны WebUI', body: h('div', { class: 'kit-col' },
			h('div', { class: 'kit-dim kit-small', style: 'white-space:normal', text: 'Включить и выключить аддоны, их опасные права (спрашивать / разрешено / запрещено). Также из главного меню: кнопка «Аддоны WebUI».' }),
			ui.button({ label: 'Менеджер аддонов', variant: 'primary', onClick: () => {
				if (bridge.inGame) bridge.send('open_addons'); else location.href = 'pages/addons.html';
			} })) }),
		ui.card({ title: 'Окна аддонов', body: (() => {
			const box = h('div', { class: 'kit-col' }, ui.spinner());
			bridge.request('windows').then((list) => {
				const l = Array.isArray(list) ? list : [];
				box.replaceChildren(...(l.length ? l.map((w) => h('div', { class: 'kit-row' },
					h('div', { class: 'kit-grow' }, h('div', { text: w.addon || w.id }), h('div', { class: 'kit-dim kit-small kit-mono', text: w.id })),
					ui.button({ label: 'Открыть', size: 'sm', onClick: () => {
						if (bridge.inGame) bridge.send('open_window', { id: w.id }); else location.href = `/${w.page}`;
					} }))) : [h('div', { class: 'kit-dim', text: 'Нет окон аддонов (gamedata\\webui\\addons\\*\\addon.ltx, [windows])' })]));
			}).catch(() => box.replaceChildren(h('div', { class: 'kit-dim', text: 'Нет ответа игры' })));
			return box;
		})() }),
		ui.card({ title: 'Мост', body: ui.kv({ rows: [['window.webui', bridge.inGame ? 'есть (игра)' : 'нет (браузер, mock.js)'], ['Слоты', () => kit.slots.names().join(', ')], ['Страница', kit.page.id]].map(([k, v]) => [k, typeof v === 'function' ? v() : v]) }) }));
}

// ----------------------------------------------------------------------------------------------------- the window
const tabs = ui.tabs({
	fill: true, hint: 'LB / RB',
	items: [
		{ id: 'basics', label: 'Основы', content: basics },
		{ id: 'list', label: 'Список', badge: '3000', content: listTab },
		{ id: 'grid', label: 'Сетка', content: gridTab },
		{ id: 'overlays', label: 'Оверлеи', content: overlaysTab },
		{ id: 'state', label: 'Состояние', content: stateTab },
		{ id: 'themes', label: 'Темы и аддоны', content: themesTab },
	],
	value: kit.page.params.tab || 'basics',
});
const win = ui.window({
	title: 'WEBUI KIT', sub: 'витрина компонентов', icon: '◆', class: 'sc-win',
	tools: [ui.badge({ text: bridge.inGame ? 'в игре' : 'браузер', variant: bridge.inGame ? 'good' : undefined })],
	body: tabs,
	onClose: () => {
		if (bridge.inGame) { bridge.send('close'); return false; }
		toast({ kind: 'info', text: 'В игре ✕ / Esc закрыли бы вид (webui.close)' });
		return false;
	},
});
document.body.append(win);
focus.focusFirst(win);
