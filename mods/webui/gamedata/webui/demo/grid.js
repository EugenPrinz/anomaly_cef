// the grid inventory: items take inv_grid_width x inv_grid_height cells; drag to move, R to turn while dragging.
// Lua sends { type: 'inventory', items }, the page sends the rects of the items for the 3D models ('cells').
'use strict';

const $ = (id) => document.getElementById(id);
const bridge = window.webui;
const send = (m) => (bridge ? bridge.send(m) : console.log('webui.send', m));

const COLS = 10;
const CELL = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cell')) || 72;
const SAVE_KEY = 'webui.grid.layout';

const state = { items: [], byUid: new Map(), rows: 12, icons3d: true, stress: false, no3d: new Set(),
	hover: null, selected: null, drag: null, money: 0, maxWeight: 0, source: [] };

// --- layout
function loadSaved() {
	try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); } catch { return {}; }
}
function save() {
	const out = {};
	for (const it of state.items) out[it.uid] = { x: it.x, y: it.y, rot: it.rot };
	try { localStorage.setItem(SAVE_KEY, JSON.stringify(out)); } catch { /* no storage */ }
}
const dims = (it, rot = it.rot) => (rot ? { w: it.h, h: it.w } : { w: it.w, h: it.h });

function makeOcc(rows) {
	return Array.from({ length: rows }, () => new Array(COLS).fill(null));
}
function fits(occ, x, y, w, h, uid) {
	if (x < 0 || y < 0 || x + w > COLS) return false;
	for (let r = y; r < y + h; r++) {
		if (r >= occ.length) continue; // below: rows get added
		for (let c = x; c < x + w; c++) if (occ[r][c] && occ[r][c] !== uid) return false;
	}
	return true;
}
function mark(occ, it) {
	const { w, h } = dims(it);
	while (occ.length < it.y + h) occ.push(new Array(COLS).fill(null));
	for (let r = it.y; r < it.y + h; r++) for (let c = it.x; c < it.x + w; c++) occ[r][c] = it.uid;
}
function firstFit(occ, it) {
	for (const rot of [it.rot, !it.rot]) {
		const { w, h } = dims(it, rot);
		if (w > COLS) continue;
		for (let y = 0; ; y++) {
			for (let x = 0; x + w <= COLS; x++) {
				if (fits(occ, x, y, w, h, it.uid)) { it.x = x; it.y = y; it.rot = rot; return; }
			}
			if (y > occ.length + 50) break;
		}
	}
	it.x = 0; it.y = occ.length; // too wide: put below
}
function layout(repack) {
	const saved = repack ? {} : loadSaved();
	const occ = makeOcc(0);
	const rest = [];
	for (const it of state.items) {
		const s = saved[it.uid];
		if (s) {
			it.x = s.x; it.y = s.y; it.rot = !!s.rot;
			const { w, h } = dims(it);
			if (fits(occ, it.x, it.y, w, h, it.uid)) { mark(occ, it); continue; }
		}
		rest.push(it);
	}
	rest.sort((a, b) => b.w * b.h - a.w * a.h || b.h - a.h);
	for (const it of rest) { it.rot = false; firstFit(occ, it); mark(occ, it); }
	state.rows = Math.max(occ.length + 3, Math.ceil(($('stash-wrap').clientHeight || 800) / CELL));
	save();
}
function occupancy(exceptUid) {
	const occ = makeOcc(state.rows);
	for (const it of state.items) if (it.uid !== exceptUid) mark(occ, it);
	return occ;
}

// --- drawing
function glyph(name) {
	const w = String(name || '?').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ');
	return ((w[0] || '?')[0] + ((w[1] || '')[0] || '')).toUpperCase();
}
function escapeHtml(s) {
	return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
function render() {
	const stash = $('stash');
	stash.style.width = `${COLS * CELL}px`;
	stash.style.height = `${state.rows * CELL}px`;
	for (const el of stash.querySelectorAll('.item')) el.remove();
	const frag = document.createDocumentFragment();
	for (const it of state.items) {
		const { w, h } = dims(it);
		const el = document.createElement('div');
		const has3d = state.icons3d && !state.no3d.has(it.sec);
		// a 3D cell is a hole for its model once the game says the model is there ("i3d"); a spinner until then
		const ready = has3d && ready3d.has(`i${it.uid}`);
		el.className = `item c-${it.cat}${has3d ? ' has3d' : ''}${ready ? ' ready3d' : ''}`;
		el.dataset.uid = it.uid;
		el.style.left = `${it.x * CELL}px`;
		el.style.top = `${it.y * CELL}px`;
		el.style.width = `${w * CELL}px`;
		el.style.height = `${h * CELL}px`;
		el.innerHTML = `<div class="glyph">${glyph(it.name)}</div><div class="name">${escapeHtml(it.name)}</div>` +
			(it.count != null ? `<div class="count">${it.count}</div>` : '');
		frag.appendChild(el);
	}
	stash.appendChild(frag);
	renderSide();
}
function renderSide() {
	const total = state.source.reduce((s, it) => s + (it.weight || 0), 0);
	$('wtext').textContent = `${total.toFixed(1)} / ${state.maxWeight ? state.maxWeight.toFixed(0) : '?'} кг`;
	$('wfill').style.width = `${state.maxWeight ? Math.min(100, total / state.maxWeight * 100) : 0}%`;
	$('money').textContent = `${Number(state.money).toLocaleString('ru-RU')} RU`;
	$('count').textContent = state.items.length;
	const it = state.byUid.get(state.selected) || state.byUid.get(state.hover);
	if (!it) return;
	const rows = [['Размер', `${it.w}×${it.h}`], ['Вес', `${(it.weight ?? 0).toFixed(2)} кг`],
		it.cond != null && ['Состояние', `${it.cond}%`], it.cost != null && ['Цена', `${it.cost} RU`],
		it.count != null && ['Количество', it.count]].filter(Boolean);
	$('details').innerHTML = `<div class="d-name">${escapeHtml(it.name)}</div><div class="d-sec">${escapeHtml(it.sec)}</div>` +
		`<div class="d-rows">${rows.map(([k, v]) => `<span>${k}</span><span>${escapeHtml(v)}</span>`).join('')}</div>`;
}

// --- the cells whose models are on the screen (the "i3d" of webui_icons3d)
let ready3d = new Set();
function applyReady(keys) {
	ready3d = new Set(keys.map(String));
	for (const el of $('stash').querySelectorAll('.item.has3d'))
		el.classList.toggle('ready3d', ready3d.has(`i${el.dataset.uid}`));
}

// --- the rects of the items for the 3D models (fractions of the screen)
let lastCells = '';
let lastKeys = '';
function reportCells() {
	if (!bridge) return;
	const cells = [];
	if (state.icons3d) {
		const view = $('stash-wrap').getBoundingClientRect();
		const W = window.innerWidth, H = window.innerHeight;
		for (const el of $('stash').querySelectorAll('.item.has3d')) {
			const r = el.getBoundingClientRect();
			const dragging = el.classList.contains('dragging');
			if (!dragging && (r.bottom <= view.top || r.top >= view.bottom)) continue;
			const it = state.byUid.get(el.dataset.uid);
			const rot = dragging ? state.drag.rot : it.rot;
			cells.push({ k: `i${it.uid}`, sec: it.sec, rot: !!rot,
				x: +(r.left / W).toFixed(5), y: +(r.top / H).toFixed(5), w: +(r.width / W).toFixed(5), h: +(r.height / H).toFixed(5) });
		}
	}
	const json = JSON.stringify({ type: 'cells', cells, hover: state.hover ? `i${state.hover}` : null });
	// tagged with this frame: the engine moves the models when this frame is on the screen (webui_icons3d). The frame
	// waits for its message only when the same cells move (a drag, a scroll): new cells (an open, new items) never wait
	if (json !== lastCells) {
		lastCells = json;
		const keys = cells.map((c) => c.k).sort().join(',');
		const hold = keys === lastKeys && keys !== '';
		lastKeys = keys;
		if (bridge.sendFrame) bridge.sendFrame(json, { hold }); else bridge.send(json);
	}
}

// --- drag and drop
const stashWrap = $('stash-wrap');
stashWrap.addEventListener('mousedown', (e) => {
	if (e.button !== 0) return;
	const el = e.target.closest('.item');
	if (!el) return;
	const it = state.byUid.get(el.dataset.uid);
	const r = el.getBoundingClientRect();
	state.drag = { it, el, dx: e.clientX - r.left, dy: e.clientY - r.top, rot: it.rot, gx: it.x, gy: it.y, ok: true,
		occ: occupancy(it.uid) };
	state.selected = it.uid;
	el.classList.add('dragging');
	moveDrag(e.clientX, e.clientY);
	e.preventDefault();
});
function moveDrag(mx, my) {
	const d = state.drag;
	const { w, h } = dims(d.it, d.rot);
	const left = mx - d.dx, top = my - d.dy;
	d.el.style.left = `${left}px`;
	d.el.style.top = `${top}px`;
	d.el.style.width = `${w * CELL}px`;
	d.el.style.height = `${h * CELL}px`;
	const sr = $('stash').getBoundingClientRect();
	d.gx = Math.round((left - sr.left) / CELL);
	d.gy = Math.round((top - sr.top) / CELL);
	d.ok = fits(d.occ, d.gx, d.gy, w, h, d.it.uid) && d.gy + h <= state.rows;
	const p = $('preview');
	p.hidden = false;
	p.classList.toggle('bad', !d.ok);
	p.style.left = `${d.gx * CELL}px`;
	p.style.top = `${d.gy * CELL}px`;
	p.style.width = `${w * CELL}px`;
	p.style.height = `${h * CELL}px`;
}
window.addEventListener('mousemove', (e) => {
	if (state.drag) { state.drag.mx = e.clientX; state.drag.my = e.clientY; moveDrag(e.clientX, e.clientY); }
});
window.addEventListener('mouseup', () => {
	const d = state.drag;
	if (!d) return;
	state.drag = null;
	$('preview').hidden = true;
	if (d.ok) {
		d.it.x = d.gx; d.it.y = d.gy; d.it.rot = d.rot;
		save();
		const used = Math.max(...state.items.map((x) => x.y + dims(x).h));
		state.rows = Math.max(state.rows, used + 3);
	}
	render();
});
window.addEventListener('keydown', (e) => {
	if (e.code === 'KeyR' && !state.drag && state.hover) {
		const it = state.byUid.get(state.hover);
		if (it) rotate(it);
		return;
	}
	if (e.code === 'KeyR' && state.drag) {
		const d = state.drag;
		d.rot = !d.rot;
		[d.dx, d.dy] = [d.dy, d.dx]; // keep the item under the mouse
		moveDrag(d.mx ?? d.el.getBoundingClientRect().left + d.dx, d.my ?? d.el.getBoundingClientRect().top + d.dy);
	}
});
stashWrap.addEventListener('mouseover', (e) => {
	const el = e.target.closest('.item');
	state.hover = el ? el.dataset.uid : null;
	if (el) renderSide();
});
stashWrap.addEventListener('mouseleave', () => { state.hover = null; });
stashWrap.addEventListener('dblclick', (e) => {
	const el = e.target.closest('.item');
	const it = el && state.byUid.get(el.dataset.uid);
	if (it && it.cat === 'consumable') send({ type: 'use', id: it.id });
});

// --- the tooltip and the context menu
const CAT_NAMES = { weapon: 'Оружие', ammo: 'Патроны', outfit: 'Броня', artefact: 'Артефакт', consumable: 'Расходник', misc: 'Разное' };
const tip = $('tip'), menu = $('menu');

function place(el, x, y) {
	const W = window.innerWidth, H = window.innerHeight;
	const r = el.getBoundingClientRect();
	el.style.left = `${Math.min(x, W - r.width - 8)}px`;
	el.style.top = `${Math.min(y, H - r.height - 8)}px`;
}
function showTip(it, x, y) {
	const rows = [['Размер', `${it.w}×${it.h}`], ['Вес', `${(it.weight ?? 0).toFixed(2)} кг`],
		it.cost != null && ['Цена', `${Number(it.cost).toLocaleString('ru-RU')} RU`],
		it.count != null && ['Количество', it.count], it.cond != null && ['Состояние', `${it.cond}%`]].filter(Boolean);
	tip.style.setProperty('--c', `var(--${it.cat})`);
	tip.innerHTML = `<div class="t-name">${escapeHtml(it.name)}</div><div class="t-cat">${CAT_NAMES[it.cat] || ''}</div>` +
		`<div class="t-rows">${rows.map(([k, v]) => `<span>${k}</span><span>${escapeHtml(v)}</span>`).join('')}</div>` +
		(it.cond != null ? `<div class="t-bar"><div style="width:${it.cond}%"></div></div>` : '');
	if (tip.hidden) tip.hidden = false;
	place(tip, x + 18, y + 18);
}
function hideTip() { tip.hidden = true; }

function canRotate(it) {
	const { w, h } = dims(it, !it.rot);
	return fits(occupancy(it.uid), it.x, it.y, w, h, it.uid);
}
function rotate(it) {
	if (!canRotate(it)) return;
	it.rot = !it.rot;
	save();
	render();
}
function showMenu(it, x, y) {
	hideTip();
	const actions = [
		{ id: 'use', label: 'Использовать', ok: it.cat === 'consumable', key: '2×ЛКМ' },
		{ id: 'rotate', label: 'Повернуть', ok: canRotate(it), key: 'R' },
		{ id: 'details', label: 'Сведения', ok: true },
		{ id: 'drop', label: 'Выбросить', ok: true, danger: true },
	];
	menu.innerHTML = `<div class="m-title">${escapeHtml(it.name)}</div>` + actions.map((a) =>
		`<button data-act="${a.id}"${a.ok ? '' : ' disabled'}${a.danger ? ' class="danger"' : ''}>${a.label}` +
		`${a.key ? `<kbd>${a.key}</kbd>` : ''}</button>`).join('');
	menu.dataset.uid = it.uid;
	menu.hidden = false;
	place(menu, x + 2, y + 2);
}
function hideMenu() { menu.hidden = true; }

menu.addEventListener('mousedown', (e) => e.stopPropagation());
menu.addEventListener('click', (e) => {
	const b = e.target.closest('button');
	if (!b || b.disabled) return;
	const it = state.byUid.get(menu.dataset.uid);
	hideMenu();
	if (!it) return;
	if (b.dataset.act === 'use') send({ type: 'use', id: it.id });
	else if (b.dataset.act === 'drop') {
		// off the grid at once (the game sends the inventory when the drop is done, or the old one if it is refused)
		send({ type: 'drop', id: it.id });
		setItems(state.source.filter((s) => s.id !== it.id), false);
	}
	else if (b.dataset.act === 'rotate') rotate(it);
	else if (b.dataset.act === 'details') { state.selected = it.uid; renderSide(); }
});
window.addEventListener('mousedown', (e) => { if (!menu.hidden && !menu.contains(e.target)) hideMenu(); }, true);
stashWrap.addEventListener('contextmenu', (e) => {
	e.preventDefault();
	const el = e.target.closest('.item');
	const it = el && state.byUid.get(el.dataset.uid);
	if (it) showMenu(it, e.clientX, e.clientY); else hideMenu();
});
// off-screen browsers may give no contextmenu event: the right button itself opens the menu too
stashWrap.addEventListener('mouseup', (e) => {
	if (e.button !== 2 || !menu.hidden) return;
	const el = e.target.closest('.item');
	const it = el && state.byUid.get(el.dataset.uid);
	if (it) showMenu(it, e.clientX, e.clientY);
});
stashWrap.addEventListener('mousemove', (e) => {
	if (state.drag || !menu.hidden) { hideTip(); return; }
	const el = e.target.closest('.item');
	const it = el && state.byUid.get(el.dataset.uid);
	if (it) showTip(it, e.clientX, e.clientY); else hideTip();
});
stashWrap.addEventListener('mouseleave', hideTip);
stashWrap.addEventListener('scroll', () => { hideTip(); hideMenu(); });

// --- the top bar
$('icons3d').addEventListener('change', (e) => {
	state.icons3d = e.target.checked;
	document.body.classList.toggle('no3d', !state.icons3d);
	send({ type: 'icons', on: state.icons3d });
	render();
});
$('stress').addEventListener('change', (e) => { state.stress = e.target.checked; setItems(state.source, true); });
$('pack').addEventListener('click', () => { layout(true); render(); });
$('close').addEventListener('click', () => send({ type: 'close' }));

// --- the items from Lua
function setItems(source, repack) {
	state.source = source;
	const items = [];
	const copies = state.stress ? 5 : 1;
	for (let n = 0; n < copies; n++) {
		for (const s of source) {
			items.push({ ...s, uid: n ? `${s.id}_${n}` : String(s.id), w: Math.max(1, s.w || 1), h: Math.max(1, s.h || 1), rot: false });
		}
	}
	state.items = items;
	state.byUid = new Map(items.map((it) => [it.uid, it]));
	layout(repack);
	render();
}

// --- each frame: the fps of the page, the rects to the game when they moved
let frames = 0, last = performance.now();
(function tick(now) {
	frames++;
	if (now - last >= 500) { $('fps').textContent = Math.round(frames * 1000 / (now - last)); frames = 0; last = now; }
	reportCells();
	requestAnimationFrame(tick);
})(last);
stashWrap.addEventListener('scroll', () => reportCells());

if (bridge) {
	bridge.on((m) => {
		if (!m) return;
		if (m.type === 'engine') {
			$('gfps').textContent = m.fps;
			$('models').textContent = m.paint ? `${m.models} · ${m.paint}${m.late ? ` · late ${m.late}` : ''}` : m.models;
			return;
		}
		if (m.type === 'no3d' && Array.isArray(m.secs)) { for (const s of m.secs) state.no3d.add(s); render(); return; }
		if (m.type === 'i3d' && Array.isArray(m.keys)) { applyReady(m.keys); return; }
		// shown again (the page stays loaded hidden): the models come anew, the cells go to the game again
		if (m.type === 'shown') { ready3d = new Set(); lastCells = ''; lastKeys = ''; render(); return; }
		if (m.type === 'hidden') { state.drag = null; hideTip(); hideMenu(); ready3d = new Set(); render(); return; }
		if (m.type === 'inventory') {
			state.money = m.money || 0;
			state.maxWeight = m.max_weight || 0;
			setItems(Array.isArray(m.items) ? m.items : [], false);
		}
	});
	send({ type: 'ready' });
} else {
	const demo = [['АК-74', 'weapon', 5, 2], ['ПМ', 'weapon', 2, 1], ['5.45x39', 'ammo', 1, 1], ['Сева', 'outfit', 2, 3],
		['Медуза', 'artefact', 1, 1], ['Аптечка', 'consumable', 1, 1], ['Хлеб', 'consumable', 1, 1], ['Водка', 'consumable', 1, 2]];
	setItems(demo.map(([name, cat, w, h], i) => ({ id: i + 1, sec: `s${i}`, name, cat, w, h, weight: 1 + i })), false);
}
