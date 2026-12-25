// grid_inventory: the page of the "inventory" window (addon.ltx [windows]). It boots the kit, follows the player's
// inventory (game.inventory: the last known items at once, then the live pushes) and the container the player stands
// at (a stash, a box, a dead body: followed live while it is in reach), lays both out (model.js), draws them (board.js)
// and acts (actions.js). The view is loaded hidden by the game and only shown on opening: the board is ready before
// the first frame.
//
// Where items lie is this addon's data, kept per OWNER in the addon's storage in the save game:
//   'layout'        the player's: { v: 2, p: { id: [grid, x, y, turn, section] }, s: stacks, b: belt order, o: open }
//   'box.<id>'      a container's: { v: 2, sec, p, s }        'boxes': { v: 1, ids: [[id, section], ...] } newest first
// Object ids of the alife are stable across save/load and level changes; a released object's id may be given to a new
// one, so every place carries its item's section (and every container key its container's): another object does not
// inherit it. Places of items that are gone are pruned when their owner's live data comes; a place that is broken or
// taken just means the item is placed again - the items themselves are only ever the game's, never lost by the layout.
import { tx } from '/kit/js/lang.js';
import kit, { game, bridge, icons3d, effect, tooltip } from '/kit/js/kit.js';
import { solve, makeConfig, parseLtx, guessInfo, emptyMem, packMem, unpackMem, boxGrid } from './model.js';
import { createBoard } from './board.js';
import { createActions } from './actions.js';

const ADDON = 'grid_inventory';
const LS_LAYOUT = 'gi.layout.v1';
const LS_INFO = 'gi.secinfo.v1';
const LS_CFG = 'gi.cfg.v1';
const STORE_KEY = 'layout';
const BOXES_KEY = 'boxes';
const BOXES_MAX = 60;     // containers remembered (the storage of an addon: 256 keys, 256 KB)
const CHUNK = 9000;       // chars of JSON text a part (stored as a JSON string: the escapes grow it; a value may be 16 KB)
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

await kit.boot({ page: 'inventory' });

// (every 3D cell passes its scroll area as clip: the kit sends no model for a cell the area cuts - it shows its icon -
// until the engine can scissor models, then partly visible cells keep theirs)

const root = document.getElementById('gi');
const ctx = {
	root,
	cfg: makeConfig(lsGet(LS_CFG)),
	mem: unpackMem(lsGet(LS_LAYOUT)),
	info: new Map(Object.entries(lsGet(LS_INFO) || {})),
	inv: game.inventory('actor'),
	box: null,               // { id, key, sec, kind, name, inv, mem, res, grids, stored } - the container followed now
	near: [],                // the containers in reach: [{ id, sec, kind, name, dist, target }]
	ovr: new Map(),          // id -> { slot, belt, gone, owner, until }: what the page shows before the game confirms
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
const recent = new Map(); // container owner id -> ms last seen (model.solve: its contents wait for it a moment)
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
	const timer = setTimeout(() => { waiting.delete(tag); reject(new kit.GameError('E_TIMEOUT', tx('нет ответа игры', 'the game does not answer'))); }, 70000);
	waiting.set(tag, (m) => { clearTimeout(timer); resolve(m); });
	bridge.send(`${ADDON}.${kind}`, { tag, ...data });
});
bridge.on(`${ADDON}.done`, (m) => { const fn = waiting.get(m.tag); if (fn) { waiting.delete(m.tag); fn(m); } });
bridge.on(`${ADDON}.state`, (m) => {
	if (Array.isArray(m.quick)) ctx.quick = [0, 1, 2, 3].map((i) => (typeof m.quick[i] === 'string' ? m.quick[i] : ''));
	if (typeof m.belt_max === 'number') ctx.beltMax = m.belt_max;
	ctx.canView = !!m.view;
	schedule();
});
ctx.view = (id) => bridge.send(`${ADDON}.view`, { id });
const askState = () => { if (bridge.inGame) bridge.send(`${ADDON}.state`, {}); };

// the keys of the quick slots as the player bound them
const qkeys = [1, 2, 3, 4].map((i) => game.key(`kQUICK_USE_${i}`, String(i)));
effect(() => { ctx.quickKeys = qkeys.map((k) => k.value); schedule(); });

// ------------------------------------------------------------------------------------------------- the owners
// an item by id: whose it is now (on the page, with what the page already shows) and its layout
ctx.ownerOfGk = (gk) => (/^box[#:]|^boxover$/.test(gk || '') ? 'box' : 'actor');
ctx.find = (id) => {
	id = String(id);
	let it = ctx.res?.byId.get(id);
	if (it) return { it, owner: 'actor', res: ctx.res, mem: ctx.mem };
	it = ctx.box?.res?.byId.get(id);
	if (it) return { it, owner: 'box', res: ctx.box.res, mem: ctx.box.mem };
	return null;
};
ctx.memOf = (owner) => (owner === 'box' ? ctx.box?.mem : ctx.mem);
ctx.resOf = (owner) => (owner === 'box' ? ctx.box?.res : ctx.res);

// ------------------------------------------------------------------------------------- what the page shows early
ctx.override = (id, patch, ms = 4000) => {
	id = String(id);
	if (!patch) ctx.ovr.delete(id);
	else ctx.ovr.set(id, { ...patch, until: Date.now() + ms });
	schedule();
};
// the items of an owner as the page shows them: the data, with the moves, equips and drops under way
function itemsFor(owner) {
	const now = Date.now();
	const mine = owner === 'box' ? ctx.box?.inv : ctx.inv;
	const other = owner === 'box' ? ctx.inv : ctx.box?.inv;
	if (!mine) return [];
	const out = [];
	for (const it0 of mine.items.values()) {
		let it = it0;
		const id = String(it.id);
		const o = ctx.ovr.get(id);
		// in both for a moment (one owner's push came, the other's not yet): the player's wins
		if (!o && owner === 'box' && ctx.inv.items.get(it.id)) continue;
		if (o) {
			// the data says so now (or it is late): the override is done
			const slotOk = o.slot === undefined || (o.slot === null ? it.slot == null : it.slot === o.slot);
			const beltOk = o.belt === undefined || !!it.belt === o.belt;
			const ownerOk = o.owner === undefined || o.owner === owner;
			if (o.until < now || (!o.gone && slotOk && beltOk && ownerOk)) { ctx.ovr.delete(id); }
			else {
				if (o.gone || (o.owner && o.owner !== owner)) continue;
				it = { ...it };
				if (o.slot !== undefined) { if (o.slot === null) delete it.slot; else it.slot = o.slot; }
				if (o.belt !== undefined) it.belt = o.belt;
			}
		}
		out.push(it);
	}
	// coming from the other owner
	if (other) {
		for (const it0 of other.items.values()) {
			const o = ctx.ovr.get(String(it0.id));
			if (!o || o.owner !== owner || o.until < now) continue;
			const it = { ...it0 };
			delete it.slot;
			delete it.belt;
			out.push(it);
		}
	}
	return out;
}

// ---------------------------------------------------------------------------------------------- the storage
let storageOk = true;
const storageFailed = (e) => {
	if (e && (e.code === 'E_PERMISSION' || e.code === 'E_OFFLINE')) storageOk = false;
	console.warn('grid_inventory: storage', e);
};
async function storeSet(key, value) {
	const text = JSON.stringify(value);
	if (text.length <= CHUNK) { await game.storage.set(key, value); return; }
	const parts = Math.ceil(text.length / CHUNK);
	for (let i = 0; i < parts; i++) await game.storage.set(`${key}.${i}`, text.slice(i * CHUNK, (i + 1) * CHUNK));
	await game.storage.set(key, { v: value.v, parts });
}
async function storeGet(key) {
	let v = await game.storage.get(key);
	if (v && v.parts) {
		let text = '';
		for (let i = 0; i < v.parts; i++) text += (await game.storage.get(`${key}.${i}`)) || '';
		v = JSON.parse(text);
	}
	return v ?? null;
}
async function storeRemove(key) {
	try {
		const v = await game.storage.get(key);
		if (v && v.parts) for (let i = 0; i < v.parts; i++) await game.storage.remove(`${key}.${i}`);
		await game.storage.remove(key);
	} catch (e) { storageFailed(e); }
}

// the containers this save remembers: [[id, section]] newest first
let boxIndex = { v: 1, ids: [] };
let boxIndexLoaded = false;
async function loadBoxIndex(tries = 0) {
	try {
		const v = await storeGet(BOXES_KEY);
		if (v && Array.isArray(v.ids)) boxIndex = { v: 1, ids: v.ids.filter((e) => Array.isArray(e) && Number.isInteger(e[0])) };
	} catch (e) {
		storageFailed(e);
		if (storageOk && tries < 7) setTimeout(() => loadBoxIndex(tries + 1), Math.min(30000, 1000 * 2 ** tries));
		return;
	}
	boxIndexLoaded = true;
	// the containers that are gone (or whose id is another object now): their layouts away
	if (bridge.inGame && boxIndex.ids.length) bridge.send(`${ADDON}.exists`, { list: boxIndex.ids.map(([id, sec]) => ({ id, sec })) });
}
bridge.on(`${ADDON}.exists`, async (m) => {
	const gone = new Set((Array.isArray(m.gone) ? m.gone : []).map(Number));
	if (!gone.size) return;
	boxIndex.ids = boxIndex.ids.filter(([id]) => !gone.has(id));
	for (const id of gone) if (!(ctx.box && ctx.box.id === id)) await storeRemove(`box.${id}`);
	try { await storeSet(BOXES_KEY, boxIndex); } catch (e) { storageFailed(e); }
});

let saveTimer = 0;
let boxDirty = false;
let layoutLoaded = false; // the save's layout of the player was read (adoptStored)
async function saveNow() {
	clearTimeout(saveTimer);
	saveTimer = 0;
	if (!storageOk) return;
	try {
		if (layoutLoaded) await storeSet(STORE_KEY, packMem(ctx.mem, ctx.res?.byId));
		const b = ctx.box;
		if (b && b.stored && boxDirty) {
			boxDirty = false;
			const v = packMem(b.mem, b.res?.byId);
			await storeSet(`box.${b.id}`, { v: 2, sec: b.sec, p: v.p, s: v.s });
			// the index: this one first; the oldest beyond the limit forgotten
			if (boxIndexLoaded) {
				const ids = [[b.id, b.sec], ...boxIndex.ids.filter(([id]) => id !== b.id)];
				const drop = ids.slice(BOXES_MAX);
				boxIndex.ids = ids.slice(0, BOXES_MAX);
				await storeSet(BOXES_KEY, boxIndex);
				for (const [id] of drop) await storeRemove(`box.${id}`);
			}
		}
	} catch (e) { storageFailed(e); }
}
// the places changed (by the player, or new items placed): kept at once locally, in the save a moment later
ctx.changed = (owner) => {
	lsSet(LS_LAYOUT, packMem(ctx.mem, ctx.res?.byId));
	if (owner === 'box' || owner === undefined) boxDirty = boxDirty || !!ctx.box;
	clearTimeout(saveTimer);
	saveTimer = setTimeout(saveNow, 600);
	schedule();
};

// ------------------------------------------------------------------------------------------ the container
// The page follows one container at a time through the kit's SDK: actor.nearby lists what is lootable in reach (an open
// box/stash, a dead body), container.open lets this page see it live (game.inventory(id) pushes its deltas) and
// container_gone says when the kit dropped it (far, closed, gone). Its layout comes from the storage of this save.
const REACH = 3;
let boxSeq = 0;
let boxClosedByPlayer = false;
const failedBoxes = new Set(); // not opened this time (closed, far): no automatic retry until the next opening
const WHY = { far: tx('вы отошли', 'you walked away'), closed: tx('закрыто', 'closed'), gone: tx('больше нет', 'it is gone') };
ctx.openBox = async (entry) => {
	if (!entry) return;
	if (ctx.box && ctx.box.id === entry.id) return;
	ctx.closeBox(false);
	boxClosedByPlayer = false;
	if (!bridge.inGame) { attachBox(entry); return; } // a browser: the pretend game's stash
	const seq = ++boxSeq;
	try {
		const h = await game.call('container.open', entry.id);
		if (seq !== boxSeq) { game.call('container.close', entry.id).catch(() => {}); return; }
		attachBox({ id: entry.id, sec: h?.data?.sec || entry.sec, kind: h?.data?.kind || entry.kind, name: h?.data?.name || entry.name });
	} catch (e) {
		failedBoxes.add(entry.id);
		schedule();
		kit.toast({ kind: 'warn', text: tx(`${entry.name}: ${e.code === 'E_ARGS' ? 'не открыть (закрыто или далеко)' : e.message}`, `${entry.name}: ${e.code === 'E_ARGS' ? 'cannot be opened (closed or too far)' : e.message}`) });
	}
};
function attachBox(m) {
	const seq = ++boxSeq;
	const key = bridge.inGame ? String(m.id) : 'box';
	const b = { id: m.id, key, sec: m.sec, kind: m.kind, name: m.name, inv: game.inventory(key), mem: emptyMem(), res: null,
		grids: boxGrid(ctx.cfg, m.sec, m.kind), stored: false };
	ctx.box = b;
	schedule();
	// until its layout is read the container shows its items placed by themselves, and nothing of it is saved
	const read = (tries) => storeGet(`box.${m.id}`).then((v) => {
		if (seq !== boxSeq) return;
		// another object under this id now (a released box, its id reused): its layout is not this one's
		if (v && (!v.sec || v.sec === m.sec)) b.mem = unpackMem({ ...v, b: {}, o: [] });
		b.stored = true;
		boxDirty = true; // into the index (newest first) at the next save
		schedule();
	}, (e) => {
		storageFailed(e);
		if (seq === boxSeq && storageOk && tries < 6) setTimeout(() => read(tries + 1), Math.min(16000, 1000 * 2 ** tries));
	});
	read(0);
}
if (bridge.inGame) {
	game.on('container_gone', (e) => {
		if (!ctx.box || ctx.box.id !== e?.id) return;
		kit.toast({ kind: 'info', text: tx(`${ctx.box.name}: ${WHY[e.why] || 'недоступно'}.`, `${ctx.box.name}: ${WHY[e.why] || 'not available'}.`) });
		ctx.closeBox(true, true);
		askNear();
	});
}
ctx.closeBox = (byPlayer = true, gone = false) => {
	const b = ctx.box;
	if (!b) return;
	saveNow();
	boxSeq++;
	b.inv.stop();
	ctx.box = null;
	for (const [id, o] of ctx.ovr) if (o.owner) ctx.ovr.delete(id);
	if (bridge.inGame && !gone) game.call('container.close', b.id).catch(() => {});
	if (byPlayer) boxClosedByPlayer = true;
	schedule();
};
let nearTimer = 0;
let visible = !bridge.inGame;
// what is lootable in reach, the one looked at first
async function askNear() {
	let list = [];
	try {
		const [near, target] = await game.batch([['actor.nearby', REACH, 'any', 16], ['level.get_target_obj']]);
		const tid = target?.ok && target.data ? target.data.id : null;
		const arr = near?.ok && Array.isArray(near.data) ? near.data : [];
		list = arr.filter((o) => (o.data?.lootable ?? (o.data?.kind === 'box')))
			.map((o) => ({ id: o.id, sec: o.data.sec, kind: o.data.kind, name: o.data.name, dist: o.data.dist, target: o.id === tid }))
			.sort((a, b) => (b.target - a.target) || (a.dist - b.dist))
			.slice(0, 8);
	} catch (e) { console.warn('grid_inventory: nearby', e); }
	ctx.near = list;
	// the player opened the window at a container: it opens with it (the one looked at first)
	const first = ctx.near.find((e) => !failedBoxes.has(e.id));
	if (!ctx.box && !boxClosedByPlayer && first) ctx.openBox(first);
	schedule();
}

// ---------------------------------------------------------------------------------------------- the drawing
function run() {
	queued = false;
	try { draw(); } catch (e) { console.error('grid_inventory: draw', e && e.stack || e); }
}
function draw() {
	const items = itemsFor('actor');
	const live = !!ctx.inv.info.loaded.peek();
	const outfit = items.find((it) => it.slot === 7);
	const beltMax = ctx.beltMax ?? (outfit ? ctx.infoOf(outfit).art : 0);
	const res = solve({ items, mem: ctx.mem, cfg: ctx.cfg, info: ctx.infoOf, beltMax, live, fresh: ctx.fresh, recent });
	ctx.res = res;
	const tnow = Date.now();
	for (const c of res.containers.values()) if (c.owner) recent.set(String(c.owner.id), tnow);
	if (res.overflow.some((o) => res.where.get(String(o.it.id))?.waiting)) setTimeout(schedule, 3100);
	let changed = res.changed;
	const b = ctx.box;
	if (b) {
		b.grids = boxGrid(ctx.cfg, b.sec, b.kind);
		// until its stored layout came, nothing of the container is placed for good (no autoplace saved over it)
		const bres = solve({ items: itemsFor('box'), mem: b.stored ? b.mem : emptyMem(), cfg: ctx.cfg, info: ctx.infoOf, beltMax: 0,
			live: b.stored && !!b.inv.info.loaded.peek(), fresh: ctx.fresh, equip: false, nested: false,
			roots: [{ key: 'box', kind: 'box', grids: b.grids }], order: () => ['box'] });
		b.res = bres;
		if (bres.changed && b.stored) { boxDirty = true; changed = true; }
	}
	if (changed) ctx.changed(res.changed ? undefined : 'box');
	if (ctx.selected && !ctx.find(ctx.selected)) ctx.selected = null;
	board.render(res);
	// another outfit: the belt holds another number (Lua knows it with the upgrades)
	const oid = outfit ? outfit.id : null;
	if (oid !== lastOutfit) { lastOutfit = oid; askState(); }
	for (const [id, t] of ctx.fresh) if (t < Date.now()) ctx.fresh.delete(id);
	watchBox();
}

// after a change of the game: full snapshots of the player (and the container) now and after the animations of the
// game (an equip / holster plays first and moves the item when it ends): whatever the pushes missed is put right
let reconcileTimers = [];
ctx.reconcile = () => {
	for (const t of reconcileTimers) clearTimeout(t);
	const again = () => { ctx.inv.refresh(); ctx.box?.inv.refresh(); askState(); };
	again();
	reconcileTimers = [600, 1500, 3000].map((ms) => setTimeout(again, ms));
};

ctx.select = (id) => {
	ctx.selected = id;
	if (id) document.dispatchEvent(new CustomEvent('kit:tut', { detail: 'inv.inspect' }));
	schedule();
};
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
setInterval(() => { if (ctx.ovr.size) schedule(); }, 1000);
// the container's data (its collection changes when another container is followed): an effect per collection
let boxEffect = null;
const watchBox = () => {
	const inv = ctx.box?.inv;
	if (boxEffect?.inv === inv) return;
	boxEffect?.stop?.();
	boxEffect = { inv, stop: inv ? effect(() => { inv.items.version.value; inv.info.loaded.value; schedule(); }) : null };
};
icons3d.onNoModel(() => schedule());

// the config of the containers (a file of the addon; the last one at once from localStorage)
fetch('containers.ltx').then((r) => (r.ok ? r.text() : null)).then((text) => {
	if (!text) return;
	const ltx = parseLtx(text);
	lsSet(LS_CFG, ltx);
	ctx.cfg = makeConfig(ltx);
	schedule();
}).catch(() => { /* the defaults */ });

// the layout of this save game (the localStorage copy may be another save's: the stored one wins)
// The storage may answer late (the game busy loading: a 5 s timeout of the kit): the page shows the localStorage copy
// meanwhile, asks again (1, 2, 4, 8 ... s) and writes NOTHING of the player's layout before the save's one was read -
// else a late answer would find its layout overwritten by the copy of another save.
let adopting = false;
async function adoptStored(tries = 0) {
	if (adopting && tries === 0) return;
	adopting = true;
	let v;
	try { v = await storeGet(STORE_KEY); }
	catch (e) {
		storageFailed(e);
		if (storageOk && tries < 7) { setTimeout(() => adoptStored(tries + 1), Math.min(30000, 1000 * 2 ** tries)); return; }
		adopting = false;
		return;
	}
	adopting = false;
	const first = !layoutLoaded;
	layoutLoaded = true;
	if (!v) { if (first) ctx.changed(); return; } // a save without a layout yet: this one becomes it
	const m = unpackMem(v);
	if (JSON.stringify(packMem(m)) === JSON.stringify(packMem(ctx.mem))) return;
	ctx.mem = m;
	lsSet(LS_LAYOUT, packMem(m));
	schedule();
}
adoptStored();
loadBoxIndex();
askState();

// ------------------------------------------------------------------------------------ shown / hidden / close
// The game keeps the view loaded and hidden between openings (webui_inventory: 'shown' / 'hidden'; the kit's
// 'kit.visible' too). While hidden the page has no frames: the 3D windows pause, no container is followed.
function onShown() {
	visible = true;
	icons3d.suspend(false);
	document.documentElement.classList.remove('gi-hidden');
	askState();
	// another save may have been loaded meanwhile: its layout is read again, nothing is written before that
	if (!adopting) { layoutLoaded = false; adoptStored(); }
	ctx.inv.refresh();
	boxClosedByPlayer = false;
	failedBoxes.clear();
	askNear();
	clearInterval(nearTimer);
	nearTimer = setInterval(() => { if (visible) askNear(); }, 2500);
	schedule();
	// the game's models of this opening are new: the kit must send the windows again. icons3d.reset() if the kit has
	// it; else nudge the page by a pixel for two frames (the kit sends only when the windows move)
	if (typeof icons3d.reset === 'function') { icons3d.reset(); return; }
	root.classList.add('gi-nudge');
	requestAnimationFrame(() => requestAnimationFrame(() => { root.classList.remove('gi-nudge'); icons3d.dirty(); }));
}
function onHidden() {
	visible = false;
	clearInterval(nearTimer);
	board.cancel();
	kit.layers.closeTop?.('hidden');
	tooltip.hide();
	ctx.closeBox(false);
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

// a browser (no game): a backpack from the pretend game and its stash ('box'), so the preview shows the containers
if (!bridge.inGame) {
	ctx.beltMax = 3;
	const extra = [
		{ id: 9101, sec: 'equ_military_pack', name: tx('Военный рюкзак', 'Military backpack'), short: tx('Рюкзак', 'Backpack'), cat: 'outfit', w: 2, h: 2, weight: 1.24, cost: 9000, cond: 0.9, slot: 13 },
		{ id: 9102, sec: 'itm_backpack', name: tx('Рюкзак', 'Backpack'), short: tx('Рюкзак', 'Backpack'), cat: 'outfit', w: 2, h: 2, weight: 0.82, cost: 2500, cond: 0.7 },
	];
	setTimeout(() => {
		ctx.info.set('equ_military_pack', { slot: 13, art: 0, aiw: 41, box: 0, kind: 'i_backpack', cls: 'EQ_BAKPK', quick: false });
		ctx.info.set('itm_backpack', { slot: 13, art: 0, aiw: 21, box: 0, kind: 'i_backpack', cls: 'EQ_BAKPK', quick: false });
		// the pretend game sends its whole inventory after an action: the extras come back each time
		effect(() => {
			ctx.inv.items.version.value;
			const miss = extra.filter((x) => !ctx.inv.items.get(x.id) && !ctx.box?.inv.items.get(x.id));
			if (miss.length) queueMicrotask(() => ctx.inv.items.patch(miss, []));
		});
		askNear();
	}, 300);
}

schedule();
window.gridInventory = ctx; // DevTools
ctx.debug = { adoptStored, saveNow, get layoutLoaded() { return layoutLoaded; }, set layoutLoaded(v) { layoutLoaded = v; } };
