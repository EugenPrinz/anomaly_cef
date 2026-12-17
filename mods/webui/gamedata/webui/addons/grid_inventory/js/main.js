// grid_inventory: the page of the "inventory" window (addon.ltx [windows]). It boots the kit, follows the player's
// inventory (game.inventory: the last known items at once, then the live pushes), lays it out (model.js), draws it
// (board.js) and acts (actions.js). The places of the items live in the addon's storage in the save game
// (game.storage 'layout') and in localStorage (the first frame of the next opening, before the storage answers).
// The view is loaded hidden by the game and only shown on opening: the board is ready before the first frame.
import kit, { game, bridge, icons3d, effect, tooltip } from '/kit/js/kit.js';
import { solve, makeConfig, parseLtx, guessInfo, emptyMem, packMem, unpackMem } from './model.js';
import { createBoard } from './board.js';
import { createActions } from './actions.js';

const ADDON = 'grid_inventory';
const LS_LAYOUT = 'gi.layout.v1';
const LS_INFO = 'gi.secinfo.v1';
const LS_CFG = 'gi.cfg.v1';
const STORE_KEY = 'layout';
const CHUNK = 9000; // chars of JSON text a part (stored as a JSON string: the escapes grow it; a value may be 16 KB)
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

await kit.boot({ page: 'inventory' });

const root = document.getElementById('gi');
const ctx = {
	root,
	cfg: makeConfig(lsGet(LS_CFG)),
	mem: unpackMem(lsGet(LS_LAYOUT)),
	info: new Map(Object.entries(lsGet(LS_INFO) || {})),
	inv: game.inventory('actor'),
	ovr: new Map(),          // id -> { slot, belt, gone, until }: what the page already shows before the game confirms
	fresh: new Map(),        // id -> ms: the place of an item that is about to come (a split box)
	res: null,
	quick: ['', '', '', ''],
	quickKeys: ['', '', '', ''],
	beltMax: null,
	selected: null,
	filter: { text: '', cat: 'all' },
	use3d: true,
	desc: new Map(),
};

let queued = false;
let lastOutfit = null;
function schedule() {
	if (queued) return;
	queued = true;
	queueMicrotask(run);
}
ctx.schedule = schedule;

// ----------------------------------------------------------------------------------------------- the sections
const wantSecs = new Set();
let secTimer = 0;
ctx.infoOf = (it) => {
	const inf = ctx.info.get(it.sec);
	if (inf) return inf;
	if (bridge.inGame && it.sec && !wantSecs.has(it.sec)) {
		wantSecs.add(it.sec);
		if (!secTimer) secTimer = setTimeout(() => { secTimer = 0; bridge.send(`${ADDON}.secs`, { secs: [...wantSecs].filter((s) => !ctx.info.has(s)) }); }, 0);
	}
	return guessInfo(it);
};
bridge.on(`${ADDON}.secinfo`, (m) => {
	if (!m.info || typeof m.info !== 'object') return;
	for (const [sec, inf] of Object.entries(m.info)) ctx.info.set(sec, inf);
	lsSet(LS_INFO, Object.fromEntries(ctx.info));
	schedule();
});
ctx.nameOf = (sec) => { for (const it of ctx.inv.items.values()) if (it.sec === sec) return it.short || it.name; return sec; };

// the descriptions, asked once per item when it is looked at
ctx.descOf = (id, then) => {
	const k = String(id);
	if (ctx.desc.has(k)) return ctx.desc.get(k);
	ctx.desc.set(k, null);
	game.item(Number(id)).then((full) => { ctx.desc.set(k, (full && full.desc) || ''); then?.(); schedule(); }, () => ctx.desc.set(k, ''));
	return null;
};

// ------------------------------------------------------------------------------------------------------ Lua
let tagN = 0;
const waiting = new Map();
ctx.lua = (kind, data) => new Promise((resolve, reject) => {
	if (!bridge.inGame) { reject(new kit.GameError('E_OFFLINE', 'no game')); return; }
	const tag = ++tagN;
	// the player may be asked for inventory.write first (up to 60 s)
	const timer = setTimeout(() => { waiting.delete(tag); reject(new kit.GameError('E_TIMEOUT', 'нет ответа игры')); }, 70000);
	waiting.set(tag, (m) => { clearTimeout(timer); resolve(m); });
	bridge.send(`${ADDON}.${kind}`, { tag, ...data });
});
bridge.on(`${ADDON}.done`, (m) => { const fn = waiting.get(m.tag); if (fn) { waiting.delete(m.tag); fn(m); } });
bridge.on(`${ADDON}.state`, (m) => {
	if (Array.isArray(m.quick)) ctx.quick = [0, 1, 2, 3].map((i) => (typeof m.quick[i] === 'string' ? m.quick[i] : ''));
	if (typeof m.belt_max === 'number') ctx.beltMax = m.belt_max;
	schedule();
});
const askState = () => { if (bridge.inGame) bridge.send(`${ADDON}.state`, {}); };

// the keys of the quick slots as the player bound them
const qkeys = [1, 2, 3, 4].map((i) => game.key(`kQUICK_USE_${i}`, String(i)));
effect(() => { ctx.quickKeys = qkeys.map((k) => k.value); schedule(); });

// ------------------------------------------------------------------------------------- what the page shows early
ctx.override = (id, patch, ms = 4000) => {
	id = String(id);
	if (!patch) ctx.ovr.delete(id);
	else ctx.ovr.set(id, { ...patch, until: Date.now() + ms });
	schedule();
};
function itemsNow() {
	const now = Date.now();
	const out = [];
	for (const it0 of ctx.inv.items.values()) {
		let it = it0;
		const o = ctx.ovr.get(String(it.id));
		if (o) {
			// the data says so now (or it is late): the override is done
			const slotOk = o.slot === undefined || (o.slot === null ? it.slot == null : it.slot === o.slot);
			const beltOk = o.belt === undefined || !!it.belt === o.belt;
			if (o.until < now || (!o.gone && slotOk && beltOk)) ctx.ovr.delete(String(it.id));
			else {
				if (o.gone) continue;
				it = { ...it };
				if (o.slot !== undefined) { if (o.slot === null) delete it.slot; else it.slot = o.slot; }
				if (o.belt !== undefined) it.belt = o.belt;
			}
		}
		out.push(it);
	}
	for (const [id, o] of ctx.ovr) if (o.until < now) ctx.ovr.delete(id);
	return out;
}

// ---------------------------------------------------------------------------------------------- the layout
let saveTimer = 0;
let storageOk = true;
async function saveNow() {
	clearTimeout(saveTimer);
	saveTimer = 0;
	if (!storageOk) return;
	const text = JSON.stringify(packMem(ctx.mem));
	try {
		if (text.length <= CHUNK) await game.storage.set(STORE_KEY, JSON.parse(text));
		else {
			const parts = Math.ceil(text.length / CHUNK);
			for (let i = 0; i < parts; i++) await game.storage.set(`${STORE_KEY}.${i}`, text.slice(i * CHUNK, (i + 1) * CHUNK));
			await game.storage.set(STORE_KEY, { v: 1, parts });
		}
	} catch (e) {
		if (e && (e.code === 'E_PERMISSION' || e.code === 'E_OFFLINE')) storageOk = false;
		console.warn('grid_inventory: the layout is not saved', e);
	}
}
async function loadStored() {
	try {
		let v = await game.storage.get(STORE_KEY);
		if (v && v.parts) {
			let text = '';
			for (let i = 0; i < v.parts; i++) text += (await game.storage.get(`${STORE_KEY}.${i}`)) || '';
			v = JSON.parse(text);
		}
		return v || null;
	} catch (e) {
		if (e && (e.code === 'E_PERMISSION' || e.code === 'E_OFFLINE')) storageOk = false;
		return null;
	}
}
// the places changed (by the player, or new items placed): kept at once locally, in the save a moment later
ctx.changed = () => {
	lsSet(LS_LAYOUT, packMem(ctx.mem));
	clearTimeout(saveTimer);
	saveTimer = setTimeout(saveNow, 600);
	schedule();
};

// ---------------------------------------------------------------------------------------------- the drawing
function run() {
	queued = false;
	const items = itemsNow();
	const live = !!ctx.inv.info.loaded.peek();
	const outfit = items.find((it) => it.slot === 7);
	const beltMax = ctx.beltMax ?? (outfit ? ctx.infoOf(outfit).art : 0);
	const res = solve({ items, mem: ctx.mem, cfg: ctx.cfg, info: ctx.infoOf, beltMax, live, fresh: ctx.fresh });
	ctx.res = res;
	if (res.changed) ctx.changed();
	if (ctx.selected && !res.byId.has(ctx.selected)) ctx.selected = null;
	board.render(res);
	// another outfit: the belt holds another number (Lua knows it with the upgrades)
	const oid = outfit ? outfit.id : null;
	if (oid !== lastOutfit) { lastOutfit = oid; askState(); }
	for (const [id, t] of ctx.fresh) if (t < Date.now()) ctx.fresh.delete(id);
}

ctx.select = (id) => { ctx.selected = id; schedule(); };
ctx.close = () => {
	board.cancel();
	saveNow();
	if (bridge.inGame) bridge.send({ type: 'close' });
};

const board = createBoard(ctx);
ctx.actions = createActions(ctx);

// the data of the game: every change of the items or the weight redraws (only what changed is touched)
effect(() => {
	ctx.inv.items.version.value;
	ctx.inv.info.weight.value;
	ctx.inv.info.max_weight.value;
	ctx.inv.info.money.value;
	ctx.inv.info.loaded.value;
	schedule();
});
icons3d.onNoModel(() => schedule());
// the overrides run out by themselves
setInterval(() => { if (ctx.ovr.size) schedule(); }, 1000);

// the config of the containers (a file of the addon; the last one at once from localStorage)
fetch('containers.ltx').then((r) => (r.ok ? r.text() : null)).then((text) => {
	if (!text) return;
	const ltx = parseLtx(text);
	lsSet(LS_CFG, ltx);
	ctx.cfg = makeConfig(ltx);
	schedule();
}).catch(() => { /* the defaults */ });

// the layout of this save game (the localStorage copy may be another save's: the stored one wins)
async function adoptStored() {
	const v = await loadStored();
	if (!v) return;
	const m = unpackMem(v);
	if (JSON.stringify(packMem(m)) === JSON.stringify(packMem(ctx.mem))) return;
	ctx.mem = m;
	lsSet(LS_LAYOUT, packMem(m));
	schedule();
}
adoptStored();
askState();

// ------------------------------------------------------------------------------------ shown / hidden / close
// The game keeps the view loaded and hidden between openings (webui_inventory: 'shown' / 'hidden'; the kit's
// 'kit.visible' too). While hidden the page has no frames: the 3D windows pause.
function onShown() {
	icons3d.suspend(false);
	document.documentElement.classList.remove('gi-hidden');
	askState();
	adoptStored(); // another save may have been loaded meanwhile
	ctx.inv.refresh();
	schedule();
	// the game's models of this opening are new: the kit must send the windows again. icons3d.reset() if the kit has
	// it; else nudge the page by a pixel for two frames (the kit sends only when the windows move)
	if (typeof icons3d.reset === 'function') { icons3d.reset(); return; }
	root.classList.add('gi-nudge');
	requestAnimationFrame(() => requestAnimationFrame(() => { root.classList.remove('gi-nudge'); icons3d.dirty(); }));
}
function onHidden() {
	board.cancel();
	kit.layers.closeTop?.('hidden');
	tooltip.hide();
	icons3d.suspend(true);
	document.documentElement.classList.add('gi-hidden');
	saveNow();
}
bridge.on('shown', onShown);
bridge.on('hidden', onHidden);
document.addEventListener('kit:visible', (e) => (e.detail ? onShown() : onHidden()));
document.addEventListener('kit:escape', (e) => { if (!board.dragging) { e.preventDefault(); ctx.close(); } });
window.addEventListener('keydown', (e) => {
	if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
	if (e.code === 'KeyI' && !kit.layers.top() && !board.dragging) { e.preventDefault(); ctx.close(); }
});

// a browser (no game): a backpack and a vest from the pretend game, so the preview shows the containers
if (!bridge.inGame) {
	ctx.beltMax = 3;
	const extra = [
		{ id: 9101, sec: 'equ_military_pack', name: 'Военный рюкзак', short: 'Рюкзак', cat: 'outfit', w: 2, h: 2, weight: 1.24, cost: 9000, cond: 0.9, slot: 13 },
		{ id: 9102, sec: 'itm_backpack', name: 'Рюкзак', short: 'Рюкзак', cat: 'outfit', w: 2, h: 2, weight: 0.82, cost: 2500, cond: 0.7 },
	];
	setTimeout(() => {
		ctx.info.set('equ_military_pack', { slot: 13, art: 0, aiw: 41, box: 0, kind: 'i_backpack', cls: 'EQ_BAKPK', quick: false });
		ctx.info.set('itm_backpack', { slot: 13, art: 0, aiw: 21, box: 0, kind: 'i_backpack', cls: 'EQ_BAKPK', quick: false });
		ctx.inv.items.patch(extra, []);
	}, 300);
}

schedule();
window.gridInventory = ctx; // DevTools
