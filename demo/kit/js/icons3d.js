// webui kit: the transparent windows where the game draws 3D models of items (under the page).
// The convention of the demo inventory (webui_inventory.script) and the engine (webui_icons3d.script): the page sends
//   { type: 'cells', cells: [{ k, sec, rot, x, y, w, h }], hover: k | null }
// with the rects as fractions of the screen; the game keeps one model per k, places it in its rect, turns the hovered
// one; sections without a model come back as { type: 'no3d', secs: [...] } and the page shows a glyph/icon for them.
// The keys whose model is really drawn come as { type: 'i3d', keys: [...] } (the whole set, when it changes): until a
// key is there its cell is an ordinary item with a small spinner instead of the icon (kit-item--3d-wait); with the
// key it fades into a clean hole over the model (kit-item--3d-on). A key that gets no model in WAIT_MS shows its flat
// icon (no game drawing, no model) and stays so until a model comes.
// The page must be transparent over a 3D window: kit-item--3d cells paint nothing, and every element under them must
// not paint either (css: the window, the panels and the grid frames that hold a .kit-grid-wrap--3d go see-through).
// The page sends only when something moved (scroll, drag, a new layout), at most once a frame, with webui.sendFrame:
// webui_icons3d.script moves the models in the same game frame as the page shows the new layout.
//
//   icons3d.add(k, el, { sec, rot, clip })   clip: the scrolling element the window must be inside (else skipped)
//   icons3d.remove(k) / icons3d.update(k, { rot }) / icons3d.hover(k) / icons3d.dirty()
//   icons3d.enable(bool) / icons3d.enabled / icons3d.hasModel(sec) / icons3d.onNoModel(fn(secs))
//   icons3d.configure({ type: 'cells', minVisible: 0.0, preview: false (true: transparent windows in a browser too) })
// A cell its scroll area cuts goes with clip: { x, y, w, h } (the visible part, fractions of the screen) - only when the
// engine says it cuts models there (i3d { clip: true }); before that such a cell shows its flat icon.
import * as bridge from './bridge.js';

const entries = new Map(); // k -> { el, sec, rot, clip }
const noModel = new Set();
const noModelFns = new Set();
let drawn = new Set();      // the keys Lua says have a model on the screen
const waitSince = new Map(); // key -> when it was first sent without a model (the cell is an empty hole meanwhile)
const gaveUp = new Set();    // keys that got no model in time: their icon shows
const WAIT_MS = 6000; // the game loads new models in the background (a few ms a frame): the spinner waits that long
// clipped: keys not sent because their scroll area cuts them (the engine would draw the whole model over what is
// around): they show the flat icon, not a spinner. engineClip: the engine cuts a model to its cell's clip rect (it says
// so in i3d: { clip: true }) - then a partly visible cell is sent with its clip and keeps its model
const clipped = new Set();
let engineClip = false;
function mark(e, k) {
	const cut = clipped.has(k);
	const on = drawn.has(k) && !cut;
	e.el.classList.toggle('kit-item--3d-on', on);
	e.el.classList.toggle('kit-item--3d-wait', !on && !cut && enabled && !gaveUp.has(k));
}
let enabled = true;
let suspended = false;       // the view is hidden (kept loaded): no windows, the models are gone
let hoverK = null;
let isDirty = true;
let last = '';
let lastCheck = 0;
let lastRects = new Map(); // k -> the rect last sent
let running = false;
const cfg = { type: 'cells', minVisible: 0.0, every: 300, preview: false };

function ensureLoop() {
	if (running) return;
	running = true;
	requestAnimationFrame(tick);
}

// the part of a scroll area that shows: inside its own border (the frame of a skin is some px wide) and inside every
// element around it that cuts what sticks out (a panel, a tab page with overflow hidden)
const cutters = new WeakMap(); // the scroll area -> { at, list }: the styles are read again once a second
function inner(el) {
	const r = el.getBoundingClientRect();
	const k = el.offsetWidth ? r.width / el.offsetWidth : 1; // a scaled page (kit scale)
	const left = r.left + el.clientLeft * k, top = r.top + el.clientTop * k;
	return { left, top, right: left + el.clientWidth * k, bottom: top + el.clientHeight * k };
}
function visibleBox(el, now) {
	let c = cutters.get(el);
	if (!c || now - c.at > 1000) {
		c = { at: now, list: [] };
		for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
			const s = getComputedStyle(p);
			if (s.overflowX !== 'visible' || s.overflowY !== 'visible') c.list.push(p);
		}
		cutters.set(el, c);
	}
	const b = inner(el);
	for (const p of c.list) {
		const i = inner(p);
		b.left = Math.max(b.left, i.left); b.top = Math.max(b.top, i.top);
		b.right = Math.min(b.right, i.right); b.bottom = Math.min(b.bottom, i.bottom);
	}
	b.width = Math.max(0, b.right - b.left); b.height = Math.max(0, b.bottom - b.top);
	return b;
}

function compute() {
	const now = performance.now();
	const cells = [];
	if (enabled && !suspended) {
		const W = window.innerWidth, H = window.innerHeight;
		const clipRects = new Map();
		const sent = new Set();
		for (const [k, e] of entries) {
			if (!e.el.isConnected || noModel.has(e.sec)) continue;
			const r = e.el.getBoundingClientRect();
			if (r.width < 2 || r.height < 2) continue;
			let clip = null;
			if (e.clip && !e.el.classList.contains('kit-item--dragging')) {
				let c = clipRects.get(e.clip);
				if (!c) { c = visibleBox(e.clip, now); clipRects.set(e.clip, c); }
				const visH = Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top);
				const visW = Math.min(r.right, c.right) - Math.max(r.left, c.left);
				const whole = visH >= r.height - 0.5 && visW >= r.width - 0.5;
				// partly visible: only when the engine cuts the model to the clip (else it would spill over the frame)
				const skip = visH <= 0 || visW <= 0 || visH < r.height * cfg.minVisible || (!whole && !engineClip);
				if (skip !== clipped.has(k)) { if (skip) clipped.add(k); else clipped.delete(k); mark(e, k); }
				if (skip) continue;
				if (!whole) clip = { x: +(c.left / W).toFixed(5), y: +(c.top / H).toFixed(5), w: +(c.width / W).toFixed(5), h: +(c.height / H).toFixed(5) };
			} else if (clipped.delete(k)) mark(e, k);
			sent.add(k);
			if (!drawn.has(k) && !gaveUp.has(k) && !waitSince.has(k)) waitSince.set(k, performance.now());
			const cell = { k, sec: e.sec, rot: !!e.rot,
				x: +(r.left / W).toFixed(5), y: +(r.top / H).toFixed(5), w: +(r.width / W).toFixed(5), h: +(r.height / H).toFixed(5) };
			if (clip) cell.clip = clip; // the visible part of the scroll area (fractions of the screen): the engine cuts there
			cells.push(cell);
		}
		// not on the screen (a hidden tab, scrolled out): its wait starts again when it shows
		for (const k of waitSince.keys()) if (!sent.has(k)) waitSince.delete(k);
	}
	return { type: cfg.type, cells, hover: hoverK && entries.has(hoverK) ? hoverK : null };
}

// send a layout: tagged with the page frame; hold (the engine may wait for the models) only when models already on
// the screen move (a drag, a scroll) - never for a first layout of new cells
function sendNow(m, json = JSON.stringify(m)) {
	last = json;
	const rects = new Map(m.cells.map((c) => [c.k, `${c.x},${c.y},${c.w},${c.h},${c.rot ? 1 : 0}`]));
	let moved = false;
	for (const [k, rc] of rects) if (lastRects.has(k) && lastRects.get(k) !== rc) { moved = true; break; }
	lastRects = rects;
	if (bridge.inGame) bridge.sendFrame(m, { hold: moved });
	icons3d.lastMessage = m;
	icons3d.lastHold = moved;
}

function tick(now) {
	if (veils.size) dropVeils();
	// no model in time: the icon after all
	for (const [k, t] of waitSince) {
		if (now - t > WAIT_MS) { waitSince.delete(k); gaveUp.add(k); const e = entries.get(k); if (e) mark(e, k); }
	}
	if (isDirty || now - lastCheck > cfg.every) {
		isDirty = false;
		lastCheck = now;
		const m = compute();
		const json = JSON.stringify(m);
		if (json !== last) sendNow(m, json);
	}
	if (entries.size || veils.size || last.includes('"k"')) requestAnimationFrame(tick);
	else running = false;
}

export const icons3d = {
	lastMessage: null,
	get enabled() { return enabled; },
	// windows can show models now (the game, or cfg.preview): the grids go see-through
	get active() { return enabled && (bridge.inGame || cfg.preview); },
	add(k, el, { sec, rot = false, clip = null } = {}) {
		entries.set(k, { el, sec, rot, clip });
		const v = veils.get(k); // back (an undo): no veil over it
		if (v) { v.el.remove(); veils.delete(k); }
		mark(entries.get(k), k);
		isDirty = true;
		ensureLoop();
	},
	update(k, patch, el = null) {
		const e = entries.get(k);
		if (e && (!el || e.el === el)) { Object.assign(e, patch); isDirty = true; ensureLoop(); }
	},
	// veil: the item left the page now (dropped, used up, taken out) but its model stays on the screen until Lua applies
	// the next layout (a frame, or more while the game is busy): cover its spot until the game says the model is gone
	// el: only while the cell is still this element's - an item that went to another grid of the page has the same key and
	// its new cell may be added before the old grid lets go of it
	remove(k, { veil = false, el = null } = {}) {
		if (el && entries.has(k) && entries.get(k).el !== el) return;
		if (veil) veilOf(k);
		waitSince.delete(k);
		clipped.delete(k);
		if (entries.delete(k)) { isDirty = true; ensureLoop(); }
	},
	hover(k) {
		if (hoverK !== k) { hoverK = k; isDirty = true; ensureLoop(); }
	},
	dirty() { isDirty = true; ensureLoop(); },
	enable(on) {
		enabled = !!on;
		isDirty = true;
		ensureLoop();
		document.body.classList.toggle('kit-no3d', !enabled);
		if (!enabled) setDrawn([]);
	},
	// the page is hidden / shown again (Lua keeps the view loaded between openings): no windows meanwhile; on showing,
	// the cells wait for their models again (empty holes, no flash of the flat icons)
	suspend(on) {
		suspended = !!on;
		if (suspended) {
			setDrawn([]); waitSince.clear(); dropVeils(true);
			// the empty layout goes NOW: a hidden view gets no animation frames, the loop would not send it
			sendNow(compute());
		}
		// shown again: the next frame sends the layout even if it is the one sent before the hide (the Lua side may be a
		// new object with no cells)
		icons3d.reset();
	},
	// forget what was sent: the next frame sends the layout as new (a page shown again, a Lua side started anew)
	reset() {
		last = '';
		lastRects = new Map();
		isDirty = true;
		ensureLoop();
	},
	// is the model of this key on the screen (Lua said so)
	drawn: (k) => drawn.has(k),
	// no game (a plain browser): no models, the items show their glyphs/icons
	hasModel(sec) { return enabled && (bridge.inGame || cfg.preview) && !!sec && !noModel.has(sec); },
	onNoModel(fn) { noModelFns.add(fn); return () => noModelFns.delete(fn); },
	configure(o) { Object.assign(cfg, o); isDirty = true; },
	// all the windows away (a page that hides its grid, a closing window)
	clear() { entries.clear(); waitSince.clear(); clipped.clear(); hoverK = null; isDirty = true; ensureLoop(); },
};

// ------------------------------------------------------------------------------------------- veils
const veils = new Map(); // k -> { el, until }
const VEIL_MS = 1500;
function veilOf(k) {
	const e = entries.get(k);
	if (!e || !drawn.has(k) || suspended || !e.el.isConnected) return;
	const r = e.el.getBoundingClientRect();
	if (r.width < 2 || r.height < 2) return;
	veils.get(k)?.el.remove();
	const el = document.createElement('div');
	el.className = 'kit-3d-veil';
	Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
	document.body.append(el);
	veils.set(k, { el, until: performance.now() + VEIL_MS });
	ensureLoop();
}
function dropVeils(all = false) {
	const t = performance.now();
	for (const [k, v] of veils) if (all || !drawn.has(k) || t > v.until) { v.el.remove(); veils.delete(k); }
}

function setDrawn(keys) {
	drawn = new Set(keys.map(String));
	for (const k of drawn) { waitSince.delete(k); gaveUp.delete(k); }
	for (const [k, e] of entries) mark(e, k);
	dropVeils();
}
// Lua sends an empty list as {}: anything that is not an array is "none"
bridge.on('i3d', (m) => {
	if (m.off === true) { // this renderer (DX8..DX10) has no models for the cells: the icons of the game
		const secs = [...new Set([...entries.values()].map((e) => e.sec).filter(Boolean))];
		icons3d.enable(false);
		for (const fn of noModelFns) fn(secs);
		return;
	}
	if (m.clip === true && !engineClip) { engineClip = true; isDirty = true; ensureLoop(); } // partly visible cells go now too
	setDrawn(Array.isArray(m.keys) ? m.keys : []);
});

bridge.on('no3d', (m) => {
	if (!Array.isArray(m.secs)) return;
	for (const s of m.secs) noModel.add(s);
	for (const fn of noModelFns) fn(m.secs);
});
window.addEventListener('resize', () => icons3d.dirty());
document.addEventListener('scroll', () => icons3d.dirty(), true);

export default icons3d;
