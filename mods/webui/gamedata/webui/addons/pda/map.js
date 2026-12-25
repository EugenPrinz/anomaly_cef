// The map of the PDA (CUIMapWnd): the global map (game_maps_single.ltx [global_map]) with the maps of the levels on it
// (each level.ltx [level_map] texture over its global_rect), the spots of the map manager (level.map_get_all_object_spots,
// their look from map_spots.xml), the actor, the user marks; drag, wheel zoom to the cursor, the nav buttons of the
// native map, the right-click menu of the mods (map_spot_menu_add_property / on_map_right_click through Lua).
//
// Coordinates: G = the units of the global map texture (bound_rect of [global_map], 1024 x 2634). A level maps its
// bound_rect (meters: x1, z1, x2, z2) onto its global_rect: u = (x - x1) / w, v = (z2 - z) / h (the level map's top is +z).
import kit, { h, signal, bridge, effect, game } from '/kit/js/kit.js';
import { btn, spotPicture, tut, onPda, L, gtext, gplain } from './skin.js';

const VU = () => window.innerHeight / 768;           // CSS px of one virtual unit (spot sizes of map_spots.xml)
const LEVEL_MAPS_AT = 1.2;                           // css px per G unit from which the level maps load and show
const MAX_S = 14;

// the four filters of the native tasks tab (CUITaskWnd::ReloadTaskInfo)
export const FILTERS = [
	{ id: 'treasures', label: 'filter_treasures_text', test: (t) => t === 'treasure' || t.startsWith('treasure') },
	{ id: 'primary', label: 'filter_primary_objects_text', test: (t) => t === 'primary_object' },
	{ id: 'secondary', label: 'filter_secondary_tasks_text', test: (t) => t === 'secondary_task_location' || t === 'secondary_task_location_complex_timer' },
	{ id: 'npcs', label: 'filter_quest_npcs_text', test: (t) => ['ui_pda2_trader_location', 'ui_pda2_mechanic_location', 'ui_pda2_scout_location',
		'ui_pda2_quest_npc_location', 'ui_pda2_medic_location', 'ui_pda2_actor_box_location', 'ui_pda2_actor_sleep_location'].includes(t) },
];

// Lua sends the map once, when the page is loaded; the map is made with its tab, the first time that is opened (after a
// load the page may start on another one). What came before is kept and given to it then.
const early = [];
let handlers = null;
for (const type of ['pda.map', 'pda.decl', 'pda.spots', 'pda.actor', 'pda.marks']) {
	onPda(type, (m) => {
		if (handlers) { handlers[type](m); return; }
		// the declarations and the spots add up; a full list and the rest replace what came before
		const adds = type === 'pda.decl' || (type === 'pda.spots' && !m.full);
		if (!adds) for (let i = early.length - 1; i >= 0; i--) if (early[i][0] === type) early.splice(i, 1);
		early.push([type, m]);
	});
}

export function createMap(pda) {
	const { send } = pda;
	const el = h('div', { class: 'pda-map', tabindex: '0', 'data-tut': 'pda.map' });
	const layer = h('div', { class: 'pda-map-layer' });
	const spotsEl = h('div', { class: 'pda-spots' });
	el.append(layer, spotsEl);

	const st = {
		global: null, levels: [], byId: new Map(), cur: '',
		s: 1, cx: 512, cy: 1300, vw: 0, vh: 0, ready: false,
		decl: new Map(), spots: new Map(), marks: [], actor: null, actorDecl: null,
		filters: JSON.parse(localStorage.getItem('pda.filters') || '{}'),
		on: false, centered: false,
	};
	const filterOff = (type) => FILTERS.some((f) => st.filters[f.id] === false && f.test(type));

	// ------------------------------------------------------------------------------------------------ transforms
	function toG(lvl, x, z) {
		const L = st.byId.get(lvl);
		if (!L) return null;
		const [x1, z1, x2, z2] = L.bound, [g1, h1, g2, h2] = L.rect;
		const u = (x - x1) / (x2 - x1), v = (z2 - z) / (z2 - z1);
		return [g1 + u * (g2 - g1), h1 + v * (h2 - h1)];
	}
	// G -> { lvl, x, z }: the level under the point (the actor's level first, then the smallest)
	function fromG(gx, gy) {
		const hits = st.levels.filter((L) => gx >= L.rect[0] && gx <= L.rect[2] && gy >= L.rect[1] && gy <= L.rect[3]);
		if (!hits.length) return null;
		hits.sort((a, b) => (a.id === st.cur ? -1 : b.id === st.cur ? 1 : area(a) - area(b)));
		const L = hits[0];
		const [x1, z1, x2, z2] = L.bound, [g1, h1, g2, h2] = L.rect;
		const u = (gx - g1) / (g2 - g1), v = (gy - h1) / (h2 - h1);
		return { lvl: L.id, x: x1 + u * (x2 - x1), z: z2 - v * (z2 - z1) };
	}
	const area = (L) => (L.rect[2] - L.rect[0]) * (L.rect[3] - L.rect[1]);
	const screenToG = (px, py) => [(px - st.vw / 2) / st.s + st.cx, (py - st.vh / 2) / st.s + st.cy];

	// ------------------------------------------------------------------------------------------------ the view
	function measure() {
		const r = el.getBoundingClientRect();
		st.vw = r.width; st.vh = r.height;
	}
	// the global map fills the view at its ratio, as CUIGlobalMap (1024 x 2634 in Anomaly: the width fills, it scrolls up
	// and down), never a strip in the middle
	const minS = () => (st.global ? Math.max(st.vw / st.global.w, st.vh / st.global.h) : 0.1);
	function clampView() {
		st.s = Math.max(minS(), Math.min(MAX_S, st.s));
		if (!st.global) return;
		// the map does not leave the view (as CUIMapWnd): smaller than the view on an axis - centered on it
		const hx = st.vw / 2 / st.s, hy = st.vh / 2 / st.s;
		st.cx = st.global.w <= 2 * hx ? st.global.w / 2 : Math.max(hx, Math.min(st.global.w - hx, st.cx));
		st.cy = st.global.h <= 2 * hy ? st.global.h / 2 : Math.max(hy, Math.min(st.global.h - hy, st.cy));
	}
	let raf = 0, zoomChanged = true;
	function render() {
		raf = 0;
		if (!st.vw || !st.vh) measure();
		if (!st.vw || !st.vh) return; // not laid out yet (a hidden tab): 0 / 0 below; its ResizeObserver calls again
		if (st.focus) { const f = st.focus; st.focus = null; focusOn(...f); }
		clampView();
		const tx = st.vw / 2 - st.cx * st.s, ty = st.vh / 2 - st.cy * st.s;
		layer.style.transform = `translate(${tx}px, ${ty}px) scale(${st.s})`;
		spotsEl.style.transform = `translate(${tx}px, ${ty}px)`;
		if (zoomChanged) { zoomChanged = false; placeAll(); layer.classList.toggle('far', st.s < LEVEL_MAPS_AT); }
		levelMaps();
	}
	const update = (zoom = false) => { if (zoom) zoomChanged = true; if (!raf) raf = requestAnimationFrame(render); };

	function zoomAt(f, px = st.vw / 2, py = st.vh / 2) {
		const [gx, gy] = screenToG(px, py);
		const s0 = st.s;
		st.s = Math.max(minS(), Math.min(MAX_S, st.s * f));
		if (st.s === s0) return;
		tut('pda.map.zoom');
		// keep the point under the cursor
		st.cx = gx - (px - st.vw / 2) / st.s;
		st.cy = gy - (py - st.vh / 2) / st.s;
		update(true);
	}
	function focusOn(lvl, x, z, fitLevel = true) {
		const L = st.byId.get(lvl);
		if (!L) return false;
		measure();
		if (!st.vw || !st.vh) { st.focus = [lvl, x, z, fitLevel]; return true; } // once the map has a size
		if (fitLevel) st.s = Math.min(st.vw / (L.rect[2] - L.rect[0]), st.vh / (L.rect[3] - L.rect[1])) * (x == null ? 0.95 : 1.6);
		const g = x != null ? toG(lvl, x, z) : [(L.rect[0] + L.rect[2]) / 2, (L.rect[1] + L.rect[3]) / 2];
		[st.cx, st.cy] = g;
		update(true);
		return true;
	}
	function centerActor() {
		const a = st.actor;
		if (a && st.byId.has(a.lvl)) focusOn(a.lvl, a.x, a.z);
		else if (st.byId.has(st.cur)) focusOn(st.cur);
	}

	// ------------------------------------------------------------------------------------------------ textures
	let globalImg = null;
	function buildMap(m) {
		const g = m.global || {};
		const b = g.bound || [0, 0, 1024, 2634];
		st.global = { w: b[2] - b[0], h: b[3] - b[1], tex: g.tex };
		st.levels = (m.levels || []).map((L) => ({ ...L, img: null }));
		st.byId = new Map(st.levels.map((L) => [L.id, L]));
		st.cur = m.level || st.cur;
		if (m.actor_decl) st.actorDecl = m.actor_decl;
		layer.replaceChildren();
		layer.style.width = `${st.global.w}px`; layer.style.height = `${st.global.h}px`;
		if (g.tex) {
			globalImg = h('img', { src: kit.tex.file(g.tex), style: `left:0;top:0;width:${st.global.w}px;height:${st.global.h}px`, alt: '' });
			layer.append(globalImg);
		}
		st.ready = true;
		measure();
		if (!st.centered) { st.centered = true; centerActor(); }
		update(true);
		placeLabels();
	}
	// the maps of the levels in the view, once zoomed in enough; loaded on demand (the engine decodes the DDS)
	function levelMaps() {
		if (!st.ready || st.s < LEVEL_MAPS_AT) return;
		const [ax, ay] = screenToG(0, 0), [bx, by] = screenToG(st.vw, st.vh);
		for (const L of st.levels) {
			if (L.img || L.rect[2] < ax || L.rect[0] > bx || L.rect[3] < ay || L.rect[1] > by) continue;
			const [g1, h1, g2, h2] = L.rect;
			L.img = h('img', { class: 'lvl', alt: '', src: kit.tex.file(L.tex),
				style: `left:${g1}px;top:${h1}px;width:${g2 - g1}px;height:${h2 - h1}px` });
			L.img.onload = () => L.img.classList.add('ok');
			L.img.onerror = () => L.img.remove();
			layer.append(L.img);
		}
	}
	// level names at the global zoom
	const labels = new Map();
	function placeLabels() {
		for (const L of st.levels) {
			if (area(L) < 400) continue; // underground levels: a point on the global map
			let lb = labels.get(L.id);
			if (!lb) { lb = h('div', { class: 'pda-lvl-label', text: L.name }); labels.set(L.id, lb); spotsEl.append(lb); }
		}
		placeAll();
	}

	// ------------------------------------------------------------------------------------------------ spots
	const imgOf = (spec, part) => {
		const i = h('i');
		spotPicture(spec).then((u) => { if (u) i.style.backgroundImage = `url("${u}")`; });
		if (part) i.style.cssText += `left:${part[0] * VU()}px;top:${part[1] * VU()}px;width:${part[2] * VU()}px;height:${part[3] * VU()}px`;
		else i.style.inset = '0';
		return i;
	};
	function spotEl(type, extra = '') {
		const d = st.decl.get(type);
		if (!d) return null;
		const e = h('div', { class: `pda-spot ${extra}` });
		e.style.width = `${d.w * VU()}px`; e.style.height = `${d.h * VU()}px`;
		if (d.tex) e.append(imgOf(d));
		if (d.icon) e.append(imgOf(d.icon, d.icon.box));
		if (d.border) { const b = imgOf(d.border, d.border.box); if (d.border.blink) b.classList.add('blink'); e.append(b); }
		e._w = d.w * VU(); e._h = d.h * VU();
		return e;
	}
	function place(e, g) {
		if (!e) return;
		if (!g) { e.style.display = 'none'; return; }
		e.style.display = '';
		e.style.left = `${g[0] * st.s - (e._w || 0) / 2}px`;
		e.style.top = `${g[1] * st.s - (e._h || 0) / 2}px`;
	}
	// zoomed out to the global map: only what the native global map shows there - the tasks (their targets), the actor,
	// the user marks, the level names; the spots of the levels (transitions, traders, stashes...) once zoomed into one
	const keepFar = (type) => /task|storyline|primary_object/i.test(type || '');
	function placeSpot(sp) {
		if (!sp.el) return;
		sp.el.classList.toggle('off', filterOff(sp.d.type));
		sp.el.classList.toggle('far-hide', st.s < LEVEL_MAPS_AT && !keepFar(sp.d.type));
		place(sp.el, toG(sp.d.lvl, sp.d.x, sp.d.z));
	}
	function placeAll() {
		for (const sp of st.spots.values()) placeSpot(sp);
		for (const mk of st.marks) place(mk.el, toG(mk.lvl, mk.x, mk.z));
		placeActor();
		const showLabels = st.s < LEVEL_MAPS_AT * 1.6;
		for (const L of st.levels) {
			const lb = labels.get(L.id);
			if (!lb) continue;
			lb.hidden = !showLabels;
			if (showLabels) { lb.style.left = `${(L.rect[0] + L.rect[2]) / 2 * st.s}px`; lb.style.top = `${(L.rect[1] + L.rect[3]) / 2 * st.s}px`; }
		}
	}
	function setSpot(d) {
		let sp = st.spots.get(d.k);
		if (sp && sp.d.type !== d.type) { sp.el?.remove(); sp = null; }
		if (!sp) {
			sp = { d, el: spotEl(d.type, 'hit') };
			if (sp.el) { sp.el.dataset.k = d.k; spotsEl.append(sp.el); }
			st.spots.set(d.k, sp);
		} else sp.d = d;
		placeSpot(sp);
	}
	function delSpot(k) { const sp = st.spots.get(k); if (sp) { sp.el?.remove(); st.spots.delete(k); } }

	let actorEl = null;
	function placeActor() {
		const a = st.actor;
		if (!a) return;
		if (!actorEl) {
			actorEl = st.actorDecl ? (st.decl.set('__actor', st.actorDecl), spotEl('__actor', 'pda-actor')) : null;
			if (!actorEl) { actorEl = h('div', { class: 'pda-spot pda-actor' }, h('i', { style: 'inset:0;background:#e0d040;clip-path:polygon(50% 0,100% 100%,50% 75%,0 100%)' })); actorEl._w = actorEl._h = 18; actorEl.style.width = actorEl.style.height = '18px'; }
			spotsEl.append(actorEl);
		}
		place(actorEl, toG(a.lvl, a.x, a.z));
		actorEl.style.transform = `rotate(${a.h || 0}deg)`;
	}

	// user marks
	function renderMarks(list) {
		for (const mk of st.marks) mk.el?.remove();
		st.marks = (list || []).map((m) => {
			const e = h('div', { class: 'pda-spot pda-mark hit', 'data-mark': m.id }, h('div', { class: 'pda-mark-pin' }), h('b', { text: m.text || '' }));
			const sz = 14 * VU();
			e._w = sz; e._h = sz; e.style.width = e.style.height = `${sz}px`;
			spotsEl.append(e);
			const mk = { ...m, el: e };
			place(e, toG(m.lvl, m.x, m.z));
			return mk;
		});
	}

	// ------------------------------------------------------------------------------------------------ messages
	const on = {};
	on['pda.map'] = (m) => buildMap(m);
	on['pda.decl'] = (m) => {
		const fresh = [];
		for (const [t, d] of Object.entries(m.types || {})) if (d) { st.decl.set(t, d); fresh.push(t); }
		// spots that came before their look
		for (const sp of st.spots.values()) if (!sp.el && fresh.includes(sp.d.type)) { st.spots.delete(sp.d.k); setSpot(sp.d); }
	};
	on['pda.spots'] = (m) => {
		if (m.full) { for (const sp of st.spots.values()) sp.el?.remove(); st.spots.clear(); }
		for (const k of m.del || []) delSpot(k);
		for (const d of m.set || []) setSpot(d);
	};
	on['pda.actor'] = (m) => {
		const first = !st.actor;
		st.actor = m;
		if (m.lvl) st.cur = m.lvl;
		if (first && st.ready && !st.centeredOnActor) { st.centeredOnActor = true; centerActor(); }
		placeActor();
	};
	on['pda.marks'] = (m) => renderMarks(m.list);

	// the map is seen: Lua pushes spots and the actor only then
	function setOn(on) {
		if (on === st.on) return;
		st.on = on;
		send('pda.map_on', { on });
		if (on) { measure(); update(true); }
	}

	// ------------------------------------------------------------------------------------------------ input
	let drag = null;
	el.addEventListener('mousedown', (e) => {
		if (e.button !== 0) return;
		el.focus({ preventScroll: true });
		drag = { x: e.clientX, y: e.clientY, cx: st.cx, cy: st.cy, moved: false, target: e.target.closest('.pda-spot') };
		e.preventDefault();
	});
	window.addEventListener('mousemove', (e) => {
		if (!drag) return;
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
		if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
		if (!drag.moved) { drag.moved = true; el.classList.add('drag'); kit.tooltip.hide(); }
		st.cx = drag.cx - dx / st.s; st.cy = drag.cy - dy / st.s;
		update();
	});
	// the PDA closed with the button still down: no drag left over for the next opening
	document.addEventListener('kit:visible', (e) => { if (!e.detail && drag) { drag = null; el.classList.remove('drag'); } });
	window.addEventListener('mouseup', (e) => {
		if (!drag || e.button !== 0) return;
		const d = drag;
		drag = null;
		el.classList.remove('drag');
		if (d.moved) tut('pda.map.drag');
		if (!d.moved && d.target && d.target.dataset.k) {
			const sp = st.spots.get(d.target.dataset.k);
			if (sp) send('pda.spot_click', { id: sp.d.id, lvl: sp.d.lvl, type: sp.d.type });
		}
	});
	el.addEventListener('wheel', (e) => {
		e.preventDefault();
		const r = el.getBoundingClientRect();
		zoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top);
	}, { passive: false });
	el.addEventListener('dblclick', (e) => {
		const r = el.getBoundingClientRect();
		zoomAt(2, e.clientX - r.left, e.clientY - r.top);
	});
	el.addEventListener('keydown', (e) => {
		const step = 60 / st.s;
		const k = e.key;
		if (k === 'ArrowLeft') st.cx -= step; else if (k === 'ArrowRight') st.cx += step;
		else if (k === 'ArrowUp') st.cy -= step; else if (k === 'ArrowDown') st.cy += step;
		else if (k === '+' || k === '=') return zoomAt(1.25), e.preventDefault();
		else if (k === '-' || k === '_') return zoomAt(0.8), e.preventDefault();
		else return;
		e.preventDefault();
		update();
	});

	// tooltips: the hint of a spot, the text of a mark
	kit.tooltip.attach(el, '.pda-spot', (t) => {
		if (drag) return null;
		if (t.dataset.mark) { const mk = st.marks.find((m) => String(m.id) === t.dataset.mark); return mk && mk.text ? mk.text : null; }
		const sp = st.spots.get(t.dataset.k);
		if (!sp || !sp.d.hint) return null;
		return h('div', { style: 'max-width:420px;line-height:1.35' }, kit.gameText(sp.d.hint));
	});

	// the right button: the menu of the mods (Lua) + the user marks
	let menuRid = 0, menuAt = 0;
	async function openMenu(e) {
		if (performance.now() - menuAt < 200) return;
		menuAt = performance.now();
		const r = el.getBoundingClientRect();
		const [gx, gy] = screenToG(e.clientX - r.left, e.clientY - r.top);
		const w = fromG(gx, gy);
		const spotT = e.target.closest('.pda-spot[data-k]');
		const markT = e.target.closest('.pda-mark');
		const sp = spotT && st.spots.get(spotT.dataset.k);
		const mk = markT && st.marks.find((m) => String(m.id) === markT.dataset.mark);
		const items = [];
		if (mk) {
			items.push({ id: 'mark_rename', label: L('Переименовать метку', 'Rename the mark'), onSelect: () => renameMark(mk) });
			items.push({ id: 'mark_del', label: L('Удалить метку', 'Delete the mark'), danger: true, onSelect: () => { send('pda.mark_del', { id: mk.id }); tut('pda.mark.del'); } });
		} else if (w) {
			items.push({ id: 'mark_add', label: L('Поставить метку', 'Put a mark here'), onSelect: () => addMark(w) });
		}
		// the mods: ask Lua, wait a little
		const rid = ++menuRid;
		const lvl = sp ? sp.d.lvl : w ? w.lvl : st.cur;
		const pos = sp ? { x: sp.d.x, z: sp.d.z } : w ? { x: w.x, z: w.z } : { x: 0, z: 0 };
		send('pda.menu', { rid, id: sp ? sp.d.id : null, lvl, x: pos.x, z: pos.z, hint: sp ? sp.d.hint || '' : '' });
		const lua = await new Promise((res) => {
			const off = onPda('pda.menu', (m) => { if (m.rid === rid) { off(); res(m.items || []); } });
			setTimeout(() => { off(); res([]); }, inGame() ? 400 : 50);
		});
		if (lua.length) {
			if (items.length) items.push('-');
			for (const it of lua) items.push({ id: 'lua' + it.n, label: kit.gameTextPlain(it.label), onSelect: () => send('pda.menu_click', { rid, n: it.n }) });
		}
		if (!items.length) return;
		const lv = st.byId.get(lvl);
		const title = sp && sp.d.hint ? kit.gameTextPlain(sp.d.hint).split('\n')[0].slice(0, 60) : (lv ? lv.name : '');
		kit.contextMenu({ items, x: e.clientX, y: e.clientY, title });
	}
	const inGame = () => bridge.inGame;
	el.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(e); });
	el.addEventListener('mouseup', (e) => { if (e.button === 2 && !kit.layers.top()) openMenu(e); });

	async function addMark(w) {
		const text = await kit.prompt(L('Подпись метки', 'The text of the mark'), { title: L('Новая метка', 'A new mark'), placeholder: L('Метка', 'Mark'), ok: 'OK', cancel: L('Отмена', 'Cancel') });
		if (text == null) return;
		send('pda.mark_add', { lvl: w.lvl, x: w.x, z: w.z, text: text.trim() });
		tut('pda.mark.add');
	}
	async function renameMark(mk) {
		const text = await kit.prompt(L('Подпись метки', 'The text of the mark'), { title: L('Метка', 'Mark'), value: mk.text || '', ok: 'OK', cancel: L('Отмена', 'Cancel') });
		if (text == null) return;
		send('pda.mark_rename', { id: mk.id, text: text.trim() });
	}

	new ResizeObserver(() => { measure(); update(true); }).observe(el);

	handlers = on;
	for (const [type, m] of early.splice(0)) on[type](m);

	return {
		el, st,
		focusOn, centerActor,
		zoom: (f) => zoomAt(f),
		pan: (dx, dy) => { st.cx += dx * st.vw / st.s; st.cy += dy * st.vh / st.s; update(); },
		resetZoom: () => { if (!focusOn(st.cur)) { st.s = minS(); update(true); } },
		setOn,
		setFilter(id, on) { st.filters[id] = on; localStorage.setItem('pda.filters', JSON.stringify(st.filters)); placeAll(); },
		filter: (id) => st.filters[id] !== false,
		toG, fromG,
	};
}
