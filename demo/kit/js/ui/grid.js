// webui kit: the item grid (a Tarkov-like stash). Items take w×h cells; drag them with the mouse within a grid and
// between grids, R turns the dragged (or hovered) one; the keyboard/gamepad move a cursor, Enter/A picks an item up
// and puts it down, arrows carry it (over the edge into the next grid), Esc/B cancels. Each item may be a transparent
// window for a 3D model the game draws under the page (icons3d.js): it shows the native icon until the game says the
// model is there, and the grid's window, panels and frame go see-through while models can be drawn.
//
// itemGrid({
//   id,                  the name of the grid (the events say from/to by it)
//   cols = 10, rows = 8, the size in cells; autoRows = true: grows to fit the items (+ extraRows = 2 free rows)
//   items,               array | signal(array) | collection (state.js): { id, w, h, sec, name, cat, count, cond, icon, ... }
//   slot,                a slot of one item (equipment): { label } - any item that accepts() fills the whole box
//   accepts(item, fromGrid) -> bool             may this item land here
//   onMove({ item, from, to, x, y, rot, swap }) the TARGET grid hears every drop (also within itself): return false
//                        (or a Promise of false) to undo it. Between grids the item hides in the source and waits at
//                        its new place in the target until the data of the grids says it moved (or 3 s pass).
//   onUse(item)          double click, the gamepad Y, the key E
//   onContext(item, x, y)  the right button, the menu key, the gamepad X
//   onHover(item | null), onSelect(item)
//   onDropOutside(item)  the SOURCE grid: the item was dropped off every grid (on the world: drop it). The item is gone
//                        at once; return false / { ok: false } / a promise of those to bring it back
//   grid.kitGrid.takeOut(id) -> undo   hide an item now, before the game confirms (a menu's "drop", "use" of the last)
//   render(item, el)     more content in the item element (after the default name/count/glyph)
//   icons3d = true,      the items with a sec are 3D windows
//   layoutKey,           remember the places of the items (localStorage) under this key
//   tooltip = true       the itemTooltip component on hover
// }) -> the wrapper element (scrolls); el.kitGrid: { arrange(), place(id, x, y, rot), cursor, itemAt(x, y), grid }
import { h, glyph, clamp } from '../dom.js';
import { isSignal, effect } from '../state.js';
import { define, create } from '../registry.js';
import { icons3d } from '../icons3d.js';
import { tooltip } from './overlays.js';
import { move as focusMove } from '../focus.js';
import { game } from '../game.js';
import { tex } from '../textures.js';

const grids = new Set();
let drag = null;
let hovered = null; // { g, id }: the item under the mouse

// R: turn the item dragged with the mouse, or the hovered one in place
window.addEventListener('keydown', (e) => {
	if (e.code !== 'KeyR' || e.repeat || e.defaultPrevented) return;
	if (drag && !drag.kbd) { rotateDrag(); e.preventDefault(); return; }
	if (!drag && hovered && hovered.g.el.isConnected && !hovered.g.p.slot) {
		const it = hovered.g.byId.get(hovered.id);
		if (it) { hovered.g.rotate(it); e.preventDefault(); }
	}
});

const dims = (it, rot) => (rot ? { w: it.h || 1, h: it.w || 1 } : { w: it.w || 1, h: it.h || 1 });
const keyOf3d = (it) => `i${it.id}`;

function sourceArray(src) {
	if (!src) return [];
	if (Array.isArray(src)) return src;
	if (isSignal(src)) return src.value || [];
	if (src.version) { src.version.value; return src.values(); }
	return [];
}

define('itemGrid', (p = {}) => {
	const g = {
		id: p.id ?? `grid${grids.size + 1}`,
		p,
		cols: p.slot ? 1 : (p.cols ?? 10),
		minRows: p.slot ? 1 : (p.rows ?? 8),
		rows: 0,
		pos: new Map(),          // id -> { x, y, rot }
		els: new Map(),          // id -> element
		items: [],
		byId: new Map(),
		pendingOut: new Map(),   // id -> timer: moved out, waiting for the data
		cursor: { x: 0, y: 0 },
	};
	const slotW = p.slot ? (p.cols ?? 2) : 0, slotH = p.slot ? (p.rows ?? 2) : 0;
	const autoRows = !p.slot && p.autoRows !== false;
	const use3d = p.icons3d !== false;

	const preview = h('div', { class: 'kit-grid__preview', hidden: true });
	const cursorEl = h('div', { class: 'kit-grid__cursor' });
	const grid = h('div', {
		class: ['kit-grid', p.slot && 'kit-grid--slot'], tabindex: 0, 'data-kit-arrows': '', 'data-grid': g.id,
		'data-label': p.slot?.label ?? '',
	}, preview, cursorEl);
	const wrap = p.slot ? grid : h('div', { class: ['kit-grid-wrap', p.class] }, grid);
	if (p.slot && p.class) grid.classList.add(...p.class.split(' '));
	g.el = grid;
	g.wrap = wrap;
	grid.kitGrid = g;
	wrap.kitGrid = g;

	const cell = () => p.cell || parseFloat(getComputedStyle(grid).getPropertyValue('--kit-cell')) || 64;
	g.cell = cell;

	// ----- places
	const saved = () => {
		if (!p.layoutKey) return {};
		try { return JSON.parse(localStorage.getItem(`kit.grid.${p.layoutKey}`) || '{}'); } catch { return {}; }
	};
	const save = () => {
		if (!p.layoutKey) return;
		const o = {};
		for (const [id, v] of g.pos) if (g.byId.has(id)) o[id] = v;
		try { localStorage.setItem(`kit.grid.${p.layoutKey}`, JSON.stringify(o)); } catch { /* no storage */ }
	};

	g.occupancy = (except) => {
		const rows = Math.max(g.rows, g.minRows) + 64;
		const occ = Array.from({ length: rows }, () => new Array(g.cols).fill(null));
		for (const it of g.items) {
			const id = String(it.id);
			if (id === except || g.pendingOut.has(id)) continue;
			const ps = g.pos.get(id);
			if (!ps) continue;
			const d = dims(it, ps.rot);
			for (let r = ps.y; r < ps.y + d.h && r < occ.length; r++) for (let c = ps.x; c < ps.x + d.w && c < g.cols; c++) occ[r][c] = id;
		}
		return occ;
	};
	g.fits = (occ, x, y, w, hh, maxRows = Infinity) => {
		if (x < 0 || y < 0 || x + w > g.cols || y + hh > maxRows) return false;
		for (let r = y; r < y + hh; r++) for (let c = x; c < x + w; c++) if (occ[r]?.[c]) return false;
		return true;
	};
	const limitRows = () => (autoRows ? Infinity : g.minRows);
	g.firstFit = (occ, it, preferRot = false) => {
		for (const rot of [preferRot, !preferRot]) {
			const d = dims(it, rot);
			if (d.w > g.cols) continue;
			const maxY = autoRows ? occ.length - d.h : g.minRows - d.h;
			for (let y = 0; y <= maxY; y++) for (let x = 0; x + d.w <= g.cols; x++) {
				if (g.fits(occ, x, y, d.w, d.h, limitRows())) return { x, y, rot };
			}
		}
		return null;
	};
	const mark = (occ, id, ps, it) => {
		const d = dims(it, ps.rot);
		for (let r = ps.y; r < ps.y + d.h; r++) {
			while (occ.length <= r) occ.push(new Array(g.cols).fill(null));
			for (let c = ps.x; c < ps.x + d.w; c++) occ[r][c] = id;
		}
	};

	// keep the places of the known items, give the new ones the first free place (big items first)
	g.layout = (repack = false) => {
		if (p.slot) { g.rows = 1; return; }
		const occ = Array.from({ length: g.minRows }, () => new Array(g.cols).fill(null));
		const mem = repack ? {} : saved();
		const rest = [];
		for (const it of g.items) {
			const id = String(it.id);
			if (g.pendingOut.has(id)) continue;
			let ps = repack ? null : (g.pos.get(id) || mem[id]);
			if (ps) {
				const d = dims(it, ps.rot);
				if (g.fits(occ, ps.x, ps.y, d.w, d.h, autoRows ? Infinity : g.minRows)) { g.pos.set(id, ps); mark(occ, id, ps, it); continue; }
			}
			rest.push(it);
		}
		rest.sort((a, b) => (b.w * b.h) - (a.w * a.h) || (b.h - a.h));
		for (const it of rest) {
			const id = String(it.id);
			const ps = g.firstFit(occ, it) || { x: 0, y: occ.length, rot: false };
			g.pos.set(id, ps);
			mark(occ, id, ps, it);
		}
		let used = 0;
		for (const it of g.items) {
			const ps = g.pos.get(String(it.id));
			if (ps && !g.pendingOut.has(String(it.id))) used = Math.max(used, ps.y + dims(it, ps.rot).h);
		}
		g.rows = autoRows ? Math.max(g.minRows, used + (p.extraRows ?? 2)) : g.minRows;
		save();
	};

	// ----- drawing (only the items that changed)
	const fillItem = (el, it, ps) => {
		el.kitRot = !!ps?.rot;
		const has3d = use3d && it.sec && icons3d.hasModel(it.sec);
		el.className = ['kit-item', `kit-cat-${it.cat || 'misc'}`, has3d && 'kit-item--3d', ps?.rot && 'kit-item--rot',
			g.selected === String(it.id) && 'kit-item--selected', it.className].filter(Boolean).join(' ');
		el.replaceChildren();
		const iconUrl = game.icon(it);
		if (iconUrl) {
			// the native icon, unturned, fit into the box of the item (turned -90deg for a turned item); a glyph until it loads
			const c = cell();
			const w = it.w || 1, hh = it.h || 1;
			const rot = !p.slot && !!ps?.rot;
			const boxW = p.slot ? slotW * c : (rot ? hh : w) * c, boxH = p.slot ? slotH * c : (rot ? w : hh) * c;
			const availW = rot ? boxH : boxW, availH = rot ? boxW : boxH;
			const s = Math.min(availW / w, availH / hh) * 0.94;
			const img = h('img', { class: 'kit-item__img', alt: '', draggable: 'false', style: { width: `${w * s}px`, height: `${hh * s}px` } });
			img.onload = () => el.classList.add('kit-item--img');
			img.onerror = () => { img.remove(); el.classList.remove('kit-item--img'); };
			img.src = iconUrl;
			el.append(img);
		}
		el.append(h('div', { class: 'kit-item__glyph', text: glyph(it.name) }));
		el.append(h('div', { class: 'kit-item__name', text: it.short ?? it.name ?? '' }));
		const count = it.count ?? it.uses;
		if (count != null && count !== 1) el.append(h('div', { class: 'kit-item__count', text: count }));
		if (it.mag) el.append(h('div', { class: 'kit-item__count', text: `${it.mag.n}/${it.mag.max}` }));
		if (it.cond != null && it.cat !== 'ammo') {
			const f = clamp(it.cond, 0, 1);
			const bar = h('i', { style: { height: `${f * 100}%`, background: f < 0.25 ? 'var(--kit-bad)' : f < 0.5 ? 'var(--kit-warn)' : 'var(--kit-good)' } });
			el.append(h('div', { class: 'kit-item__cond' }, bar));
		}
		if (it.badge) el.append(h('div', { class: 'kit-item__badge', text: it.badge }));
		p.render?.(it, el);
		if (has3d) icons3d.add(keyOf3d(it), el, { sec: it.sec, rot: !!ps?.rot, clip: p.slot ? null : wrap });
		else icons3d.remove(keyOf3d(it));
	};
	const placeEl = (el, it, ps) => {
		const c = cell();
		if (p.slot) {
			el.style.left = '0px'; el.style.top = '0px';
			el.style.width = `${slotW * c}px`; el.style.height = `${slotH * c}px`;
			return;
		}
		const d = dims(it, ps.rot);
		el.style.left = `${ps.x * c}px`;
		el.style.top = `${ps.y * c}px`;
		el.style.width = `${d.w * c}px`;
		el.style.height = `${d.h * c}px`;
	};
	g.render = (changed = null) => {
		const c = cell();
		grid.style.width = `${(p.slot ? slotW : g.cols) * c}px`;
		grid.style.height = `${(p.slot ? slotH : g.rows) * c}px`;
		// models are drawn under the page: this grid and what holds it paint nothing under the cells (css)
		wrap.classList.toggle('kit-grid-wrap--3d', use3d && icons3d.active);
		const seen = new Set();
		for (const it of g.items) {
			const id = String(it.id);
			// taken out (dropped, moved away) and waiting for the data: hidden now, its model goes in the same frame
			if (g.pendingOut.has(id)) { const e = g.els.get(id); if (e && !e.hidden) icons3d.remove(keyOf3d(it), { veil: true }); if (e) e.hidden = true; continue; }
			if (drag && String(drag.item.id) === id && drag.from === g) { seen.add(id); continue; }
			seen.add(id);
			const ps = g.pos.get(id) || { x: 0, y: 0, rot: false };
			let el = g.els.get(id);
			if (!el) {
				el = h('div', { 'data-id': id });
				g.els.set(id, el);
				el.kitItem = null;
			}
			if (el.parentNode !== grid) grid.append(el);
			if (el.hidden) { el.hidden = false; el.kitItem = null; } // back (an undo): filled again, its 3D window too
			if (el.kitItem !== it || (changed && changed.has(id))) { el.kitItem = it; fillItem(el, it, ps); }
			const key = `${ps.x},${ps.y},${ps.rot ? 1 : 0},${c}`;
			if (el.kitPlace !== key) {
				if (el.kitRot !== !!ps.rot) { el.kitRot = !!ps.rot; fillItem(el, it, ps); }
				el.kitPlace = key; placeEl(el, it, ps); el.classList.toggle('kit-item--rot', !!ps.rot); icons3d.update(keyOf3d(it), { rot: !!ps.rot });
			}
		}
		for (const [id, el] of g.els) {
			if (seen.has(id) || g.pendingOut.has(id)) continue;
			if (drag && String(drag.item.id) === id && drag.from === g) continue;
			icons3d.remove(`i${id}`, { veil: !el.hidden }); // gone from the data while shown: its model is covered till it goes
			el.remove();
			g.els.delete(id);
		}
		grid.classList.toggle('kit-grid--busy', p.slot ? g.items.length > 0 : false);
		drawCursor();
		icons3d.dirty();
	};


	// ----- hit tests
	g.cellAt = (cx, cy) => {
		const r = grid.getBoundingClientRect();
		const c = cell();
		return { x: Math.floor((cx - r.left) / c), y: Math.floor((cy - r.top) / c) };
	};
	g.itemAt = (x, y) => {
		if (p.slot) return g.items.find((it) => !g.pendingOut.has(String(it.id))) || null;
		for (const it of g.items) {
			const id = String(it.id);
			const ps = g.pos.get(id);
			if (!ps || g.pendingOut.has(id)) continue;
			const d = dims(it, ps.rot);
			if (x >= ps.x && x < ps.x + d.w && y >= ps.y && y < ps.y + d.h) return it;
		}
		return null;
	};
	const itemOfEvent = (e) => {
		const el = e.target.closest?.('.kit-item');
		if (el && grid.contains(el)) return g.byId.get(el.dataset.id) || null;
		const c = g.cellAt(e.clientX, e.clientY);
		return g.itemAt(c.x, c.y);
	};

	// ----- the keyboard cursor
	function drawCursor() {
		const c = cell();
		let w = 1, hh = 1, x = g.cursor.x, y = g.cursor.y;
		if (p.slot) { x = 0; y = 0; w = slotW; hh = slotH; }
		else if (drag && drag.kbd && drag.target === g) {
			const d = dims(drag.item, drag.rot);
			w = d.w; hh = d.h; x = drag.gx; y = drag.gy;
		} else {
			const it = g.itemAt(x, y);
			if (it) { const ps = g.pos.get(String(it.id)); const d = dims(it, ps.rot); x = ps.x; y = ps.y; w = d.w; hh = d.h; }
		}
		cursorEl.style.transform = `translate(${x * c}px, ${y * c}px)`;
		cursorEl.style.width = `${w * c}px`;
		cursorEl.style.height = `${hh * c}px`;
	}
	g.cursorRect = () => cursorEl.getBoundingClientRect();
	g.drawCursor = drawCursor;
	grid.kitCursorRect = () => {
		const it = p.slot ? g.itemAt(0, 0) : g.itemAt(g.cursor.x, g.cursor.y);
		const el = it && g.els.get(String(it.id));
		return (el && !el.hidden ? el : cursorEl).getBoundingClientRect();
	};
	const scrollCursorIntoView = () => {
		if (p.slot) return;
		const c = cell();
		const top = g.cursor.y * c, bottom = top + c;
		if (top < wrap.scrollTop) wrap.scrollTop = top;
		else if (bottom > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = bottom - wrap.clientHeight + 4;
	};

	// ----- the mouse
	grid.addEventListener('mousedown', (e) => {
		if (e.button !== 0 || drag) return;
		const it = itemOfEvent(e);
		if (!it) return;
		const el = g.els.get(String(it.id));
		const r = el.getBoundingClientRect();
		const ps = g.pos.get(String(it.id)) || { x: 0, y: 0, rot: false };
		select(it);
		pressed = { it, el, sx: e.clientX, sy: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, rot: ps.rot, w: r.width, hh: r.height };
		e.preventDefault();
		grid.focus({ preventScroll: true });
	});
	let pressed = null;
	window.addEventListener('mousemove', (e) => {
		if (pressed && !drag && Math.hypot(e.clientX - pressed.sx, e.clientY - pressed.sy) > 4) {
			lastMouse = { x: e.clientX, y: e.clientY };
			startDrag(g, pressed.it, pressed.el, { dx: pressed.dx, dy: pressed.dy, rot: pressed.rot, slotSize: p.slot ? { w: pressed.w, h: pressed.hh } : null });
			pressed = null;
		}
	});
	window.addEventListener('mouseup', () => { pressed = null; });
	grid.addEventListener('dblclick', (e) => { const it = itemOfEvent(e); if (it) p.onUse?.(it); });
	grid.addEventListener('contextmenu', (e) => {
		e.preventDefault();
		if (drag) return;
		const it = itemOfEvent(e);
		if (it) { select(it); tooltip.hide(); p.onContext?.(it, e.clientX, e.clientY); }
	});
	// an off-screen browser may give no contextmenu event: the right button's mouseup opens it too
	let ctxAt = 0;
	grid.addEventListener('contextmenu', () => { ctxAt = performance.now(); }, true);
	grid.addEventListener('mouseup', (e) => {
		if (e.button !== 2 || drag) return;
		setTimeout(() => {
			if (performance.now() - ctxAt < 300) return;
			const it = itemOfEvent(e);
			if (it) { select(it); p.onContext?.(it, e.clientX, e.clientY); }
		}, 30);
	});
	let hoverId = null;
	grid.addEventListener('mouseover', (e) => {
		if (drag) return;
		const el = e.target.closest('.kit-item');
		const id = el ? el.dataset.id : null;
		if (id === hoverId) return;
		hoverId = id;
		hovered = id ? { g, id } : null;
		const it = id ? g.byId.get(id) : null;
		icons3d.hover(it ? keyOf3d(it) : null);
		p.onHover?.(it || null);
	});
	grid.addEventListener('mouseleave', () => { if (hoverId) { hoverId = null; hovered = null; icons3d.hover(null); p.onHover?.(null); } });
	if (p.tooltip !== false) {
		tooltip.attach(grid, '.kit-item', (t) => (drag ? null : create('itemTooltip', g.byId.get(t.dataset.id) || {})));
	}

	function select(it) {
		const id = it ? String(it.id) : null;
		if (g.selected === id) return;
		const old = g.selected && g.els.get(g.selected);
		if (old) old.classList.remove('kit-item--selected');
		g.selected = id;
		const el = id && g.els.get(id);
		if (el) el.classList.add('kit-item--selected');
		if (it && !p.slot) { const ps = g.pos.get(id); if (ps) { g.cursor.x = ps.x; g.cursor.y = ps.y; drawCursor(); } }
		p.onSelect?.(it);
	}
	g.select = select;

	// ----- the keyboard / gamepad
	grid.addEventListener('keydown', (e) => {
		const k = e.key;
		if (drag && drag.kbd) {
			e.stopPropagation();
			if (k === 'Escape') { endDrag(false); e.preventDefault(); return; }
			if (k === 'Enter' || k === ' ') { endDrag(true); e.preventDefault(); return; }
			if (k === 'r' || k === 'R' || e.code === 'KeyR') { rotateDrag(); e.preventDefault(); return; }
			const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
			if (dir) { carry(dir[0], dir[1]); e.preventDefault(); }
			return;
		}
		const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
		if (dir) {
			if (p.slot) { if (focusMove(dir[0], dir[1])) e.preventDefault(); return; }
			// from an item, step past its edge
			const cur = g.itemAt(g.cursor.x, g.cursor.y);
			let x = g.cursor.x, y = g.cursor.y;
			if (cur) {
				const ps = g.pos.get(String(cur.id)); const d = dims(cur, ps.rot);
				x = dir[0] > 0 ? ps.x + d.w : dir[0] < 0 ? ps.x - 1 : x;
				y = dir[1] > 0 ? ps.y + d.h : dir[1] < 0 ? ps.y - 1 : y;
			} else { x += dir[0]; y += dir[1]; }
			if (x < 0 || x >= g.cols || y < 0 || y >= g.rows) {
				if (focusMove(dir[0], dir[1])) e.preventDefault();
				return;
			}
			g.cursor.x = x; g.cursor.y = y;
			const it = g.itemAt(x, y);
			if (it) select(it); else drawCursor();
			scrollCursorIntoView();
			if (it) tooltip.show(create('itemTooltip', it), g.els.get(String(it.id)) || cursorEl); else tooltip.hide();
			icons3d.hover(it ? keyOf3d(it) : null);
			e.preventDefault();
			return;
		}
		const it = p.slot ? g.itemAt(0, 0) : g.itemAt(g.cursor.x, g.cursor.y);
		if ((k === 'Enter' || k === ' ') && it) {
			const el = g.els.get(String(it.id));
			const ps = g.pos.get(String(it.id)) || { rot: false };
			startDrag(g, it, el, { dx: 0, dy: 0, rot: ps.rot, kbd: true });
			e.preventDefault();
			e.stopPropagation();
		} else if ((k === 'e' || k === 'E' || e.code === 'KeyE') && it) {
			p.onUse?.(it);
		} else if ((e.code === 'KeyR') && it && !p.slot) {
			rotateInPlace(it);
			e.preventDefault();
		}
	});
	grid.addEventListener('kit:pad-y', () => { const it = p.slot ? g.itemAt(0, 0) : g.itemAt(g.cursor.x, g.cursor.y); if (it) p.onUse?.(it); });
	grid.addEventListener('focus', () => { drawCursor(); });
	grid.addEventListener('blur', () => { if (!drag) tooltip.hide(); });

	function rotateInPlace(it) {
		const id = String(it.id);
		const ps = g.pos.get(id);
		if (!ps || it.w === it.h) return;
		const d = dims(it, !ps.rot);
		if (!g.fits(g.occupancy(id), ps.x, ps.y, d.w, d.h, limitRows())) return;
		g.pos.set(id, { ...ps, rot: !ps.rot });
		if (autoRows) g.layout();
		save();
		g.render();
		p.onMove?.({ item: it, from: g, to: g, x: ps.x, y: ps.y, rot: !ps.rot, rotate: true });
	}
	g.rotate = rotateInPlace;


	g.arrange = () => { g.pos.clear(); g.layout(true); g.render(); };
	g.place = (id, x, y, rot = false) => { g.pos.set(String(id), { x, y, rot }); g.layout(); g.render(); };
	g.refresh = () => { for (const el of g.els.values()) el.kitItem = null; g.render(); };
	// an item leaves this grid now, before the game confirms (drop, use, sell): hidden at once; the data removing it
	// confirms, else it comes back after `wait` ms. -> undo() (brings it back at once)
	g.takeOut = (id, wait = 3000) => {
		id = String(id);
		clearTimeout(g.pendingOut.get(id));
		g.pendingOut.set(id, setTimeout(() => { g.pendingOut.delete(id); g.layout(); g.render(); }, wait));
		if (g.selected === id) g.selected = null;
		g.layout();
		g.render();
		return () => {
			if (!g.pendingOut.has(id)) return;
			clearTimeout(g.pendingOut.get(id));
			g.pendingOut.delete(id);
			g.layout();
			g.render();
		};
	};
	wrap.addEventListener('scroll', () => { icons3d.dirty(); tooltip.hide(); }, { passive: true });
	// the game textures came (icons): draw the items again
	tex.ready.then((ok) => { if (ok) g.refresh(); });
	// the data: every change of the items redraws only what changed
	effect(() => {
		const arr = sourceArray(p.items);
		g.items = p.slot ? arr.slice(0, 1) : arr;
		g.byId = new Map(g.items.map((it) => [String(it.id), it]));
		for (const [id, t] of g.pendingOut) if (!g.byId.has(id)) { clearTimeout(t); g.pendingOut.delete(id); }
		for (const id of [...g.pos.keys()]) if (!g.byId.has(id) && !(drag && String(drag.item.id) === id)) g.pos.delete(id);
		g.layout();
		g.render();
	});
	icons3d.onNoModel(() => { for (const el of g.els.values()) el.kitItem = null; g.render(); });
	grids.add(g);
	return wrap;
});

// ------------------------------------------------------------------------------------------------- drag and drop
function startDrag(from, item, el, { dx, dy, rot, kbd = false, slotSize = null }) {
	const c = from.cell();
	tooltip.hide();
	drag = { from, item, el, dx, dy, rot, kbd, target: kbd ? from : null, gx: 0, gy: 0, ok: false, swap: null };
	if (kbd) {
		const ps = from.pos.get(String(item.id)) || { x: 0, y: 0 };
		drag.gx = from.p.slot ? 0 : ps.x;
		drag.gy = from.p.slot ? 0 : ps.y;
		from.el.classList.add('kit-grid--carry');
	}
	// where it is on the screen now: it becomes position: fixed in the body, and its left/top must be screen coordinates
	// in that same frame (else the item, and its 3D model, sits one frame at its grid offsets - up and left)
	const r0 = el.getBoundingClientRect();
	el.classList.add('kit-item--dragging');
	const d = dims(item, rot);
	el.style.width = `${d.w * c}px`;
	el.style.height = `${d.h * c}px`;
	if (slotSize && !kbd) { drag.dx = Math.min(dx, d.w * c / 2); drag.dy = Math.min(dy, d.h * c / 2); }
	el.style.left = `${kbd ? r0.left : (lastMouse.x || r0.left + drag.dx) - drag.dx}px`;
	el.style.top = `${kbd ? r0.top : (lastMouse.y || r0.top + drag.dy) - drag.dy}px`;
	document.body.append(el);
	icons3d.update(keyOf3d(item), { rot: !!rot });
	if (kbd) carryPaint(); else window.addEventListener('mousemove', onDragMove);
	window.addEventListener('mouseup', onDragUp);
}

let lastMouse = { x: 0, y: 0 };
function onDragMove(e) {
	lastMouse = { x: e.clientX, y: e.clientY };
	const d = drag;
	if (!d || d.kbd) return;
	const left = e.clientX - d.dx, top = e.clientY - d.dy;
	d.el.style.left = `${left}px`;
	d.el.style.top = `${top}px`;
	const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.kit-grid');
	const t = under?.kitGrid || null;
	setTarget(t);
	if (t) {
		const r = t.el.getBoundingClientRect();
		const c = t.cell();
		d.gx = Math.round((left - r.left) / c);
		d.gy = Math.round((top - r.top) / c);
		evaluate();
	}
	icons3d.dirty();
}
function onDragUp(e) {
	if (!drag || drag.kbd) return;
	if (e.button !== 0) return;
	endDrag(drag.ok || !drag.target);
}

function setTarget(t) {
	const d = drag;
	if (d.target === t) return;
	if (d.target) { d.target.el.querySelector('.kit-grid__preview').hidden = true; d.target.el.classList.remove('kit-grid--target'); }
	d.target = t;
	d.ok = false;
}

// can the dragged item land at target (gx, gy)
function evaluate() {
	const d = drag, t = d.target;
	const pv = t.el.querySelector('.kit-grid__preview');
	const item = d.item;
	const accepts = t.p.accepts ? t.p.accepts(item, d.from) !== false : true;
	const c = t.cell();
	d.swap = null;
	if (t.p.slot) {
		const other = t.items.find((x) => String(x.id) !== String(item.id) && !t.pendingOut.has(String(x.id)));
		d.ok = accepts;
		d.swap = other || null;
		d.gx = 0; d.gy = 0;
		pv.style.transform = 'translate(0,0)';
		pv.style.width = `${t.el.clientWidth}px`;
		pv.style.height = `${t.el.clientHeight}px`;
	} else {
		const dd = dims(item, d.rot);
		d.gx = clamp(d.gx, 0, Math.max(0, t.cols - dd.w));
		d.gy = Math.max(0, d.gy);
		const occ = t.occupancy(String(item.id));
		const maxRows = t.p.autoRows === false ? t.minRows : t.rows + 1;
		d.ok = accepts && t.fits(occ, d.gx, d.gy, dd.w, dd.h, maxRows);
		pv.style.transform = `translate(${d.gx * c}px, ${d.gy * c}px)`;
		pv.style.width = `${dd.w * c}px`;
		pv.style.height = `${dd.h * c}px`;
	}
	pv.hidden = false;
	pv.classList.toggle('kit-grid__preview--bad', !d.ok);
	pv.classList.toggle('kit-grid__preview--swap', d.ok && !!d.swap);
	t.el.classList.toggle('kit-grid--target', d.ok && t !== d.from);
}

function rotateDrag() {
	const d = drag;
	if (!d || d.item.w === d.item.h) return;
	d.rot = !d.rot;
	const c = (d.target || d.from).cell();
	const dd = dims(d.item, d.rot);
	d.el.style.width = `${dd.w * c}px`;
	d.el.style.height = `${dd.h * c}px`;
	[d.dx, d.dy] = [d.dy, d.dx];
	icons3d.update(keyOf3d(d.item), { rot: d.rot });
	if (d.kbd) carryPaint();
	else onDragMove({ clientX: lastMouse.x || d.el.getBoundingClientRect().left + d.dx, clientY: lastMouse.y || d.el.getBoundingClientRect().top + d.dy });
}

// the keyboard: the item over the target cell
function carryPaint() {
	const d = drag, t = d.target;
	const r = t.el.getBoundingClientRect();
	const c = t.cell();
	evaluate();
	d.el.style.left = `${r.left + d.gx * c}px`;
	d.el.style.top = `${r.top + d.gy * c}px`;
	t.cursor.x = d.gx; t.cursor.y = d.gy;
	t.drawCursor();
	// keep it in view
	if (!t.p.slot) {
		const wrap = t.wrap;
		const top = d.gy * c, bottom = top + dims(d.item, d.rot).h * c;
		if (top < wrap.scrollTop) wrap.scrollTop = top;
		else if (bottom > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = bottom - wrap.clientHeight + 4;
		const r2 = t.el.getBoundingClientRect();
		d.el.style.left = `${r2.left + d.gx * c}px`;
		d.el.style.top = `${r2.top + d.gy * c}px`;
	}
	icons3d.dirty();
}

function carry(dx, dy) {
	const d = drag, t = d.target;
	const dd = dims(d.item, d.rot);
	const nx = d.gx + dx, ny = d.gy + dy;
	const outside = t.p.slot || nx < 0 || ny < 0 || nx + dd.w > t.cols || (t.p.autoRows === false ? ny + dd.h > t.minRows : ny > t.rows);
	if (!outside) { d.gx = nx; d.gy = ny; carryPaint(); return; }
	// over the edge: the nearest grid that way
	const a = t.el.getBoundingClientRect();
	let best = null, bestScore = Infinity;
	for (const o of grids) {
		if (o === t || !o.el.isConnected) continue;
		const b = o.el.getBoundingClientRect();
		if (!b.width) continue;
		const along = dx > 0 ? b.left - a.right : dx < 0 ? a.left - b.right : dy > 0 ? b.top - a.bottom : a.top - b.bottom;
		if (along < -4) continue;
		const across = dx ? Math.abs((b.top + b.bottom) / 2 - (a.top + a.bottom) / 2) : Math.abs((b.left + b.right) / 2 - (a.left + a.right) / 2);
		const score = along + across * 2;
		if (score < bestScore) { bestScore = score; best = o; }
	}
	if (!best) return;
	setTarget(best);
	d.gx = dx > 0 ? 0 : dx < 0 ? Math.max(0, best.cols - dd.w) : clamp(d.gx, 0, Math.max(0, best.cols - dd.w));
	d.gy = dy > 0 ? 0 : dy < 0 ? Math.max(0, (best.p.slot ? 0 : best.rows - dd.h)) : clamp(d.gy, 0, Math.max(0, best.rows - dd.h));
	t.el.classList.remove('kit-grid--carry');
	best.el.classList.add('kit-grid--carry');
	best.el.focus({ preventScroll: true });
	carryPaint();
}

function endDrag(drop) {
	const d = drag;
	if (!d) return;
	window.removeEventListener('mousemove', onDragMove);
	window.removeEventListener('mouseup', onDragUp);
	const { from, item, el } = d;
	const t = d.target;
	const id = String(item.id);
	if (t) { t.el.querySelector('.kit-grid__preview').hidden = true; t.el.classList.remove('kit-grid--target', 'kit-grid--carry'); }
	from.el.classList.remove('kit-grid--carry');
	// thrown out: its model is where the item was dragged to - covered there (not at the spot it goes back to)
	if (drop && !t && !d.kbd && from.p.onDropOutside) icons3d.remove(keyOf3d(item), { veil: true });
	el.classList.remove('kit-item--dragging');
	el.style.left = el.style.top = '';
	el.kitPlace = null;
	drag = null;
	if (drop && !t && !d.kbd && from.p.onDropOutside) {
		// dropped off every grid (on the world): gone at once (optimistic), the source does it (drop it on the ground);
		// false / a rejected promise / { ok: false } brings it back, the data confirms (or 3 s pass and it comes back)
		const undo = from.takeOut(id);
		let res;
		try { res = from.p.onDropOutside(item); } catch (err) { console.error(err); res = false; }
		const bad = (r) => r === false || (r && typeof r === 'object' && r.ok === false);
		if (bad(res)) undo();
		else if (res && typeof res.then === 'function') res.then((r) => { if (bad(r)) undo(); }, () => undo());
		return;
	}
	if (!drop || !t || !d.ok) {
		from.render();
		if (d.kbd) from.el.focus({ preventScroll: true });
		return;
	}
	const ev = { item, from, to: t, fromId: from.id, toId: t.id, x: d.gx, y: d.gy, rot: d.rot, swap: d.swap };
	const old = from.pos.get(id);
	if (t === from) {
		from.pos.set(id, { x: d.gx, y: d.gy, rot: d.rot });
		from.layout();
		from.render();
	} else {
		t.pos.set(id, { x: d.gx, y: d.gy, rot: d.rot });
		el.remove();
		from.els.delete(id);
		from.pendingOut.set(id, setTimeout(() => { from.pendingOut.delete(id); from.layout(); from.render(); }, 3000));
		from.layout();
		from.render();
		t.render();
	}
	if (d.kbd) t.el.focus({ preventScroll: true });
	const undo = () => {
		if (t === from) { if (old) from.pos.set(id, old); from.layout(); from.render(); return; }
		clearTimeout(from.pendingOut.get(id));
		from.pendingOut.delete(id);
		t.pos.delete(id);
		if (old) from.pos.set(id, old);
		from.layout(); from.render(); t.render();
	};
	let res;
	try { res = t.p.onMove ? t.p.onMove(ev) : undefined; } catch (err) { console.error(err); res = false; }
	if (res === false) undo();
	else if (res && typeof res.then === 'function') res.then((ok) => { if (ok === false) undo(); }, () => undo());
}

export const gridApi = {
	all: () => [...grids],
	byId: (id) => [...grids].find((g) => g.id === id) || null,
	get dragging() { return drag ? { item: drag.item, from: drag.from.id } : null; },
	cancel: () => endDrag(false),
};
