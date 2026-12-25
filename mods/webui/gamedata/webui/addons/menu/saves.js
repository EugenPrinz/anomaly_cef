// Load / save (windows "load" and "save"): the saves of $game_saves$ with their thumbnails, the level, the game time, the health
// and the character; search, sort, filter by kind; delete with a question; load and save through the game's own code
// (scripts/webui_menu_saves.script). Lua opens it with { type: 'menu.open', mode: 'load' | 'save' }.
import kit, { h, signal, computed, effect, ui } from '/kit/js/kit.js';
import { t, call, mock, menuBackground, menuState, loadState, onOpen, thumbUrl, keyName, ready, shown as markShown } from './common.js';

await kit.boot({ page: 'menu.saves', mock });
await loadState(); // the language: the texts below are made once

const mode = signal('load');
const saves = signal([]);        // { name, date, order, kind, character, thumb, info? }
const info = new Map();          // name -> { valid, level, time, health } (asked for in batches)
const infoTick = signal(0);
const q = signal('');
const sort = signal('date');
const kind = signal('all');
const sel = signal(null);        // the selected name
const newName = signal('');
let busy = false;

const bg = h('div', { class: 'mm-bg' });
menuBackground(bg);

const shown = computed(() => {
	infoTick.value;
	const needle = q.value.trim().toLowerCase();
	let a = saves.value.filter((s) => kind.value === 'all' || s.kind === kind.value);
	if (needle) a = a.filter((s) => `${s.name} ${info.get(s.name)?.level || ''} ${s.character}`.toLowerCase().includes(needle));
	const by = sort.value;
	a = a.slice().sort((x, y) => (by === 'old' ? y.order - x.order
		: by === 'name' ? x.name.localeCompare(y.name)
		: by === 'level' ? String(info.get(x.name)?.level || '~').localeCompare(String(info.get(y.name)?.level || '~')) || x.order - y.order
		: x.order - y.order));
	return a;
});

function thumb(s, cls) {
	const img = h('img', { class: cls, alt: '' });
	if (s && s.thumb) {
		img.onerror = () => { img.removeAttribute('src'); img.classList.add('sv-none'); };
		img.src = thumbUrl(s.name, s.date);
	} else img.classList.add('sv-none');
	return img;
}

const KIND = { quick: 'quick', auto: 'auto', hard: 'hard' };
const list = ui.list({
	class: 'sv-list', items: shown, rowHeight: 76, key: (s) => s.name, value: sel, zebra: true,
	empty: computed(() => (saves.value.length ? t('nothing_found') : t('no_saves'))),
	render: (s, row) => {
		const i = info.get(s.name);
		row.replaceChildren(h('div', { class: 'sv-row' },
			thumb(s, 'sv-thumb'),
			h('div', { class: 'sv-row__main' },
				h('div', { class: 'sv-row__name', title: s.name }, KIND[s.kind] && h('span', { class: `sv-kind sv-kind--${s.kind}`, text: t(s.kind) }), s.name),
				h('div', { class: ['sv-row__sub', i && !i.valid && 'sv-bad'], text: i ? (i.valid ? `${i.level} · ${i.time}` : t('invalid')) : t('reading') })),
			h('div', { class: 'sv-row__date', text: s.date })));
	},
	onSelect: (s) => { sel.value = s.name; if (mode.peek() === 'save') newName.value = s.name; },
	onActivate: (s) => { sel.value = s.name; primary(); },
});

// the details of the selected one
const big = h('div');
const details = h('div', { class: 'kit-col' });
effect(() => {
	infoTick.value;
	const name = sel.value;
	const s = saves.value.find((x) => x.name === name);
	big.replaceChildren(thumb(s, 'sv-big'));
	if (!s) { details.replaceChildren(); return; }
	const i = info.get(name);
	details.replaceChildren(
		h('div', { class: 'sv-title', text: s.name }),
		i && !i.valid ? h('div', { class: 'sv-bad', text: t('invalid') }) : ui.kv({ rows: [
			[t('level'), i?.level ?? '…'], [t('game_time'), i?.time ?? '…'], [t('health'), i ? `${i.health}%` : '…'],
			[t('date'), s.date], [t('character'), s.character || '—'], [t('kind'), t(s.kind)],
		] }));
});

const search = ui.input({ value: q, placeholder: t('search'), class: 'mm-grow' });
const sortSel = ui.select({ value: sort, options: [
	{ value: 'date', label: t('sort_date') }, { value: 'old', label: t('sort_old') }, { value: 'name', label: t('sort_name') }, { value: 'level', label: t('sort_level') },
] });
const kinds = h('div', { class: 'mm-seg' }, ['all', 'manual', 'quick', 'auto', 'hard'].map((k) =>
	ui.button({ label: t(k), size: 'sm', active: computed(() => kind.value === k), onClick: () => { kind.value = k; } })));
const count = h('span', { class: 'mm-hint', text: computed(() => t('count', shown.value.length, saves.value.length)) });

const nameRow = h('div', { class: 'kit-col' }, h('div', { class: 'mm-hint', text: t('name') }),
	ui.input({ value: newName, maxLength: 120, onEnter: () => primary() }));
const btnPrimary = ui.button({ label: computed(() => (mode.value === 'save' ? t('save') : t('load'))), variant: 'primary', onClick: () => primary() });
const btnDel = ui.button({ label: t('del'), variant: 'danger', disabled: computed(() => !sel.value), onClick: () => del() });
const btnBack = ui.button({ label: t('back'), onClick: () => closeWin() });
const quickInfo = h('div', { class: 'mm-hint' });
const hint = h('div', { class: 'mm-hint', text: computed(() => (mode.value === 'save' ? t('hint_save') : t('hint_load'))) });

const win = ui.window({
	title: computed(() => (mode.value === 'save' ? t('save_title') : t('load_title'))),
	center: true, width: 1640, height: 900, keep: true,
	onClose: () => { closeWin(); return false; },
	body: h('div', { class: 'sv-body' },
		h('div', { class: 'sv-left' }, h('div', { class: 'mm-row' }, search, sortSel), h('div', { class: 'mm-row' }, kinds, h('span', { class: 'mm-grow' }), count), list),
		h('div', { class: 'sv-right' }, big, details, nameRow, h('div', { class: 'sv-actions' }, btnDel, btnPrimary), quickInfo)),
	footer: [hint, h('span', { class: 'mm-grow' }), btnBack],
});
document.body.append(bg, win);
ready();
effect(() => { nameRow.hidden = mode.value !== 'save'; });
effect(() => {
	const s = menuState.value;
	quickInfo.textContent = s?.keys ? t('quick_info', keyName(s.keys.quick_save), keyName(s.keys.quick_load)) : '';
});

function closeWin() { call('menu.close').catch(() => kit.bridge.close()); }

const ILLEGAL = /[\/\\.%?*:|"<>]/;
async function primary() {
	if (busy) return;
	if (mode.peek() === 'save') return save();
	const name = sel.peek();
	if (!name) return;
	const i = info.get(name);
	if (i && !i.valid) { kit.toast({ kind: 'bad', text: t('invalid') }); return; }
	const s = menuState.peek();
	if (s?.in_level && s.alive && !(await kit.confirm(t('load_q'), { title: t('load_t'), ok: t('yes'), cancel: t('no') }))) return;
	busy = true;
	try { await call('saves.load', { name }); }
	catch (e) { kit.toast({ kind: 'bad', text: t('error', e.message) }); }
	finally { busy = false; }
}

async function save(overwrite = false) {
	const name = newName.peek().trim();
	if (!name) { kit.toast({ kind: 'warn', text: t('empty_name') }); return; }
	if (ILLEGAL.test(name)) { kit.toast({ kind: 'warn', text: t('illegal') }); return; }
	busy = true;
	try {
		const r = await call('saves.save', { name, overwrite });
		if (r?.exists) {
			busy = false;
			if (await kit.confirm(t('overwrite_q', name), { title: t('overwrite_t'), ok: t('yes'), cancel: t('no'), danger: true })) return save(true);
			return;
		}
		// Lua hides the pages for the screenshot of the save and then closes this window
	} catch (e) {
		kit.toast({ kind: 'bad', text: e.message === 'refused' ? t('refused') : t('error', e.message) });
	} finally { busy = false; }
}

async function del() {
	const name = sel.peek();
	if (!name || busy) return;
	if (!(await kit.confirm(t('del_q', name), { title: t('del_t'), ok: t('del'), cancel: t('cancel'), danger: true }))) return;
	try {
		await call('saves.delete', { name });
		const i = shown.peek().findIndex((s) => s.name === name);
		saves.value = saves.peek().filter((s) => s.name !== name);
		const next = shown.peek()[Math.min(i, shown.peek().length - 1)];
		sel.value = next ? next.name : null;
	} catch (e) { kit.toast({ kind: 'bad', text: t('error', e.message) }); }
}

// the headers of the saves, 4 a call (each answer fills its rows at once), the visible ones (and the selected) first
const BATCH = 4;
let infoRun = 0;
async function readInfo() {
	const run = ++infoRun;
	const order = () => {
		const vis = shown.peek().map((s) => s.name);
		return [sel.peek(), ...vis, ...saves.peek().map((s) => s.name)].filter((n, i, a) => n && !info.has(n) && a.indexOf(n) === i);
	};
	for (let names = order(); names.length && run === infoRun; names = order()) {
		try {
			const r = await call('saves.info', { names: names.slice(0, BATCH) }, 20000);
			const dates = new Map(saves.peek().map((s) => [s.name, s.date]));
			for (const n of names.slice(0, BATCH)) info.set(n, { ...(r?.[n] || { valid: false }), date: dates.get(n) });
		} catch (e) { console.error('saves.info', e); return; }
		infoTick.value++;
		list.kitRefresh?.();
	}
}

// preloaded hidden: the list and the headers are read right away, so the window opens with them
let opened = false;
(async () => {
	try {
		const r = await call('saves.list');
		if (opened || !Array.isArray(r?.saves)) return;
		saves.value = r.saves;
		readInfo();
	} catch { /* open() asks again */ }
})();

async function open(m) {
	opened = true;
	mode.value = m === 'save' ? 'save' : 'load';
	q.value = '';
	kind.value = 'all';
	const t0 = performance.now();
	try {
		const r = await call('saves.list');
		const now = Array.isArray(r?.saves) ? r.saves : [];
		if (JSON.stringify(now) !== JSON.stringify(saves.peek())) saves.value = now; // the same: the rows stay as they are
	} catch (e) { saves.value = []; kit.toast({ kind: 'bad', text: t('error', e.message) }); }
	// the headers read before stay while the file did not change (its date)
	const dates = new Map(saves.peek().map((s) => [s.name, s.date]));
	for (const [n, i] of info) if (dates.get(n) !== i.date) info.delete(n);
	infoTick.value++;
	markShown({ data_ms: Math.round(performance.now() - t0) });
	sel.value = saves.peek()[0]?.name ?? null;
	if (mode.peek() === 'save') {
		try { newName.value = (await call('saves.default_name'))?.name || ''; } catch { newName.value = ''; }
		requestAnimationFrame(() => nameRow.querySelector('input')?.focus());
	} else requestAnimationFrame(() => list.focus());
	readInfo();
}

onOpen((m) => open(m.mode));
// Esc: the kit closes the window (its onClose asks Lua to close the view)
document.addEventListener('keydown', (e) => {
	if (e.defaultPrevented || e.target.closest?.('input, textarea')) return;
	if (e.key === 'Delete') { e.preventDefault(); del(); }
});
