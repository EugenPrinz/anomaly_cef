// world_interact: prompts anchored to things in the world + the action menu (a HUD widget of the addon, see README.md).
//
// The page only shows. Lua (scripts\webui_world_interact.script) pushes everything, nothing here asks for it:
//   events of the addon (game.on, owner world_interact):
//     wi_focus    { id, kind: item|box|corpse|npc|usable, name, ..., menu: [{ id, arg?, text?, off? }] } | { id: 0 }
//     wi_near     { items: [{ id, kind, name, sec, count, cond }] }       the things near the player, nearest first
//     wi_menu     { open, id, nearby, items, sel }                        the menu (the mouse picks the sector in Lua)
//     wi_inspect  { id, item } | { id: 0 }                                 the card of an item
//     wi_toast    { id }                                                   a short message
//   each game frame, only when it changed (a plain message, no JSON encoder in Lua):
//     wi.pos      { f: focus id, r: 1 in reach, t: [[id, x, y, dist, visible]] }   x, y: shares of the screen
// The page says wi.ready when it listens (wi.ping asks it again).
import { tx } from '/kit/js/lang.js';
import kit, { h, game, bridge, effect } from '/kit/js/kit.js';

// a HUD widget takes no input: no lessons of the kit's tutorial here
const booted = kit.boot({ page: 'world_interact', skinWait: 0, params: { tutorial: 'off' } }).catch((e) => console.error('world_interact: kit.boot', e));

const arr = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const useKey = game.key('kUSE', 'F');

const VERB = {
	take: tx('Подобрать', 'Pick up'), take_equip: tx('Подобрать и надеть', 'Pick up and equip'), inspect: tx('Осмотреть', 'Inspect'),
	open: tx('Открыть', 'Open'), take_all: tx('Забрать всё', 'Take all'),
	search: tx('Обыскать', 'Search'), drag: tx('Тащить', 'Drag'), talk: tx('Говорить', 'Talk'), trade: tx('Торговать', 'Trade'),
	follow: tx('Идти за мной', 'Follow me'), wait: tx('Ждать здесь', 'Wait here'), use: tx('Использовать', 'Use'), take_near_all: tx('Взять всё рядом', 'Take everything nearby'),
};
const TOAST = {
	lost: tx('Цель потеряна', 'Target lost'), cant: tx('Сейчас нельзя', 'Not possible now'), nothing: tx('Нечего брать', 'Nothing to take'),
	drag: tx('Тащить: Shift + клавиша «использовать»', 'Drag: Shift + the "use" key'), take_all_window: tx('Окно обыска не поддерживает «забрать всё»: заберите вручную', 'The search window does not support "take all": take the items by hand'),
};
const KIND_WORD = { box: tx('Тайник', 'Stash'), corpse: tx('Тело', 'Body'), npc: tx('Сталкер', 'Stalker'), usable: '' };

const root = h('div', { class: 'wi-root' });
document.body.append(root);

const keyEl = (prefix = '') => h('kbd', { class: 'wi-key' }, prefix, useKey);

// ------------------------------------------------------------------------------------------- the focus label
const fName = h('div', { class: 'wi-name' });
const fSub = h('div', { class: 'wi-sub' });
const fBarFill = h('i');
const fBar = h('div', { class: 'wi-cond' }, fBarFill);
const fVerb = h('span', { class: 'wi-verb' });
const fHint = h('div', { class: 'wi-hint' }, keyEl(), fVerb);
const fMore = h('div', { class: 'wi-more' }, tx('удерживайте ', 'hold '), keyEl(), tx(' — действия', ' for actions'));
const fDrag = h('div', { class: 'wi-more' }, keyEl('Shift + '), tx(' тащить', ' drag'));
const fBox = h('div', { class: 'wi-box' }, fName, fSub, fBar, fHint, fMore, fDrag);
const focusEl = h('div', { class: 'wi-anchor wi-focus is-off' }, fBox);
root.append(focusEl);

let focus = null; // the data of wi_focus
const set = (el, t) => { t = t == null ? '' : String(t); if (el.textContent !== t) el.textContent = t; };

function primaryVerb(f) {
	if (f.kind === 'item') return VERB.take;
	if (f.kind === 'box') return f.empty ? tx(`${VERB.open} (пусто)`, `${VERB.open} (empty)`) : VERB.open;
	if (f.kind === 'corpse') return f.locked ? tx('Уже обыскано', 'Already searched') : VERB.search;
	if (f.kind === 'npc') return f.rel === 'enemy' ? '' : VERB.talk;
	return f.tip || VERB.use;
}

function setFocus(f) {
	focus = f && f.id ? f : null;
	focusEl.dataset.kind = focus ? focus.kind : '';
	syncTagsOff();
	pinsChanged();
	if (!focus) { focusEl.classList.add('is-off'); return; }
	set(fName, focus.name || KIND_WORD[focus.kind] || '');
	let sub = '';
	if (focus.kind === 'item') {
		const parts = [];
		if (focus.count > 1) parts.push(tx(`${focus.count} шт.`, `${focus.count} pcs`));
		if (focus.max_uses > 1 && focus.uses != null) parts.push(`${focus.uses}/${focus.max_uses}`);
		if (focus.weight) parts.push(tx(`${kit.fmt && kit.fmt.weight ? kit.fmt.weight(focus.weight) : `${Number(focus.weight).toFixed(2)} кг`}`, `${kit.fmt && kit.fmt.weight ? kit.fmt.weight(focus.weight) : `${Number(focus.weight).toFixed(2)} kg`}`));
		sub = parts.join(' · ');
	} else if (focus.kind === 'npc') {
		sub = [focus.comm, focus.mate ? tx('напарник', 'companion') : ''].filter(Boolean).join(' · ');
	} else if (focus.kind === 'corpse') {
		sub = focus.comm ? tx(`${focus.comm} · мёртв`, `${focus.comm} · dead`) : tx('мёртв', 'dead');
	}
	set(fSub, sub);
	fSub.hidden = !sub;
	const cond = focus.kind === 'item' && typeof focus.cond === 'number' && focus.cat !== 'ammo' ? clamp(focus.cond, 0, 1) : null;
	fBar.hidden = cond == null;
	if (cond != null) {
		fBarFill.style.transform = `scaleX(${cond.toFixed(3)})`;
		fBar.dataset.level = cond < 0.35 ? 'bad' : cond < 0.65 ? 'warn' : 'good';
	}
	const verb = primaryVerb(focus);
	set(fVerb, verb);
	fHint.hidden = !verb;
	const menu = arr(focus.menu);
	fMore.hidden = menu.length < 2;
	fDrag.hidden = !(focus.kind === 'corpse' && focus.drag);
	focusEl.dataset.rel = focus.rel || '';
	focusEl.classList.toggle('is-locked', !!focus.locked);
	if (pinMode) focusEl.classList.remove('is-off');
}

// ---------------------------------------------------------------------------------------------- the near tags
const tags = new Map();  // id -> { el, name }
let nearItems = [];
function tagOf(e) {
	let t = tags.get(e.id);
	if (!t) {
		const name = h('span', { class: 'wi-tag-name' });
		const n = h('span', { class: 'wi-tag-n' });
		const el = h('div', { class: 'wi-anchor wi-tag is-off' }, h('div', { class: 'wi-tag-box' }, h('i', { class: 'wi-dot' }), name, n));
		root.append(el);
		t = { el, name, n };
		tags.set(e.id, t);
	}
	t.el.dataset.kind = e.kind;
	set(t.name, e.name || KIND_WORD[e.kind] || '…');
	set(t.n, e.count > 1 ? `×${e.count}` : '');
	return t;
}

// ----------------------------------------------------------------------------------------- the list of things near
const listRows = h('div', { class: 'wi-list-rows' });
const listEl = h('div', { class: 'wi-list is-off' },
	h('div', { class: 'wi-list-head' }, tx('Рядом', 'Nearby')), listRows,
	h('div', { class: 'wi-list-foot' }, tx('без цели: удерживайте ', 'no target: hold '), keyEl(), tx(' — взять', ' to take')));
root.append(listEl);

function setNear(items) {
	nearItems = items;
	const keep = new Set();
	for (const e of items) { keep.add(e.id); tagOf(e); }
	for (const [id, t] of tags) if (!keep.has(id)) { t.el.remove(); tags.delete(id); }
	const goods = items.filter((e) => e.kind === 'item');
	listRows.replaceChildren(...goods.map((e) => h('div', { class: 'wi-row' },
		h('img', { class: 'wi-row-icon', src: e.sec ? `/icon/${e.sec}.png` : '', alt: '', onerror: (ev) => { ev.target.style.visibility = 'hidden'; } }),
		h('span', { class: 'wi-row-name', text: e.name || '…' }),
		h('span', { class: 'wi-row-n', text: e.count > 1 ? `×${e.count}` : '' }))));
	listEl.classList.toggle('is-off', goods.length === 0);
	if (pinMode) { for (const t of tags.values()) if (t.el.parentNode !== atlas) atlas.append(t.el); syncTagsOff(); layoutAtlas(); }
	pinsChanged();
}

// --------------------------------------------------------------------------------------------- the radial menu
const NS = 'http://www.w3.org/2000/svg';
const svg = document.createElementNS(NS, 'svg');
svg.setAttribute('class', 'wi-ring');
svg.setAttribute('viewBox', '-200 -200 400 400');
const mTitle = h('div', { class: 'wi-menu-title' });
const mAct = h('div', { class: 'wi-menu-act' });
const mLabels = h('div', { class: 'wi-menu-labels' });
const menuEl = h('div', { class: 'wi-menu is-off' }, svg, mLabels,
	h('div', { class: 'wi-menu-centre' }, mTitle, mAct),
	h('div', { class: 'wi-menu-help' }, tx('мышь — выбор · отпустите ', 'mouse: choose · release '), keyEl(), tx(' или ЛКМ — выполнить · ПКМ — отмена', ' or LMB: do it · RMB: cancel')));
root.append(menuEl);
let menuState = null;
const R_IN = 74, R_OUT = 190;

function itemText(e) {
	if (!e) return '';
	if (e.id === 'dialog' || e.id === 'x') return e.text || '…';
	if (e.id === 'take' && menuState && menuState.nearby) {
		const n = nearItems.find((x) => x.id === e.arg);
		return n ? tx(`${n.name || 'Предмет'}${n.count > 1 ? ` ×${n.count}` : ''}`, `${n.name || 'Item'}${n.count > 1 ? ` ×${n.count}` : ''}`) : VERB.take;
	}
	if (e.id === 'drag') return `${VERB.drag} (Shift)`;
	return VERB[e.id] || e.id;
}

function arc(a0, a1) {
	// a sector between the angles a0..a1 (0 = up, clockwise), rings R_IN..R_OUT
	const p = (r, a) => `${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`;
	const big = a1 - a0 > Math.PI ? 1 : 0;
	return `M ${p(R_OUT, a0)} A ${R_OUT} ${R_OUT} 0 ${big} 1 ${p(R_OUT, a1)} L ${p(R_IN, a1)} A ${R_IN} ${R_IN} 0 ${big} 0 ${p(R_IN, a0)} Z`;
}

function buildMenu(m) {
	const items = arr(m.items);
	const n = items.length;
	svg.replaceChildren();
	mLabels.replaceChildren();
	const step = (2 * Math.PI) / n;
	const gap = n > 1 ? 0.035 : 0;
	items.forEach((e, i) => {
		const a = i * step;
		const path = document.createElementNS(NS, 'path');
		path.setAttribute('d', n === 1 ? arc(0, 2 * Math.PI - 0.001) : arc(a - step / 2 + gap, a + step / 2 - gap));
		path.setAttribute('class', `wi-sector${e.off ? ' is-dis' : ''}`);
		svg.append(path);
		const r = (R_IN + R_OUT) / 2;
		const lab = h('div', { class: `wi-sector-label${e.off ? ' is-dis' : ''}`, style: { transform: `translate(${(r * Math.sin(a)).toFixed(1)}px, ${(-r * Math.cos(a)).toFixed(1)}px) translate(-50%, -50%)` } },
			h('b', { class: 'wi-sector-n', text: String(i + 1) }), h('span', { text: itemText(e) }));
		mLabels.append(lab);
	});
}

function setMenu(m) {
	if (!m || !m.open) {
		menuState = null;
		menuEl.classList.add('is-off');
		root.classList.remove('is-menu');
		pinsChanged();
		return;
	}
	const fresh = !menuState || menuState.id !== m.id || JSON.stringify(menuState.items) !== JSON.stringify(m.items);
	menuState = m;
	if (fresh) buildMenu(m);
	const sel = Number(m.sel) || 0;
	[...svg.children].forEach((p, i) => p.classList.toggle('is-sel', i + 1 === sel));
	[...mLabels.children].forEach((l, i) => l.classList.toggle('is-sel', i + 1 === sel));
	set(mTitle, m.nearby ? tx('Рядом', 'Nearby') : (focus && focus.id === m.id && (focus.name || KIND_WORD[focus.kind])) || '');
	set(mAct, sel ? itemText(arr(m.items)[sel - 1]) : '—');
	menuEl.classList.remove('is-off');
	if (!root.classList.contains('is-menu')) { root.classList.add('is-menu'); pinsChanged(); }
}

// ---------------------------------------------------------------------------------------------- inspect, toast
const iName = h('div', { class: 'wi-card-name' });
const iDesc = h('div', { class: 'wi-card-desc' });
const iRows = h('div', { class: 'wi-card-rows' });
const inspectEl = h('div', { class: 'wi-card is-off' }, iName, iRows, iDesc);
root.append(inspectEl);
let inspectTimer = 0;
function setInspect(m) {
	clearTimeout(inspectTimer);
	const it = m && m.id ? m.item : null;
	inspectEl.classList.toggle('is-off', !it);
	if (!it) return;
	inspectEl.dataset.id = m.id;
	set(iName, it.name || '');
	iDesc.replaceChildren(kit.gameText ? kit.gameText(it.desc || '') : document.createTextNode(it.desc || ''));
	const rows = [];
	if (it.weight != null) rows.push([tx('Вес', 'Weight'), tx(`${Number(it.weight).toFixed(2)} кг`, `${Number(it.weight).toFixed(2)} kg`)]);
	if (it.cost != null) rows.push([tx('Цена', 'Price'), `${it.cost} RU`]);
	if (typeof it.cond === 'number' && it.cat !== 'ammo') rows.push([tx('Состояние', 'Condition'), `${Math.round(it.cond * 100)}%`]);
	if (it.count > 1) rows.push([tx('Количество', 'Count'), String(it.count)]);
	iRows.replaceChildren(...rows.map(([k, v]) => h('div', { class: 'wi-card-row' }, h('span', { text: k }), h('b', { text: v }))));
	inspectTimer = setTimeout(() => inspectEl.classList.add('is-off'), 9000);
}

const toastEl = h('div', { class: 'wi-toast is-off' });
root.append(toastEl);
let toastTimer = 0;
function showToast(m) {
	set(toastEl, TOAST[m && m.id] || '');
	toastEl.classList.remove('is-off');
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => toastEl.classList.add('is-off'), 2200);
}

// -------------------------------------------------------------------------------------- each frame: the anchors
// Two sources, the same drawing: the engine's anchors ({type:'anchors'}, x, y in CSS px, from C++ each frame) or, with
// an older engine, Lua's wi.pos (x, y in shares of the screen). list: [[id, x px, y px, dist, visible, reach]]
function place(el, x, y) {
	el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
}
let engineAnchors = false;
function onPos(m) {
	if (engineAnchors) return; // the engine's anchors came: Lua's are not sent any more (a late one is ignored)
	const r = m.r === 1;
	draw(arr(m.t).map(([id, x, y, d, v]) => [id, x * innerWidth, y * innerHeight, d, v, r]), Number(m.f) || 0);
}
function onAnchors(m) {
	engineAnchors = true;
	const fid = focus ? focus.id : 0;
	draw(arr(m.a).map(([key, x, y, d, fl]) => {
		const id = Number(String(key).slice(1));
		// the focus is under the crosshair: on the screen is enough; the things near also need the line of sight
		const vis = id === fid ? (fl & 1) && !(fl & 4) : (fl & 1) && (fl & 2) && !(fl & 4);
		return [id, x, y, d, vis ? 1 : 0, (fl & 8) ? true : false];
	}), fid);
}
function draw(list, fid) {
	if (pinMode) { drawPinned(list, fid); return; }
	const seen = new Set();
	let focusSeen = false;
	for (const p of list) {
		const [id, x, y, d, v, inReach] = p;
		seen.add(id);
		if (id === fid && focus && focus.id === fid) {
			focusSeen = true;
			if (!v) { focusEl.classList.add('is-off'); continue; }
			place(focusEl, x, y);
			const reach = inReach;
			// in reach: all of it; farther: the name only, fading out to 8 m
			focusEl.classList.toggle('is-far', !reach);
			focusEl.style.opacity = reach ? '1' : clamp(1 - (d - 2) / 6 * 0.65, 0.35, 0.9).toFixed(2);
			focusEl.classList.remove('is-off');
			continue;
		}
		const t = tags.get(id);
		if (!t) continue;
		if (!v || id === fid) { t.el.classList.add('is-off'); continue; }
		place(t.el, x, y);
		t.el.style.opacity = clamp(1 - (d - 1.2) / 1.6 * 0.6, 0.35, 0.95).toFixed(2);
		t.el.classList.remove('is-off');
	}
	if (!focusSeen) focusEl.classList.add('is-off');
	for (const [id, t] of tags) if (!seen.has(id)) t.el.classList.add('is-off');
}

// ------------------------------------------------------------------------------------ pins: frame-exact cards
// With the engine's pins (webui.pin, core 1a) the cards do not move on the page at all: they sit in an "atlas" strip at
// the bottom of the page (webui.pin_atlas: not drawn in place) and the engine draws each card at its anchor in the same
// game frame - no lag on fast turns. The page repaints a card only when its content changes (name, reach, opacity
// step) and then tells Lua the new cell: wi.pins { atlas: [x, y, w, h], pins: [[key, x, y, w, h, ax, ay, scale_ref]] }.
// Showing and hiding by the screen / line of sight / gone is the engine's; the page hides only what is not wanted
// (no focus, the focus's own near tag, the menu open). Lua says wi.mode { pins } after each ready.
const ATLAS_H = 190;
const TAG_W = 230;
let pinMode = false;
const atlas = h('div', { class: 'wi-atlas' });
root.append(atlas);
const atlasTop = () => Math.round(innerHeight - ATLAS_H);
function layoutAtlas() {
	if (!pinMode) return;
	// (coordinates in the strip; the cells Lua gets are page coordinates - getBoundingClientRect)
	place(focusEl, 210, ATLAS_H - 6);                  // the focus card hangs above its point (<= 360 x 170)
	let i = 0;
	for (const t of tags.values()) {                   // the tags: two rows of four, right of it
		place(t.el, 430 + (i % 4) * TAG_W + TAG_W / 2, 50 + (i >> 2) * 70);
		i += 1;
	}
}
function setPinMode(on) {
	if (on === pinMode) return;
	pinMode = on;
	document.documentElement.classList.toggle('wi-pins', on);
	const host = on ? atlas : root;
	host.append(focusEl);
	for (const t of tags.values()) host.append(t.el);
	if (on) { focusEl.classList.toggle('is-off', !focus); syncTagsOff(); layoutAtlas(); }
	pinsChanged();
}
function syncTagsOff() {
	if (!pinMode) return;
	for (const [id, t] of tags) t.el.classList.toggle('is-off', !!focus && focus.id === id);
}
const q = (v) => (Math.round(v * 20) / 20).toFixed(2); // opacity in steps of 0.05: a repaint only on a step
function drawPinned(list, fid) {
	for (const [id, , , d, , inReach] of list) {
		if (id === fid && focus && focus.id === fid) {
			const far = !inReach;
			if (focusEl.classList.contains('is-far') !== far) { focusEl.classList.toggle('is-far', far); pinsChanged(); }
			const o = inReach ? '1.00' : q(clamp(1 - (d - 2) / 6 * 0.65, 0.35, 0.9));
			if (focusEl.style.opacity !== o) focusEl.style.opacity = o;
			continue;
		}
		const t = tags.get(id);
		if (!t) continue;
		const o = q(clamp(1 - (d - 1.2) / 1.6 * 0.6, 0.35, 0.95));
		if (t.el.style.opacity !== o) t.el.style.opacity = o;
	}
}
// the cell of a card: its box (+ the stem down to the point) around the anchor point of its element
function cellOf(el, box, stem) {
	if (el.classList.contains('is-off') || !box.isConnected) return null;
	const pt = el.getBoundingClientRect();           // the anchor element is the point (0 x 0)
	const r = box.getBoundingClientRect();
	if (r.width < 2 || r.height < 2) return null;
	const x = Math.floor(r.left), y = Math.floor(r.top);
	const w = Math.ceil(r.right) - x, hgt = Math.ceil(Math.max(r.bottom, pt.top) + (stem ? 0 : 0)) - y;
	return [x, y, w, hgt, (pt.left - x) / w, (pt.top - y) / hgt];
}
let pinsQueued = false;
let lastPins = '';
function pinsChanged() {
	if (pinsQueued) return;
	pinsQueued = true;
	requestAnimationFrame(() => {
		pinsQueued = false;
		const out = [];
		if (pinMode) {
			layoutAtlas();
			const menuOpen = root.classList.contains('is-menu');
			if (focus && !menuOpen) {
				const c = cellOf(focusEl, fBox, true);
				if (c) out.push([`o${focus.id}`, ...c, 0]);
			}
			for (const [id, t] of tags) {
				const c = cellOf(t.el, t.el.firstChild, true);
				if (c) out.push([`o${id}`, ...c, 2.0]);
			}
		}
		const msg = { atlas: pinMode ? [0, atlasTop(), Math.round(innerWidth), ATLAS_H] : null, pins: out };
		const sig = JSON.stringify(msg);
		if (sig === lastPins) return;
		lastPins = sig;
		if (!bridge.inGame) window.wiLastPins = msg; // the preview: what Lua would get
		bridge.send('wi.pins', msg);
	});
}
// a card that changes size by itself (the key name arrives, a longer name) moves its cell
const sizeWatch = new ResizeObserver(() => pinsChanged());
sizeWatch.observe(fBox);
addEventListener('resize', () => { layoutAtlas(); pinsChanged(); });
bridge.on('wi.mode', (m) => { lastPins = ''; setPinMode(!!m.pins); pinsChanged(); });

// -------------------------------------------------------------------------------------------------- the data
game.on('wi_focus', (d) => { setFocus(d); if (inspectEl.dataset.id && (!d || String(d.id) !== inspectEl.dataset.id)) setInspect(null); });
game.on('wi_near', (d) => setNear(arr(d && d.items)));
game.on('wi_menu', setMenu);
game.on('wi_inspect', setInspect);
game.on('wi_toast', showToast);
bridge.on('wi.pos', onPos);
bridge.on('anchors', onAnchors);
bridge.on('wi.ping', () => bridge.send('wi.ready', { v: 1 }));
bridge.send('wi.ready', { v: 1 });
booted.then(() => document.documentElement.classList.add('wi-booted'));

// ------------------------------------------------------------------------------------------- a plain browser
// No game: pretend data (kit/tools/preview_server.py gives the textures and icons). M toggles the menu, the mouse picks.
if (!bridge.inGame) {
	document.documentElement.classList.add('wi-preview');
	const P = new URLSearchParams(location.search);
	// ?pins=1: the engine's pins (the cards sit in the atlas strip at the bottom; the engine would draw them at anchors)
	if (P.get('pins')) setTimeout(() => bridge.emit({ type: 'wi.mode', pins: true }), 0);
	const ev = (event, data) => bridge.emit({ type: 'kit.event', event, data });
	ev('wi_near', { items: [
		{ id: 11, kind: 'item', name: 'Аптечка', sec: 'medkit', count: 1 },
		{ id: 12, kind: 'item', name: '5.45x39 ПС', sec: 'ammo_5.45x39_fmj', count: 30 },
		{ id: 13, kind: 'box', name: tx('Тайник', 'Stash') },
		{ id: 14, kind: 'corpse', name: 'Сталкер Вася' }] });
	ev('wi_focus', { id: 20, kind: 'item', name: 'АК-74', sec: 'wpn_ak74', cat: 'weapon', cond: 0.62, weight: 3.6,
		menu: [{ id: 'take' }, { id: 'take_equip' }, { id: 'inspect' }] });
	let t = 0;
	setInterval(() => {
		t += 1;
		const s = Math.sin(t / 60) * 0.08;
		const near = t % 400 < 300;
		const pts = [[20, 0.5 + s, 0.55, 1.4 + (t % 400) / 80, 1], [11, 0.32 + s, 0.7, 1.2, 1], [12, 0.4 + s, 0.78, 1.8, 1],
			[13, 0.7 + s, 0.62, 2.4, 1], [14, 0.6 + s, 0.75, 2.6, t % 300 < 200 ? 1 : 0]];
		// ?anchors=1: the engine's message instead of Lua's (CSS px, flags 1 on screen, 2 LOS, 8 usable now)
		if (P.get('anchors')) {
			bridge.emit({ type: 'anchors', f: t, a: pts.map(([id, x, y, d, v]) => [`o${id}`, x * innerWidth, y * innerHeight, d,
				(v ? 3 : 1) | (id === 20 && near ? 8 : 0)]) });
		} else {
			bridge.emit({ type: 'wi.pos', f: 20, r: near ? 1 : 0, t: pts });
		}
	}, 16);
	let open = false, mx = 0, my = 0;
	const items = [{ id: 'take' }, { id: 'take_equip' }, { id: 'inspect' }, { id: 'drag', off: true }];
	addEventListener('keydown', (e) => {
		if (e.key === 'm' || e.key === 'M') { open = !open; mx = my = 0; ev('wi_menu', { open, id: 20, items, sel: 0 }); }
		if (e.key === 'i') ev('wi_inspect', { id: 20, item: { name: 'АК-74', desc: 'Автомат Калашникова.', weight: 3.6, cost: 9500, cond: 0.62 } });
		if (e.key === 't') ev('wi_toast', { id: 'lost' });
	});
	addEventListener('mousemove', (e) => {
		if (!open) return;
		mx = e.clientX - innerWidth / 2; my = e.clientY - innerHeight / 2;
		const len = Math.hypot(mx, my);
		let sel = 0;
		if (len > 36) { let a = Math.atan2(mx, -my); if (a < 0) a += 2 * Math.PI; const st = 2 * Math.PI / items.length; sel = Math.floor((a + st / 2) / st) % items.length + 1; }
		ev('wi_menu', { open, id: 20, items, sel });
	});
	window.wi = { setFocus, setNear, setMenu, effect };
}
