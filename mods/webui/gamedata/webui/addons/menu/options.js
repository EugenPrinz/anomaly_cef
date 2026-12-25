// The options of the game (window "options"): the tree of ui_options with every tab mods add (Modded Exes, the
// helicopter, WebUI...), the values read and applied by the game's own options code (scripts/webui_menu_options.script:
// a UIOptions made but never shown - CacheValue + On_Accept), like the native window: changes wait (orange), Apply
// applies them all, Reset drops the changes of the page, Defaults / presets fill the page, Cancel asks when something
// waits. Controls -> Key bindings: click a key, press a key or a mouse button (Esc cancels).
import kit, { h, signal, computed, effect, ui } from '/kit/js/kit.js';
import { t, call, mock, menuBackground, loadState, onOpen, keyName, ready, shown } from './common.js';
import { keyOfCode, keyOfMouse } from './keys.js';

await kit.boot({ page: 'menu.options', mock });
await loadState(); // the language: the texts below are made once

let tree = { tabs: [] };
const path = signal([]);           // the ids of the nodes chosen, from the top
const pending = new Map();         // option id -> value
const keyPending = new Map();      // "<action>:<slot>" -> key name ('' = none)
let keysReset = false;
let keys = null;                   // { groups }
let keysOld = false;               // of the last time the window was open: shown at once, asked again
const dirty = signal(0);           // bumps on every pending change
const query = signal('');
let capture = null;                // { action, slot, el }
let busy = false;

const bg = h('div', { class: 'mm-bg' });
menuBackground(bg);

const nav = h('div', { class: 'op-nav' });
const subtabs = h('div', { class: 'kit-col', style: 'gap:6px' });
const presetBox = h('div', { class: 'mm-row' });
const rowsEl = h('div', { class: 'op-rows', tabindex: -1 });
const infoEl = h('div', { class: 'op-info' });
const pendingEl = h('span', { class: 'op-pending' });
const search = ui.input({ value: query, placeholder: t('search_opt'), class: 'mm-grow' });

const win = ui.window({
	title: t('options'), center: true, width: 1700, height: 940, keep: true,
	onClose: () => { cancel(); return false; },
	body: h('div', { class: 'op-body' }, nav,
		h('div', { class: 'op-main' }, h('div', { class: 'mm-row' }, search), subtabs, presetBox, rowsEl, infoEl)),
	footer: h('div', { class: 'op-foot mm-grow' }, pendingEl, h('span', { class: 'mm-grow' }),
		ui.button({ label: t('defaults'), onClick: () => defaults() }),
		ui.button({ label: t('reset'), onClick: () => resetPage() }),
		ui.button({ label: t('cancel'), onClick: () => cancel() }),
		ui.button({ label: t('apply'), variant: 'primary', onClick: () => apply() })),
});
document.body.append(bg, win);
ready();

const changes = () => pending.size + keyPending.size + (keysReset ? 1 : 0);
effect(() => { dirty.value; const n = changes(); pendingEl.textContent = n ? t('pending', n) : ''; });

// --- the tree --------------------------------------------------------------------------------------------------------

function nodeAt(p) {
	let list = tree.tabs, node = null;
	for (const id of p) {
		node = (list || []).find((n) => n.id === id);
		if (!node) return null;
		list = node.kids;
	}
	return node;
}
// the path down to a page (the first kid at each level, as the native tree opens)
function deepen(p) {
	const out = p.slice();
	let node = nodeAt(out);
	while (node && node.kids && node.kids.length) { out.push(node.kids[0].id); node = node.kids[0]; }
	return out;
}
function leaves(list = tree.tabs, trail = []) {
	const out = [];
	for (const n of list || []) {
		if (n.rows) out.push({ node: n, trail: [...trail, n.label] });
		if (n.kids) out.push(...leaves(n.kids, [...trail, n.label]));
	}
	return out;
}

effect(() => {
	const p = path.value;
	nav.replaceChildren(...tree.tabs.map((n) => ui.button({ label: n.label, variant: 'ghost', active: p[0] === n.id, onClick: () => { query.value = ''; path.value = deepen([n.id]); } })));
	subtabs.replaceChildren();
	let list = nodeAt(p.slice(0, 1))?.kids;
	for (let lvl = 1; list && list.length; lvl++) {
		const here = p[lvl];
		subtabs.append(h('div', { class: 'op-subtabs' }, list.map((n) => ui.button({
			label: n.label, size: 'sm', active: here === n.id, onClick: () => { query.value = ''; path.value = deepen([...p.slice(0, lvl), n.id]); },
		}))));
		list = list.find((n) => n.id === here)?.kids;
	}
	if (!query.peek()) renderPage();
});
effect(() => { query.value; renderPage(); });

// --- rows --------------------------------------------------------------------------------------------------------------

const valueOf = (r) => (pending.has(r.id) ? pending.get(r.id) : r.value);
const decimals = (s) => { const m = String(s ?? 1).split('.')[1]; return m ? m.length : 0; };

function setPending(r, v, rowEl) {
	if (v === r.value || (typeof v === 'number' && typeof r.value === 'number' && Math.abs(v - r.value) < 1e-9)) pending.delete(r.id);
	else pending.set(r.id, v);
	rowEl?.classList.toggle('op-row--pending', pending.has(r.id));
	dirty.value++;
}

function showInfo(r) {
	const marks = [r.restart && t('restart_mark'), r.vid && t('vid_mark')].filter(Boolean).join(' · ');
	infoEl.textContent = [r.desc ? kit.gameTextPlain(r.desc) : '', marks && `(${marks})`].filter(Boolean).join('\n');
}

function control(r, rowEl) {
	const v = valueOf(r);
	switch (r.type) {
		case 'check': return ui.toggle({ checked: !!v, onChange: (x) => setPending(r, x, rowEl) });
		case 'list': return ui.select({ value: v, options: (r.content || []).map((c) => ({ value: c.value, label: kit.gameTextPlain(c.label) })), onChange: (x) => setPending(r, x, rowEl) });
		case 'radio_h': case 'radio_v': {
			const cur = signal(v);
			return h('div', { class: 'mm-seg', style: r.type === 'radio_v' ? 'flex-direction:column;align-items:stretch' : '' }, (r.content || []).map((c) => ui.button({
				label: kit.gameTextPlain(c.label), size: 'sm', active: computed(() => cur.value === c.value),
				onClick: () => { cur.value = c.value; setPending(r, c.value, rowEl); },
			})));
		}
		case 'track': {
			const d = Math.max(decimals(r.step), r.prec != null ? Math.min(r.prec, 4) : 0);
			return h('div', { class: 'op-slider' }, ui.slider({
				min: r.min, max: r.max, step: r.step || 1, value: typeof v === 'number' ? v : r.min, showValue: !r.no_str,
				format: (x) => Number(x).toFixed(d),
				onInput: (x) => setPending(r, Number(Number(x).toFixed(d)), rowEl),
			}));
		}
		case 'input': return ui.input({ value: v ?? '', onChange: (x) => {
			let val = x;
			if (r.val === 2) { val = Number(x); if (!Number.isFinite(val)) return; if (r.min != null) val = Math.max(r.min, val); if (r.max != null) val = Math.min(r.max, val); }
			setPending(r, val, rowEl);
		} });
		case 'button': return ui.button({ label: r.native_only ? t('native_only') : '…', disabled: !!r.native_only, onClick: () => press(r) });
		default: return h('span');
	}
}

const slides = new Map();
function rowEl(r, trail) {
	switch (r.type) {
		case 'line': return h('hr', { class: 'op-line' });
		case 'title': return h('div', { class: 'op-title', text: kit.gameTextPlain(r.text || '') });
		case 'desc': return h('div', { class: 'op-desc', text: kit.gameTextPlain(r.text || '') });
		case 'image': return null;
		case 'slide': {
			// the same element each time the page is drawn: a picture asked again came some frames later
			const key = `${r.image || ''}|${r.text || ''}`;
			if (slides.has(key)) return slides.get(key);
			const el = h('div', { class: 'op-slide' }, h('span', { text: kit.gameTextPlain(r.text || '') }));
			slides.set(key, el);
			if (r.image) {
				const id = String(r.image);
				const img = new Image();
				img.onload = () => { el.style.backgroundImage = `url("${img.src}")`; };
				img.onerror = () => { if (!img.dataset.second) { img.dataset.second = '1'; img.src = `/tex/${id.replace(/\\/g, '/')}.png`; } };
				img.src = `/tex-region/${encodeURIComponent(id)}.png`;
			}
			return el;
		}
	}
	const el = h('div', { class: ['op-row', pending.has(r.id) && 'op-row--pending'] });
	el.append(h('div', { class: 'op-row__label' }, kit.gameTextPlain(r.label || r.id), trail && h('small', { text: trail })), control(r, el));
	el.addEventListener('mouseenter', () => showInfo(r));
	el.addEventListener('focusin', () => showInfo(r));
	return el;
}

function renderPage() {
	infoEl.textContent = '';
	presetBox.replaceChildren();
	const needle = query.peek().trim().toLowerCase();
	if (needle) {
		const out = [];
		for (const { node, trail } of leaves()) {
			for (const r of node.rows) {
				if (r.label && kit.gameTextPlain(r.label).toLowerCase().includes(needle)) out.push(rowEl(r, trail.join(' / ')));
			}
		}
		rowsEl.replaceChildren(...(out.length ? out : [h('div', { class: 'op-hidden', text: t('nothing_found') })]));
		return;
	}
	const node = nodeAt(path.peek());
	if (!node) { rowsEl.replaceChildren(); return; }
	if (node.keybinds) return renderKeys();
	if (node.hidden_text != null) { rowsEl.replaceChildren(h('div', { class: 'op-hidden', text: kit.gameTextPlain(node.hidden_text) })); return; }
	if (node.presets && node.presets.length) {
		presetBox.append(h('span', { class: 'mm-hint', text: t('preset') }), ui.select({
			placeholder: '—', options: node.presets.map((p) => ({ value: p.id, label: kit.gameTextPlain(p.label) })),
			onChange: (id) => preset(node, id),
		}));
	}
	rowsEl.replaceChildren(...(node.rows || []).map((r) => rowEl(r)).filter(Boolean));
}

// --- key bindings -------------------------------------------------------------------------------------------------------

const effKey = (a, slot) => { const k = `${a.id}:${slot}`; return keyPending.has(k) ? keyPending.get(k) : (a.keys?.[slot] || ''); };

function conflicts(key, self) {
	if (!key || !keys) return [];
	const out = [];
	for (const g of keys.groups) for (const a of g.actions) for (const s of [0, 1]) {
		if (`${a.id}:${s}` !== self && effKey(a, s) === key) out.push(kit.gameTextPlain(a.label));
	}
	return out;
}

async function renderKeys() {
	if (!keys || keysOld) {
		if (!keys) rowsEl.replaceChildren(h('div', { class: 'op-hidden', text: t('loading') }));
		else { keysOld = false; drawKeys(); }
		const was = JSON.stringify(keys);
		const here = () => !!nodeAt(path.peek())?.keybinds && !query.peek().trim(); // another page may be open by now
		try {
			const k = await call('options.keys');
			k.groups = arr(k.groups).map((g) => ({ ...g, actions: arr(g.actions).map((a) => ({ ...a, keys: arr(a.keys) })) }));
			keys = k;
			keysOld = false;
		} catch (e) { if (here()) rowsEl.replaceChildren(h('div', { class: 'op-hidden', text: t('error', e.message) })); return; }
		if (!here() || capture || JSON.stringify(keys) === was) return;
	}
	drawKeys();
}

function drawKeys() {
	const out = [h('div', { class: 'kb-row mm-hint' }, h('span'), h('span', { text: t('primary') }), h('span', { text: t('secondary') }))];
	for (const g of keys.groups) {
		out.push(h('div', { class: 'kb-group', text: kit.gameTextPlain(g.label) }));
		for (const a of g.actions) {
			out.push(h('div', { class: 'kb-row' }, h('span', { class: 'op-row__label', text: kit.gameTextPlain(a.label) }), keyCell(a, 0), keyCell(a, 1)));
		}
	}
	rowsEl.replaceChildren(...out);
}

function keyCell(a, slot) {
	const id = `${a.id}:${slot}`;
	const key = effKey(a, slot);
	const clash = conflicts(key, id);
	const btn = ui.button({ label: key ? keyName(key) : t('key_none'), onClick: () => startCapture(a, slot, cell) });
	const cell = h('div', { class: ['kb-cell', keyPending.has(id) && 'kb-cell--pending', clash.length && 'kb-cell--conflict'], title: clash.length ? t('conflict', clash.join(', ')) : '' },
		btn, ui.button({ label: '✕', size: 'sm', variant: 'ghost', title: t('key_clear'), disabled: !key, onClick: () => setKey(a, slot, '') }));
	return cell;
}

function setKey(a, slot, key) {
	const id = `${a.id}:${slot}`;
	if (key === (a.keys?.[slot] || '')) keyPending.delete(id); else keyPending.set(id, key);
	dirty.value++;
	renderKeys();
}

function startCapture(a, slot, cell) {
	stopCapture();
	capture = { a, slot, cell };
	cell.classList.add('kb-capture');
	cell.querySelector('.kit-btn__label').textContent = t('press_key');
}
function stopCapture() {
	if (!capture) return;
	capture.cell.classList.remove('kb-capture');
	capture = null;
}
window.addEventListener('keydown', (e) => {
	if (!capture) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	const c = capture;
	if (e.code === 'Escape') { stopCapture(); renderKeys(); return; }
	const k = keyOfCode(e.code);
	stopCapture();
	if (k) setKey(c.a, c.slot, k); else renderKeys();
}, true);
window.addEventListener('mousedown', (e) => {
	if (!capture) return;
	const k = keyOfMouse(e.button);
	if (!k) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	const c = capture;
	stopCapture();
	setKey(c.a, c.slot, k);
}, true);

// --- the buttons -----------------------------------------------------------------------------------------------------

async function defaults() {
	const node = nodeAt(path.peek());
	if (!node || query.peek()) return;
	if (node.keybinds) {
		if (!(await kit.confirm(t('keys_default_q'), { title: t('defaults'), ok: t('yes'), cancel: t('no') }))) return;
		try {
			const d = await call('options.keys_default');
			keyPending.clear();
			keysReset = true;
			// the defaults as pending keys: what default_controls gives (it runs first on Apply)
			for (const g of arr(d.groups)) for (const a of arr(g.actions)) {
				a.keys = arr(a.keys);
				const cur = keys?.groups.flatMap((x) => x.actions).find((x) => x.id === a.id);
				if (cur) for (const s of [0, 1]) if ((a.keys[s] || '') !== (cur.keys[s] || '')) keyPending.set(`${a.id}:${s}`, a.keys[s] || '');
			}
			dirty.value++;
			renderKeys();
		} catch (e) { kit.toast({ kind: 'bad', text: t('error', e.message) }); }
		return;
	}
	try {
		const d = await call('options.defaults', { path: node.path });
		for (const r of node.rows || []) if (r.id in d) setPending(r, d[r.id]);
		renderPage();
	} catch (e) { kit.toast({ kind: 'bad', text: t('error', e.message) }); }
}

async function preset(node, id) {
	try {
		const d = await call('options.preset', { path: node.path, preset: id });
		for (const { node: n } of leaves()) for (const r of n.rows || []) if (d && r.id in d) setPending(r, d[r.id]);
		renderPage();
	} catch (e) { kit.toast({ kind: 'bad', text: t('error', e.message) }); }
}

function resetPage() {
	const node = nodeAt(path.peek());
	if (!node) return;
	if (node.keybinds) { keyPending.clear(); keysReset = false; dirty.value++; renderKeys(); return; }
	for (const r of node.rows || []) pending.delete(r.id);
	dirty.value++;
	renderPage();
}

async function press(r) {
	try { await call('options.press', { id: r.id }); } catch (e) { kit.toast({ kind: 'bad', text: t('error', e.message) }); }
}

function close() { call('menu.close').catch(() => kit.bridge.close()); }

async function cancel() {
	if (capture) { stopCapture(); renderKeys(); return; }
	if (changes() && !(await kit.confirm(t('discard_q'), { title: t('discard_t'), ok: t('yes'), cancel: t('no') }))) return;
	close();
}

async function apply() {
	if (busy) return;
	if (!changes()) { close(); return; }
	busy = true;
	let restart = false, vid = false;
	try {
		if (keysReset || keyPending.size) {
			const binds = [...keyPending].map(([k, key]) => { const [action, slot] = k.split(':'); return { action, slot: Number(slot), key }; });
			await call('options.keys_apply', { binds, reset: keysReset });
		}
		if (pending.size) {
			const r = await call('options.apply', { changes: Object.fromEntries(pending) }, 20000);
			restart = !!r?.restart;
			vid = !!r?.vid_restart;
			if (r?.refused?.length) console.warn('options refused', r.refused);
			// the kept tree shows the new values at the next open, before the fresh one comes
			const refused = new Set(arr(r?.refused));
			for (const { node } of leaves()) for (const row of node.rows || []) if (pending.has(row.id) && !refused.has(row.id)) row.value = pending.get(row.id);
		}
	} catch (e) {
		busy = false;
		kit.toast({ kind: 'bad', text: t('error', e.message) });
		return;
	}
	busy = false;
	pending.clear();
	keyPending.clear();
	keysReset = false;
	dirty.value++;
	if (restart) await kit.modal({ title: t('restart_t'), body: t('restart_q'), buttons: [{ label: t('ok'), value: true, variant: 'primary' }] });
	else kit.toast({ kind: 'good', text: vid ? t('vid_restart') : t('applied') });
	close();
}

// --- open -------------------------------------------------------------------------------------------------------------

// Lua sends an empty table as {}: the lists of the tree are arrays here
const arr = (v) => (Array.isArray(v) ? v : []);
function normalize(n) {
	if (n.kids !== undefined) n.kids = arr(n.kids).map(normalize);
	if (n.rows !== undefined) n.rows = arr(n.rows).map((r) => { if (r.content !== undefined) r.content = arr(r.content); return r; });
	if (n.presets !== undefined) n.presets = arr(n.presets);
	return n;
}

// the tree: asked once while the page is preloaded (hidden), shown from that copy at once on open, then asked again
// in the background (a value may have changed from the console) and the page redrawn with the fresh values
let treeLoad = null;
let treeMs = 0;
let treeText = '';                 // the tree as it came: the same again - nothing to draw
let treeChanged = false;
function loadTree() {
	if (treeLoad) return treeLoad;
	const t0 = performance.now();
	treeLoad = call('options.tree', {}, 20000).then((r) => {
		const text = JSON.stringify(r?.tabs ?? []);
		treeChanged = text !== treeText;
		treeMs = Math.round(performance.now() - t0);
		if (!treeChanged) return;
		treeText = text;
		tree = r || { tabs: [] };
		tree.tabs = arr(tree.tabs).map(normalize);
		console.log(`options tree: ${treeMs} ms (Lua ${tree.lua_ms ?? '?'} ms)`);
	}).catch((e) => {
		if (!tree.tabs.length) rowsEl.replaceChildren(h('div', { class: 'op-hidden', text: t('error', e.message) }));
	}).finally(() => { treeLoad = null; });
	return treeLoad;
}
function showTree() {
	const keep = path.peek();
	path.value = nodeAt(keep) ? keep.slice() : deepen(tree.tabs[0] ? [tree.tabs[0].id] : []);
}

async function open() {
	pending.clear();
	keyPending.clear();
	keysReset = false;
	keysOld = true;
	query.value = '';
	dirty.value++;
	if (tree.tabs.length) {
		showTree(); // the copy of the preload: at once
		shown({ data_ms: 0 });
		requestAnimationFrame(() => nav.querySelector('.kit-btn--active')?.focus());
		await loadTree();
		if (!treeChanged) return;
		showTree();
		if (!query.peek()) renderPage();
		return;
	}
	rowsEl.replaceChildren(h('div', { class: 'op-hidden', text: t('loading') }));
	await loadTree();
	showTree();
	shown({ data_ms: treeMs });
	requestAnimationFrame(() => nav.querySelector('.kit-btn--active')?.focus());
}

// preloaded hidden: the tree is asked right away, so the first open has it
loadTree().then(() => { if (tree.tabs.length && !path.peek().length) showTree(); });

onOpen(() => open());
