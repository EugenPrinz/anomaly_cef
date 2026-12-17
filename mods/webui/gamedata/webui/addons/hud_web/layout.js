// hud_web: where each element of the HUD is, and the editor that moves it.
//
// An element is placed by an ANCHOR to the screen: ax = l | c | r, ay = t | c | b, and an offset (x, y) in CSS px from
// that edge (from the centre for c). The page is always 1080 CSS px tall; its width follows the aspect (1920 at 16:9,
// 2520 at 21:9, 1440 at 4:3), so an element anchored to the right edge stays at the right edge at any resolution.
// s - the scale (0.5..2.5, from the anchor corner), hidden - not shown.
//
// The layout of the player is kept in the addon's storage (in the save: game.storage 'layout') and mirrored to
// localStorage (a new save starts with the layout the player made last). Saved: { v: 1, items: { id: {ax, ay, x, y, s,
// hidden} }, snap }. Only what differs from the defaults is meaningful; a missing item takes its default.
//
// The editor (edit(true)): a grid, a frame over each element; drag to move (snaps to the grid, the screen edges and its
// centre lines; the anchor is the third of the screen the element ends up in), the wheel scales, right click or H
// hides / shows, a double click resets one element; the panel resets all and closes the editor.
import kit, { h, game } from '/kit/js/kit.js';

const LS_KEY = 'hud_web.layout';
const KEY = 'layout';
const GRID = 10;            // px
const SNAP = 12;            // px: the edges and the centre lines catch within this
const MIN_S = 0.5, MAX_S = 2.5;

export function createLayout({ root, onEditDone }) {
	const items = new Map();   // id -> { id, el, def, label, cur, frame }
	let snap = true;
	let editing = false;
	let saveTimer = 0;
	const W = () => root.clientWidth || window.innerWidth;
	const H = () => root.clientHeight || window.innerHeight;

	// ------------------------------------------------------------------------------------------------- placing
	const size = (it) => ({ w: it.el.offsetWidth, h: it.el.offsetHeight });

	// the box on the screen (scaled) of an item at its layout
	function boxOf(it, c = it.cur) {
		const { w, h: hh } = size(it);
		const sw = w * c.s, sh = hh * c.s;
		const left = c.ax === 'l' ? c.x : c.ax === 'r' ? W() - c.x - sw : W() / 2 + c.x - sw / 2;
		const top = c.ay === 't' ? c.y : c.ay === 'b' ? H() - c.y - sh : H() / 2 + c.y - sh / 2;
		return { left, top, w: sw, h: sh };
	}

	function apply(it) {
		const c = it.cur;
		const b = boxOf(it);
		const { w, h: hh } = size(it);
		// the element keeps its own size and is scaled from its top left: left/top are those of the scaled box
		it.el.style.left = `${Math.round(b.left)}px`;
		it.el.style.top = `${Math.round(b.top)}px`;
		it.el.style.transform = c.s !== 1 ? `scale(${c.s})` : '';
		it.el.style.transformOrigin = '0 0';
		it.el.classList.toggle('hud-off', !!c.hidden);
		if (it.frame) {
			Object.assign(it.frame.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${Math.max(b.w, 24)}px`, height: `${Math.max(b.h, 16)}px` });
			it.frame.classList.toggle('is-hidden', !!c.hidden);
			it.frame.dataset.anchor = `${c.ay}${c.ax}`;
		}
		void w; void hh;
	}
	const applyAll = () => items.forEach(apply);

	// the layout from a box on the screen: the anchor by where its centre is, the offset from that edge
	function fromBox(it, left, top, s) {
		const sw = it.el.offsetWidth * s, sh = it.el.offsetHeight * s;
		const cx = left + sw / 2, cy = top + sh / 2;
		const ax = cx < W() / 3 ? 'l' : cx > (W() * 2) / 3 ? 'r' : 'c';
		const ay = cy < H() / 3 ? 't' : cy > (H() * 2) / 3 ? 'b' : 'c';
		const x = ax === 'l' ? left : ax === 'r' ? W() - left - sw : cx - W() / 2;
		const y = ay === 't' ? top : ay === 'b' ? H() - top - sh : cy - H() / 2;
		return { ...it.cur, ax, ay, x: Math.round(x), y: Math.round(y), s };
	}

	// ----------------------------------------------------------------------------------------------- the storage
	function snapshot() {
		const out = {};
		items.forEach((it) => { out[it.id] = { ...it.cur }; });
		return { v: 1, items: out, snap };
	}
	function save() {
		changed = true;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(async () => {
			const data = snapshot();
			try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch { /* none */ }
			try { await game.storage.set(KEY, data); } catch (e) { console.warn('hud_web: the layout is not saved in the game', e?.code || e); }
		}, 400);
	}
	const valid = (c) => c && 'lcr'.includes(c.ax) && 'tcb'.includes(c.ay) && Number.isFinite(c.x) && Number.isFinite(c.y);
	function use(data) {
		if (!data || typeof data !== 'object' || !data.items) return false;
		items.forEach((it) => {
			const c = data.items[it.id];
			it.cur = valid(c) ? { ...it.def, ...c, s: Math.min(MAX_S, Math.max(MIN_S, Number(c.s) || 1)) } : { ...it.def };
		});
		if (typeof data.snap === 'boolean') snap = data.snap;
		applyAll();
		return true;
	}
	// at once, no game round trip: the last layout of the player (localStorage), else the defaults. The first paint never
	// waits for the game (in a level load its first answers come a second or more later)
	let changed = false;   // the player moved something since the page loaded
	function loadLocal() {
		let data = null;
		try { data = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { data = null; }
		if (!use(data)) applyAll();
	}
	// then the layout of this save, when the game answers (not over what the player changed meanwhile)
	async function loadGame() {
		let data = null;
		try { data = await game.storage.get(KEY); } catch (e) { console.warn('hud_web: no layout from the game', e?.code || e); return; }
		if (!data || changed) return;
		if (JSON.stringify(data) === JSON.stringify(snapshot())) return;
		use(data);
		try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch { /* none */ }
	}

	// --------------------------------------------------------------------------------------------------- the API
	function add(id, el, def, label) {
		const it = { id, el, def: { s: 1, hidden: false, ...def }, label, cur: null, frame: null };
		it.cur = { ...it.def };
		el.classList.add('hud-el');
		el.dataset.hud = id;
		items.set(id, it);
		root.append(el);
		apply(it);
		// its size changes with the data (a weapon appears, the belt grows): place it again (its anchor edge stays)
		new ResizeObserver(() => apply(it)).observe(el);
		return it;
	}
	function reset(id) {
		const it = items.get(id);
		if (!it) return;
		it.cur = { ...it.def };
		apply(it);
		save();
	}
	function resetAll() { items.forEach((it) => { it.cur = { ...it.def }; }); applyAll(); save(); }
	window.addEventListener('resize', applyAll);

	// --------------------------------------------------------------------------------------------------- the editor
	const layer = h('div', { class: 'hud-editor' });
	const guideV = h('div', { class: 'hud-guide hud-guide--v' });
	const guideH = h('div', { class: 'hud-guide hud-guide--h' });
	const snapBtn = kit.ui.button({ label: 'Привязка: вкл', size: 'sm', onClick: () => { snap = !snap; syncPanel(); save(); } });
	const panel = h('div', { class: 'hud-editor__panel' },
		h('div', { class: 'hud-editor__title', text: 'Раскладка HUD' }),
		h('div', { class: 'hud-editor__hint', text: 'Тянуть — двигать · колесо — размер · ПКМ или H — скрыть/показать · двойной клик — вернуть элемент · Esc — выйти' }),
		h('div', { class: 'hud-editor__row' },
			snapBtn,
			kit.ui.button({ label: 'Сбросить всё', size: 'sm', onClick: resetAll }),
			kit.ui.button({ label: 'Готово', size: 'sm', variant: 'primary', onClick: () => onEditDone?.() })));
	// where the pointer is (px of the page): every move of the mouse in the editor shows on the next frame
	const cursor = h('div', { class: 'hud-cursor' });
	layer.addEventListener('pointermove', (e) => {
		cursor.style.transform = `translate3d(${e.clientX + 14}px,${e.clientY + 16}px,0)`;
		cursor.textContent = `${Math.round(e.clientX)}, ${Math.round(e.clientY)}`;
	});
	layer.append(guideV, guideH, panel, cursor);
	function syncPanel() {
		snapBtn.querySelector('.kit-btn__label').textContent = `Привязка: ${snap ? 'вкл' : 'выкл'}`;
		layer.classList.toggle('no-grid', !snap);
	}

	let hover = null;
	function makeFrame(it) {
		const f = h('div', { class: 'hud-frame' }, h('span', { class: 'hud-frame__label', text: it.label }));
		f.addEventListener('pointerenter', () => { hover = it; });
		f.addEventListener('pointerleave', () => { if (hover === it) hover = null; });
		f.addEventListener('dblclick', (e) => { e.preventDefault(); reset(it.id); });
		f.addEventListener('contextmenu', (e) => { e.preventDefault(); toggleHidden(it); });
		f.addEventListener('wheel', (e) => {
			e.preventDefault();
			const s = Math.min(MAX_S, Math.max(MIN_S, Math.round((it.cur.s + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100));
			if (s === it.cur.s) return;
			// keep the centre of the box where it is
			const b = boxOf(it);
			const cx = b.left + b.w / 2, cy = b.top + b.h / 2;
			const nw = it.el.offsetWidth * s, nh = it.el.offsetHeight * s;
			it.cur = fromBox(it, cx - nw / 2, cy - nh / 2, s);
			apply(it);
			save();
		}, { passive: false });
		f.addEventListener('pointerdown', (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			f.setPointerCapture(e.pointerId);
			const start = boxOf(it);
			const sx = e.clientX, sy = e.clientY;
			f.classList.add('is-drag');
			const move = (ev) => {
				let left = start.left + (ev.clientX - sx), top = start.top + (ev.clientY - sy);
				let gv = false, gh = false;
				if (snap) {
					left = Math.round(left / GRID) * GRID;
					top = Math.round(top / GRID) * GRID;
					const cx = left + start.w / 2, cy = top + start.h / 2;
					if (Math.abs(left) < SNAP) left = 0;
					if (Math.abs(W() - left - start.w) < SNAP) left = W() - start.w;
					if (Math.abs(top) < SNAP) top = 0;
					if (Math.abs(H() - top - start.h) < SNAP) top = H() - start.h;
					if (Math.abs(cx - W() / 2) < SNAP) { left = W() / 2 - start.w / 2; gv = true; }
					if (Math.abs(cy - H() / 2) < SNAP) { top = H() / 2 - start.h / 2; gh = true; }
				}
				left = Math.min(W() - 8, Math.max(8 - start.w, left));
				top = Math.min(H() - 8, Math.max(8 - start.h, top));
				guideV.classList.toggle('on', gv);
				guideH.classList.toggle('on', gh);
				it.cur = fromBox(it, left, top, it.cur.s);
				apply(it);
			};
			const up = () => {
				f.removeEventListener('pointermove', move);
				f.removeEventListener('pointerup', up);
				f.removeEventListener('pointercancel', up);
				f.classList.remove('is-drag');
				guideV.classList.remove('on');
				guideH.classList.remove('on');
				save();
			};
			f.addEventListener('pointermove', move);
			f.addEventListener('pointerup', up);
			f.addEventListener('pointercancel', up);
		});
		return f;
	}
	function toggleHidden(it) {
		it.cur = { ...it.cur, hidden: !it.cur.hidden };
		apply(it);
		save();
	}
	document.addEventListener('keydown', (e) => {
		if (!editing || !hover) return;
		if (e.key === 'h' || e.key === 'H' || e.key === 'р' || e.key === 'Р') { e.preventDefault(); toggleHidden(hover); }
		if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') { e.preventDefault(); reset(hover.id); }
	});

	function edit(on) {
		on = !!on;
		if (on === editing) return;
		editing = on;
		document.documentElement.classList.toggle('hud-edit', on);
		if (on) {
			items.forEach((it) => { it.frame = makeFrame(it); layer.append(it.frame); });
			root.append(layer);
			syncPanel();
			// the elements show their stand-in content in the editor: place them after that paints
			requestAnimationFrame(applyAll);
		} else {
			items.forEach((it) => { it.frame?.remove(); it.frame = null; });
			layer.remove();
			hover = null;
			applyAll();
		}
	}

	return { add, loadLocal, loadGame, reset, resetAll, edit, applyAll, get editing() { return editing; }, snapshot };
}
