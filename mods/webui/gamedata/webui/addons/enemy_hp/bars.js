// enemy_hp: health bars over the heads of the stalkers and mutants you fight (a HUD widget, see addon.ltx, README.md).
//
// Lua (scripts\webui_enemy_hp.script) chooses the targets and pushes everything through the kit's addon events
// (webui_kit_api.register_event, owner enemy_hp); this page never asks:
//   anchors        { a: [[id, x, y, dist, flags], ...] }   NOT Lua: the engine itself each frame (webui.anchors, the
//                  set given by Lua): x, y CSS px (the head + 0.3 m), dist m, flags 1 on screen, 2 seen, 4 gone
//   enemy_hp_pos   { p: [id, x, y, d, f, ...] }   the same from Lua when the engine has no webui.anchors: each game
//                  frame something moved, x, y in 1/10000 of the screen, d metres x10
//   enemy_hp_list  { t: [{ id, name, grp, rank, kind: s|m, rel: e|n|f, hp, dead }] }   the set or a health changed
//   enemy_hp_hit   { id, head }                  the player hit a target shown
//   enemy_hp_ui    { panel, pins }               the settings panel (the view has the mouse); pins: the engine
//                                                draws the cards at the heads (webui.pin) - the page lays them out in
//                                                an atlas and says where: enemy_hp.cells { atlas: [x,y,w,h] | null,
//                                                cells: [[id, x, y, w, h], ...] }
// Page -> Lua: enemy_hp.ready { cfg }, enemy_hp.config { cfg }, enemy_hp.panel_done, enemy_hp.bench.
// Only transform and opacity change per frame: small dirty rects, no layout.
import { tx } from '/kit/js/lang.js';
import bridge from '/kit/js/bridge.js';
import { game } from '/kit/js/game.js';
import { createPanel } from './panel.js';
import { createDemo } from './demo.js';

export const DEFAULTS = {
	mode: 'hit',        // hit: N s after you hit it | aim: the one under the crosshair | always: every one in range
	hold: 10,           // s a bar stays after your hit (mode hit)
	dist: 60,           // m
	max: 8,             // bars at most
	mutants: true,      // bars over mutants
	who: 'enemy',       // enemy: hostile only | all: neutral and friendly too (mode hit: whoever you hit)
	size: 1,            // 0.6..1.6
	numbers: true,      // the health in %
	name: true,         // the name / the species
	group: true,        // the faction / the kind of mutant
	rank: false,        // the rank of a stalker
	scaleDist: true,    // smaller with the distance
	meter: false,       // a counter in the corner (messages/s, JS ms)
};
const LS_KEY = 'enemy_hp.settings';
const LUA_KEYS = ['mode', 'hold', 'dist', 'max', 'mutants', 'who'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function merge(s) {
	const out = { ...DEFAULTS };
	if (s && typeof s === 'object') for (const k of Object.keys(DEFAULTS)) if (typeof s[k] === typeof DEFAULTS[k]) out[k] = s[k];
	out.size = clamp(out.size, 0.6, 1.6);
	return out;
}

let settings = merge(null);
let hadLocal = false;
try { const j = localStorage.getItem(LS_KEY); if (j) { settings = merge(JSON.parse(j)); hadLocal = true; } } catch { /* none */ }
let saveTimer = 0;
function save() {
	try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch { /* full */ }
	// a copy in the save of the game (the addon's storage): survives a wiped browser profile
	clearTimeout(saveTimer);
	saveTimer = setTimeout(() => { if (bridge.inGame) game.storage.set('settings', settings).catch((e) => console.warn('enemy_hp: storage.set', e.code || e)); }, 800);
}
const luaCfg = () => Object.fromEntries(LUA_KEYS.map((k) => [k, settings[k]]));

// ------------------------------------------------------------------------------------------------------------ bars
const layer = document.getElementById('bars');
let W = innerWidth, H = innerHeight;
addEventListener('resize', () => { W = innerWidth; H = innerHeight; });

function el(tag, cls, parent) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (parent) parent.append(e);
	return e;
}

function restart(e, cls) { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); }

// one bar; parent: the full-screen layer or the panel's preview
export function makeBar(parent) {
	const root = el('div', 'eh', parent);
	const b = {
		root,
		name: el('div', 'eh-name', root),
		sub: el('div', 'eh-sub', root),
		bar: el('div', 'eh-bar', root),
		hp: -1, tr: '', on: false, dead: false, cls: '', killAt: 0,
	};
	b.trail = el('i', 'eh-trail', b.bar);
	b.fill = el('i', 'eh-fill', b.bar);
	b.num = el('span', 'eh-num', b.bar);
	b.pop = el('span', 'eh-pop', root);
	return b;
}

export function setHp(b, hp) {
	hp = clamp(Number(hp) || 0, 0, 1);
	if (Math.abs(hp - b.hp) < 0.001) return;
	const drop = b.hp >= 0 && hp < b.hp;
	b.fill.style.setProperty('--v', hp.toFixed(4));
	if (drop) {
		// the chunk lost stays where it was (or where a running trail is), then runs down after a moment
		b.trail.style.setProperty('--v', hp.toFixed(4));
		restart(b.root, 'is-hit');
	} else {
		b.trail.classList.add('is-now');
		b.trail.style.setProperty('--v', hp.toFixed(4));
		void b.trail.offsetWidth;
		b.trail.classList.remove('is-now');
	}
	b.num.textContent = `${Math.round(hp * 100)}%`;
	b.hp = hp;
}

export function setInfo(b, t, s) {
	b.name.textContent = s.name ? (t.name || '') : '';
	const sub = [];
	if (s.group && t.grp) sub.push(t.grp);
	if (s.rank && t.rank) sub.push(t.rank);
	b.sub.textContent = sub.join(' · ');
	const cls = `eh eh--${t.kind === 'm' && t.rel === 'e' ? 'm' : t.rel || 'e'}${s.numbers ? '' : ' no-num'}`;
	if (cls !== b.cls) {
		// keep the state classes
		const keep = ['is-on', 'is-dead', 'is-hit', 'is-crit'].filter((c) => b.root.classList.contains(c));
		b.root.className = cls;
		for (const c of keep) b.root.classList.add(c);
		b.cls = cls;
	}
	b.root.style.setProperty('--w', `${Math.round(128 * s.size)}px`);
	setHp(b, t.dead ? 0 : t.hp);
	if (t.dead && !b.dead) { b.dead = true; b.root.classList.add('is-dead'); b.killAt = performance.now() + 1700; }
}

export function flash(b, crit) {
	if (crit) {
		b.pop.textContent = tx('КРИТ', 'CRIT');
		restart(b.root, 'is-crit');
	} else restart(b.root, 'is-hit');
}

function scaleFor(d) {
	if (!settings.scaleDist) return 1;
	return clamp(1.12 - (d / 10) / 140, 0.62, 1.1);
}

export function place(b, x, y, d, on) {
	b.x = x; b.y = y; b.d = d;
	if (b.cell) {
		// pinned (webui.pin): the engine draws the cell at the head in the frame of the camera and hides it off screen
		// or behind a wall; the page only scales the card inside its cell, in steps (a repaint now and then, not a frame)
		const c = b.cell;
		const k = Math.round(scaleFor(d) * 20) / 20;
		const tr = `translate3d(${c.x + c.w / 2}px,${c.y + c.h}px,0) translate(-50%,-100%) scale(${k})`;
		if (tr !== b.tr) { b.root.style.transform = tr; b.tr = tr; }
		on = true;
	} else if (on) {
		const tr = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,-100%) scale(${scaleFor(d).toFixed(3)})`;
		if (tr !== b.tr) { b.root.style.transform = tr; b.tr = tr; }
	}
	if (on !== b.on) { b.on = on; b.root.classList.toggle('is-on', on); }
}

const bars = new Map();      // id -> bar
const info = new Map();      // id -> the last list entry (settings change -> redraw)

// an empty table of Lua may come as {}
const arr = (v) => (Array.isArray(v) ? v : []);
function onList(m) {
	const seen = new Set();
	for (const t of arr(m.t)) {
		seen.add(t.id);
		info.set(t.id, t);
		let b = bars.get(t.id);
		if (!b) { b = makeBar(layer); bars.set(t.id, b); if (pinMode()) pinCard(t.id, b); }
		setInfo(b, t, settings);
	}
	for (const [id, b] of bars) {
		if (seen.has(id)) continue;
		info.delete(id);
		bars.delete(id);
		slots.delete(id);
		if (b.dead && performance.now() < b.killAt) setTimeout(() => b.root.remove(), b.killAt - performance.now());
		else { place(b, 0, 0, 0, false); setTimeout(() => b.root.remove(), 200); }
	}
	pendingHits();
	sendCells();
}

function onPos(m) {
	const p = arr(m.p);
	for (let i = 0; i + 4 < p.length; i += 5) {
		const b = bars.get(p[i]);
		if (!b) continue;
		const f = p[i + 4];
		place(b, (p[i + 1] / 10000) * W, (p[i + 2] / 10000) * H, p[i + 3], (f & 3) === 3);
	}
}

// the engine's anchors (webui.anchors of core v2: Lua gave it the targets, the engine sends this each frame itself):
// { type: 'anchors', f, a: [[key, x, y, dist, flags], ...] } x, y in CSS px, dist m, flags 1 on screen, 2 seen,
// 4 object gone
function onAnchors(m) {
	const a = arr(m.a);
	for (let i = 0; i < a.length; i++) {
		const r = a[i];
		const b = bars.get(Number(r[0]));
		if (!b) continue;
		const f = r[4] | 0;
		place(b, r[1], r[2], r[3] * 10, (f & 3) === 3 && !(f & 4));
	}
}

// ------------------------------------------------------------------------------------------------------------ pins
// With webui.pin (core v2) the cards do not move on the page: each sits in a cell of an atlas (2 columns at the right
// edge of the page, not drawn there) and the engine draws the cell at the head of its target in the same game frame
// as the camera - no lag on fast turns, and the page repaints only when a card changes. Lua pins what the page says
// (enemy_hp.cells). While the settings panel is open (it could overlap the atlas) the cards move on the page again.
let pinsOk = false;          // Lua: the engine has pins
let panelOpen = false;
const pinMode = () => pinsOk && !panelOpen;
const COLS = 2, ROWS = 8;    // 16 = the most bars the settings allow
const slots = new Map();     // id -> the cell index
function atlas() {
	const cw = Math.ceil(Math.max(128 * settings.size + 96, 230) * 1.1 + 8);
	const ch = 96;            // the crit word + name + faction + bar at scale 1.1
	return { x: Math.max(0, W - COLS * cw), y: 0, w: COLS * cw, h: ROWS * ch, cw, ch };
}
function pinCard(id, b, A = atlas()) {
	let i = slots.get(id);
	if (i == null) {
		const used = new Set(slots.values());
		for (i = 0; i < COLS * ROWS && used.has(i); i++);
		if (i >= COLS * ROWS) { b.cell = null; return; }
		slots.set(id, i);
	}
	b.cell = { x: A.x + (i % COLS) * A.cw, y: A.y + Math.floor(i / COLS) * A.ch, w: A.cw, h: A.ch };
	b.tr = '';
	place(b, b.x || 0, b.y || 0, b.d || 0, true);
}
function applyMode() {
	const pm = pinMode();
	const A = atlas();
	if (!pm) slots.clear();
	for (const [id, b] of bars) {
		if (pm) pinCard(id, b, A);
		else if (b.cell) { b.cell = null; b.tr = ''; place(b, b.x || 0, b.y || 0, b.d || 0, false); }
	}
	sendCells();
}
let cellsQueued = false, cellsSent = '';
function sendCells() {
	if (cellsQueued) return;
	cellsQueued = true;
	queueMicrotask(() => {
		cellsQueued = false;
		let m;
		if (!pinMode()) m = { atlas: null, cells: [] };
		else {
			const A = atlas();
			const cells = [];
			for (const [id, b] of bars) if (b.cell) cells.push([id, b.cell.x, b.cell.y, b.cell.w, b.cell.h]);
			m = { atlas: [A.x, A.y, A.w, A.h], cells };
		}
		const key = JSON.stringify(m);
		if (key === cellsSent) return;
		cellsSent = key;
		bridge.send('enemy_hp.cells', m);
	});
}
addEventListener('resize', () => { if (pinMode()) applyMode(); });

// a hit may come a frame before its bar (the first list): kept a moment
let waiting = [];
function onHit(m) {
	const b = bars.get(m.id);
	if (!b) { waiting.push({ m, t: performance.now() }); return; }
	// the bar's health drop comes with the list of this frame or the next one: decide the crit then
	const before = b.hp;
	setTimeout(() => { if (m.head || before - b.hp >= 0.25) flash(b, true); }, 60);
}
function pendingHits() {
	if (!waiting.length) return;
	const now = performance.now();
	const w = waiting;
	waiting = [];
	for (const x of w) if (now - x.t < 500) onHit(x.m);
}

function redrawAll() {
	for (const [id, b] of bars) {
		const t = info.get(id);
		if (t) setInfo(b, t, settings);
		b.tr = '';
		if (b.on) place(b, b.x, b.y, b.d, true);
	}
	if (pinMode()) applyMode();   // the size changes the cells
}

// ------------------------------------------------------------------------------------------------------------ meter
const meterEl = document.getElementById('meter');
const meter = { msgs: 0, js: 0, t0: performance.now() };
function timed(fn) {
	return (m) => {
		const t = performance.now();
		fn(m);
		meter.msgs++;
		meter.js += performance.now() - t;
	};
}
setInterval(() => {
	const now = performance.now();
	const secs = (now - meter.t0) / 1000;
	const txt = tx(`enemy_hp: ${(meter.msgs / secs).toFixed(0)} сообщ./с · JS ${(meter.msgs ? meter.js / meter.msgs : 0).toFixed(3)} мс/сообщ. · полос ${bars.size}`, `enemy_hp: ${(meter.msgs / secs).toFixed(0)} msg/s · JS ${(meter.msgs ? meter.js / meter.msgs : 0).toFixed(3)} ms/msg · bars ${bars.size}`);
	meter.msgs = 0; meter.js = 0; meter.t0 = now;
	meterEl.hidden = !settings.meter;
	if (settings.meter) meterEl.textContent = txt;
	panel.perf(txt);
}, 1000);

// ------------------------------------------------------------------------------------------------------------ panel
const panelRoot = document.getElementById('panel');
const panel = createPanel(panelRoot, {
	settings: () => settings,
	change(next) {
		const luaChanged = LUA_KEYS.some((k) => next[k] !== settings[k]);
		settings = merge(next);
		save();
		redrawAll();
		demo.refresh();
		if (luaChanged) bridge.send('enemy_hp.config', { cfg: luaCfg() });
	},
	done() { bridge.send('enemy_hp.panel_done'); },
	bench() { bridge.send('enemy_hp.bench'); },
	reset() { settings = merge(null); save(); redrawAll(); demo.refresh(); bridge.send('enemy_hp.config', { cfg: luaCfg() }); },
});
const demo = createDemo({ makeBar, setInfo, setHp, flash, place, settings: () => settings, area: panel.demoArea });

let dev = false;
function showPanel(on) {
	panel.show(on, dev);
	demo.preview(on);
	if (panelOpen !== on) { panelOpen = on; applyMode(); }
}

// ------------------------------------------------------------------------------------------------------------ wiring
game.on('enemy_hp_list', timed(onList));
game.on('enemy_hp_pos', timed(onPos));
game.on('enemy_hp_hit', timed(onHit));
game.on('enemy_hp_ui', (m) => {
	if (!m) return;
	askStored();
	if ('pins' in m && !!m.pins !== pinsOk) { pinsOk = !!m.pins; cellsSent = ''; applyMode(); }
	else if ('pins' in m) { cellsSent = ''; sendCells(); }   // Lua forgot them (a reload): again
	if ('dev' in m) dev = !!m.dev;
	if ('panel' in m) showPanel(!!m.panel);
});
bridge.on('anchors', timed(onAnchors));
bridge.on('enemy_hp.ping', () => bridge.send('enemy_hp.ready', { cfg: luaCfg() }));

// the copy in the save, when the browser profile has none: asked only after Lua answered (enemy_hp_ui, sent when Lua
// got enemy_hp.ready) - at the start of a level the game answers late (E_TIMEOUT); a timeout is tried again 3 times
let storageAsked = false;
function loadStored(tries = 3) {
	game.storage.get('settings').then((s) => {
		if (!s) return;
		settings = merge(s);
		save();
		redrawAll();
		bridge.send('enemy_hp.config', { cfg: luaCfg() });
	}).catch((e) => {
		if (e && e.code === 'E_TIMEOUT' && tries > 1) setTimeout(() => loadStored(tries - 1), 2000);
		else console.warn('enemy_hp: storage.get', (e && e.code) || e);
	});
}
function askStored() {
	if (storageAsked || !bridge.inGame || hadLocal) return;
	storageAsked = true;
	loadStored();
}
bridge.send('enemy_hp.ready', { cfg: luaCfg() });

// a plain browser: ?demo=1 moving targets that take hits (&anchors=1 - as the engine's anchors), ?panel=1 the panel
if (!bridge.inGame) {
	document.documentElement.classList.add('eh-preview');
	const q = new URLSearchParams(location.search);
	if (q.has('demo')) demo.world({ onList, onPos, onHit, onAnchors }, q.has('anchors'));
	if (q.has('panel')) showPanel(true);
}
window.enemyHp = { settings: () => settings, bars, demo, pins: (on) => { pinsOk = on; applyMode(); }, slots };
