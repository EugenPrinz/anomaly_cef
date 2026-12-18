// grid_inventory: the model. The game has one flat inventory (slots, belt, ruck); this addon lays the ruck out on grids
// of containers (pockets, a lining, the pouches of the worn outfit, the worn backpack, backpacks/outfits carried in the
// ruck) and keeps WHERE each item lies as its own data (mem, saved in the save game by game.storage). The game state is
// never changed for a placement: only equip/unequip/use/drop/unload (SDK) and the ammo merge/split/quick slots (Lua).
//
//   mem = { p: { id: [gridKey, x, y, rot] }, s: { memberId: headId }, b: { id: beltIndex }, o: [open container ids] }
//   gridKey = '<container>#<n>': 'pockets#0', 'lining#0', 'rig:<outfit id>#2', 'pack:<backpack id>#0'
//   solve(...) -> what to draw: slots, belt, grids with their items (stacks), overflow; it also places new items
//   (mem changes then: res.changed)

// ------------------------------------------------------------------------------------------------------------ config
export const DEFAULT_CFG = {
	actor: { pockets: '1x1, 1x1, 1x1, 1x1', lining: '2x2' },
	backpack: { itm_backpack: '5x4', equ_small_pack: '6x4', equ_small_military_pack: '6x5', equ_military_pack: '7x5', equ_tourist_pack: '7x6', kit_hunt: '6x4' },
	backpack_by_weight: { 15: '4x4', 25: '5x4', 32: '6x4', 38: '6x5', 44: '7x5', 999: '7x6' },
	rig: { without_outfit: 'none' },
	rig_by_weight: { 2: '1x2', 5: '1x2, 1x2', 12: '1x2, 1x2, 2x2', 20: '1x2, 1x2, 1x2, 2x2', 30: '1x2, 1x2, 1x2, 1x2, 2x2', 999: '1x2, 1x2, 1x2, 1x2, 2x2, 2x2' },
	stack: { max: '5', categories: 'consumable, misc', never: '' },
	autoplace: { ammo: 'rig, pockets, backpack', consumable: 'rig, pockets, backpack', default: 'backpack, rig, pockets' },
	box: { default: '8x12', stalker: '8x8', monster: '4x3', inv_backpack: '8x10' },
};

// a tiny ltx reader: [section], key = value, ; comments (no inheritance, no includes)
export function parseLtx(text) {
	const out = {};
	let cur = null;
	for (const raw of String(text).split(/\r?\n/)) {
		const line = raw.replace(/;.*$/, '').trim();
		if (!line) continue;
		const sec = line.match(/^\[([^\]]+)\]/);
		if (sec) { cur = out[sec[1].trim()] = out[sec[1].trim()] || {}; continue; }
		if (!cur) continue;
		const i = line.indexOf('=');
		if (i < 0) cur[line] = '';
		else cur[line.slice(0, i).trim()] = line.slice(i + 1).trim();
	}
	return out;
}

export function makeConfig(ltx) {
	const c = {};
	for (const k of Object.keys(DEFAULT_CFG)) c[k] = { ...DEFAULT_CFG[k], ...((ltx && ltx[k]) || {}) };
	const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
	const grids = (s) => (String(s).trim().toLowerCase() === 'none' ? [] : list(s).map((g) => {
		const m = g.match(/^(\d+)\s*[xх×*]\s*(\d+)$/i);
		return m ? { w: Math.max(1, Math.min(12, +m[1])), h: Math.max(1, Math.min(12, +m[2])) } : null;
	}).filter(Boolean));
	const byWeight = (o) => Object.entries(o).map(([k, v]) => [Number(k), grids(v)]).filter(([k]) => Number.isFinite(k)).sort((a, b) => a[0] - b[0]);
	const map = (o) => new Map(Object.entries(o).map(([k, v]) => [k, grids(v)]));
	return {
		pockets: grids(c.actor.pockets),
		lining: grids(c.actor.lining),
		backpack: map(c.backpack),
		backpackByWeight: byWeight(c.backpack_by_weight),
		rig: map(c.rig),
		rigByWeight: byWeight(c.rig_by_weight),
		stackMax: Math.max(1, Math.min(50, Number(c.stack.max) || 5)),
		stackCats: new Set(list(c.stack.categories)),
		stackNever: new Set(list(c.stack.never)),
		autoplace: Object.fromEntries(Object.entries(c.autoplace).map(([k, v]) => [k, list(v)])),
		box: map(c.box),
	};
}
const pick = (table, weight) => {
	for (const [k, g] of table) if (weight <= k) return g;
	return table.length ? table[table.length - 1][1] : [];
};

// ------------------------------------------------------------------------------------------------------ the sections
// What the kit does not say of a section comes from Lua (webui_grid_inventory.script: slot, art, aiw, box, kind, cls,
// quick). Until it comes (and in a browser) a guess by the section name and category.
export function guessInfo(it) {
	const s = it.sec || '';
	let slot = 0;
	if (it.cat === 'weapon') {
		if (/knife|axe|machete/.test(s)) slot = 1;
		else if (/^grenade|_f1$|rgd5/.test(s)) slot = 4;
		else if (/binoc/.test(s)) slot = 5;
		else if (/bolt/.test(s)) slot = 6;
		else slot = (it.w || 1) <= 3 ? 2 : 3;
	} else if (it.cat === 'outfit') slot = /helm|mask|respirator|hood|gasmask/.test(s) ? 12 : 7;
	else if (/backpack|_pack$|kit_hunt/.test(s)) slot = 13;
	else if (/^detector/.test(s)) slot = 9;
	else if (/torch|flashlight/.test(s)) slot = 10;
	else if (/^device_pda/.test(s)) slot = 8;
	return { slot, art: it.cat === 'outfit' && slot === 7 ? 2 : 0, aiw: slot === 13 ? 30 : slot === 7 ? 10 : 0, box: it.cat === 'ammo' ? 30 : 0, kind: slot === 13 ? 'i_backpack' : '', cls: '', quick: it.cat === 'consumable', guess: true };
}

// the slots of Anomaly (ui_inventory.script slot_cell): base slot -> the slots it may go into
export const SLOT_FITS = { 1: [1], 2: [2, 1, 3], 3: [3, 2], 4: [4], 5: [5], 6: [6], 7: [7], 8: [8], 9: [9], 10: [10], 11: [11], 12: [12], 13: [13] };

// ------------------------------------------------------------------------------------------------------------- model
export const dims = (it, rot) => (rot ? { w: it.h || 1, h: it.w || 1 } : { w: it.w || 1, h: it.h || 1 });
export const isBackpack = (inf) => !!inf && (inf.slot === 13 || inf.kind === 'i_backpack' || inf.cls === 'EQ_BAKPK');
export const isOutfit = (inf) => !!inf && inf.slot === 7;

export function containerSpec(it, inf, cfg) {
	if (!inf) return null;
	if (isBackpack(inf)) return { kind: 'pack', key: `pack:${it.id}`, grids: cfg.backpack.get(it.sec) || pick(cfg.backpackByWeight, inf.aiw || 0) };
	if (isOutfit(inf)) {
		const g = cfg.rig.has(it.sec) ? cfg.rig.get(it.sec) : pick(cfg.rigByWeight, inf.aiw || 0);
		return g.length ? { kind: 'rig', key: `rig:${it.id}`, grids: g } : null;
	}
	return null;
}

// may these lie as one stack (page-side: each stays its own object in the game)
export function stackKey(it, inf, cfg) {
	if (!cfg.stackCats.has(it.cat) || cfg.stackNever.has(it.sec) || it.quest || it.mag || it.upg) return null;
	if (it.cond != null && it.cond < 0.995) return null;
	if (it.slot != null || it.belt) return null;
	if (inf && (isBackpack(inf) || isOutfit(inf))) return null;
	return `${it.sec}|${it.uses ?? ''}|${it.max_uses ?? ''}`;
}

export const emptyMem = () => ({ p: {}, s: {}, b: {}, o: [] });

// the grid of a container of the world (a stash, a box, a body): by its section, else by its kind (containers.ltx [box])
export function boxGrid(cfg, sec, kind) {
	const g = cfg.box.get(sec) || cfg.box.get(kind) || cfg.box.get('default') || [{ w: 8, h: 8 }];
	return g.length ? g : [{ w: 8, h: 8 }];
}

// the owner of a grid key ('pack:12#0' -> '12'; 'pockets#0' -> null)
export const ownerOf = (gk) => { const m = /^(?:pack|rig):(\d+)#/.exec(gk || ''); return m ? m[1] : null; };
export const ckeyOf = (gk) => String(gk).replace(/#\d+$/, '');

// S: { items, mem, cfg, info(sec) -> inf, beltMax, live, fresh (Map id -> ms: placements of items about to come),
//      recent (Map container owner id -> ms it was last seen: its contents wait 3 s for it instead of moving),
//      roots: [{ key, kind, grids }] (default: the actor's pockets and lining), nested = true (backpacks / outfits
//      have grids), equip = true (slots and belt), order(it) -> [container names] (default: cfg.autoplace) }
export function solve(S) {
	const { mem, cfg } = S;
	const now = Date.now();
	const res = {
		slots: new Map(),       // slot -> item
		belt: [],               // index -> item | null
		beltMax: S.beltMax,
		containers: new Map(),  // container key -> { key, kind, owner (item | null), label, grids: [gk] }
		grids: new Map(),       // gk -> { gk, ck, n, cols, rows, cells: [{ it, x, y, rot, members, n }], occ }
		where: new Map(),       // id -> { kind: 'slot'|'belt'|'grid'|'over'|'member', ... }
		heads: new Map(),       // head id -> [member items]
		overflow: [],           // [{ it, members }]
		byId: new Map(),
		changed: false,
	};
	const items = S.items;
	for (const it of items) res.byId.set(String(it.id), it);
	const info = (it) => S.info(it);

	// ----- containers and their grids
	const addContainer = (key, kind, owner, grids) => {
		const c = { key, kind, owner, grids: [] };
		grids.forEach((g, n) => {
			const gk = `${key}#${n}`;
			c.grids.push(gk);
			res.grids.set(gk, { gk, ck: key, n, cols: g.w, rows: g.h, cells: [], occ: Array.from({ length: g.h }, () => new Array(g.w).fill(null)) });
		});
		res.containers.set(key, c);
	};
	const roots = S.roots || [{ key: 'pockets', kind: 'pockets', grids: cfg.pockets }, { key: 'lining', kind: 'lining', grids: cfg.lining }];
	for (const r of roots) addContainer(r.key, r.kind, null, r.grids);
	if (S.nested !== false) {
		for (const it of items) {
			const spec = containerSpec(it, info(it), cfg);
			if (spec && spec.grids.length) addContainer(spec.key, spec.kind, it, spec.grids);
		}
	}
	const equip = S.equip !== false;

	// ----- slots and belt
	const ruck = [];
	const beltItems = [];
	for (const it of items) {
		const id = String(it.id);
		if (equip && it.slot != null) {
			if (!res.slots.has(it.slot)) { res.slots.set(it.slot, it); res.where.set(id, { kind: 'slot', slot: it.slot }); continue; }
		}
		if (equip && it.belt) { beltItems.push(it); continue; }
		ruck.push(it);
	}
	const beltLen = Math.max(S.beltMax || 0, beltItems.length);
	res.belt = new Array(beltLen).fill(null);
	const unBelt = [];
	beltItems.sort((a, b) => (mem.b[a.id] ?? 99) - (mem.b[b.id] ?? 99));
	for (const it of beltItems) {
		const want = mem.b[it.id];
		if (want != null && want < beltLen && !res.belt[want]) res.belt[want] = it;
		else unBelt.push(it);
	}
	for (const it of unBelt) {
		const i = res.belt.indexOf(null);
		res.belt[i] = it;
		if (mem.b[it.id] !== i) { mem.b[it.id] = i; res.changed = true; }
	}
	res.belt.forEach((it, i) => { if (it) res.where.set(String(it.id), { kind: 'belt', index: i }); });

	// ----- stacks: member -> head (both in the ruck, the same stack key, at most stackMax)
	const ruckIds = new Map(ruck.map((it) => [String(it.id), it]));
	// a stored place of another object (X-Ray reuses the ids of released objects): forgotten
	for (const it of ruck) {
		const e = mem.p[it.id];
		if (e && e[4] && e[4] !== it.sec) { delete mem.p[it.id]; delete mem.s[it.id]; res.changed = true; }
	}
	const plain = (it) => (equip ? it : { ...it, slot: undefined, belt: undefined });
	const sk = new Map(ruck.map((it) => [String(it.id), stackKey(plain(it), info(it), cfg)]));
	const groups = new Map(); // old head id -> [member items]
	for (const [m, hd] of Object.entries(mem.s)) {
		const mi = ruckIds.get(m);
		if (!mi) { if (S.live && !(S.fresh && S.fresh.get(m) > now)) { delete mem.s[m]; res.changed = true; } continue; }
		if (!sk.get(m)) { delete mem.s[m]; res.changed = true; continue; }
		if (!groups.has(hd)) groups.set(hd, []);
		groups.get(hd).push(mi);
	}
	for (const [hd, members] of groups) {
		const head = ruckIds.get(hd);
		const valid = head && !mem.s[hd] && sk.get(hd) && members.every((m) => sk.get(String(m.id)) === sk.get(hd));
		if (valid) {
			const keep = members.slice(0, cfg.stackMax - 1);
			for (const m of members.slice(cfg.stackMax - 1)) { delete mem.s[m.id]; res.changed = true; }
			res.heads.set(hd, keep);
			continue;
		}
		// the head is gone (used, dropped, equipped): the first member is the head now, where the head was
		const byKey = new Map();
		for (const m of members) {
			const k = sk.get(String(m.id));
			if (!byKey.has(k)) byKey.set(k, []);
			byKey.get(k).push(m);
		}
		for (const list of byKey.values()) {
			const nh = String(list[0].id);
			delete mem.s[nh];
			if (mem.p[hd] && !mem.p[nh]) mem.p[nh] = mem.p[hd];
			const rest = list.slice(1, cfg.stackMax);
			for (const m of rest) mem.s[m.id] = nh;
			for (const m of list.slice(cfg.stackMax)) delete mem.s[m.id];
			res.heads.set(nh, rest);
		}
		res.changed = true;
	}
	for (const [hd, members] of res.heads) for (const m of members) res.where.set(String(m.id), { kind: 'member', head: hd });

	// ----- the heads on their grids
	const heads = ruck.filter((it) => !mem.s[it.id]);
	const fits = (g, x, y, w, h) => {
		if (x < 0 || y < 0 || x + w > g.cols || y + h > g.rows) return false;
		for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) if (g.occ[r][c]) return false;
		return true;
	};
	const put = (g, it, x, y, rot) => {
		const d = dims(it, rot);
		const id = String(it.id);
		for (let r = y; r < y + d.h; r++) for (let c = x; c < x + d.w; c++) g.occ[r][c] = id;
		const members = res.heads.get(id) || [];
		g.cells.push({ it, x, y, rot, members, n: 1 + members.length });
		res.where.set(id, { kind: 'grid', gk: g.gk, x, y, rot });
	};
	// a container may not go into itself or into anything inside it
	const inside = (gk, id) => {
		const seen = new Set();
		let o = ownerOf(gk);
		while (o && !seen.has(o)) {
			if (o === id) return true;
			seen.add(o);
			const p = mem.p[o];
			o = p ? ownerOf(p[0]) : null;
		}
		return false;
	};
	const rest = [];
	// the placed ones first, the outer ones before the nested (the occupancy does not depend on it, the order is stable)
	const placed = heads.filter((it) => mem.p[it.id]).sort((a, b) => String(mem.p[a.id][0]).localeCompare(String(mem.p[b.id][0])) || a.id - b.id);
	for (const it of placed) {
		const [gk, x, y, r] = mem.p[it.id];
		const g = res.grids.get(gk);
		const d = dims(it, !!r);
		if (g && !inside(gk, String(it.id)) && fits(g, x, y, d.w, d.h)) put(g, it, x, y, !!r);
		else rest.push(it);
	}
	for (const it of heads) if (!mem.p[it.id]) rest.push(it);

	// ----- new items: join a stack, else the first free spot by the autoplace order, else "no room"
	const worn = (slot) => res.slots.get(slot);
	const gridsOf = (name) => {
		if (name !== 'backpack' && name !== 'rig') return res.containers.get(name)?.grids || [];
		if (name === 'backpack') { const b = worn(13); return (b && res.containers.get(`pack:${b.id}`)?.grids) || []; }
		if (name === 'rig') { const o = worn(7); return (o && res.containers.get(`rig:${o.id}`)?.grids) || []; }
		return [];
	};
	const firstFit = (g, it) => {
		for (const rot of [false, true]) {
			const d = dims(it, rot);
			if (rot && d.w === d.h) continue;
			for (let y = 0; y + d.h <= g.rows; y++) for (let x = 0; x + d.w <= g.cols; x++) if (fits(g, x, y, d.w, d.h)) return { x, y, rot };
		}
		return null;
	};
	rest.sort((a, b) => (b.w * b.h) - (a.w * a.h) || a.id - b.id);
	for (const it of rest) {
		const id = String(it.id);
		// its container was here a moment ago (it moves between owners, a push is half way): wait, keep the place
		const e = mem.p[id];
		const eo = e && !res.grids.has(e[0]) ? ownerOf(e[0]) : null;
		if (eo && S.recent && S.recent.get(eo) > now - 3000) {
			res.overflow.push({ it, members: res.heads.get(id) || [] });
			res.where.set(id, { kind: 'over', waiting: true });
			continue;
		}
		const key = sk.get(id);
		// join a stack of the same items that has room (on a grid)
		if (key) {
			let joined = false;
			for (const [hd, members] of res.heads) {
				if (sk.get(hd) !== key || members.length + 1 >= cfg.stackMax) continue;
				const w = res.where.get(hd);
				if (!w || w.kind !== 'grid') continue;
				mem.s[id] = hd;
				delete mem.p[id];
				members.push(it);
				const cell = res.grids.get(w.gk).cells.find((c) => String(c.it.id) === hd);
				if (cell) cell.n = 1 + members.length;
				res.where.set(id, { kind: 'member', head: hd });
				res.changed = true;
				joined = true;
				break;
			}
			if (!joined) {
				// a single one on a grid becomes a head of a stack
				for (const g of res.grids.values()) {
					const cell = g.cells.find((c) => c.n === 1 && String(c.it.id) !== id && sk.get(String(c.it.id)) === key && !mem.s[c.it.id]);
					if (!cell) continue;
					const hd = String(cell.it.id);
					mem.s[id] = hd;
					delete mem.p[id];
					cell.members.push(it);
					cell.n = 1 + cell.members.length;
					res.heads.set(hd, cell.members);
					res.where.set(id, { kind: 'member', head: hd });
					res.changed = true;
					joined = true;
					break;
				}
			}
			if (joined) continue;
		}
		const order = S.order ? S.order(it) : (cfg.autoplace[it.cat] || cfg.autoplace.default || ['backpack', 'rig', 'pockets']);
		let done = false;
		for (const name of order) {
			for (const gk of gridsOf(name)) {
				if (inside(gk, id)) continue;
				const g = res.grids.get(gk);
				const f = firstFit(g, it);
				if (f) { put(g, it, f.x, f.y, f.rot); mem.p[id] = [gk, f.x, f.y, f.rot ? 1 : 0]; res.changed = true; done = true; break; }
			}
			if (done) break;
		}
		if (!done) {

			res.overflow.push({ it, members: res.heads.get(id) || [] });
			res.where.set(id, { kind: 'over' });
		}
	}

	// ----- forget the places of items that are gone (only with the live data, not the cached one)
	if (S.live) {
		for (const id of Object.keys(mem.p)) {
			if (res.byId.has(id)) continue;
			if (S.fresh && S.fresh.get(id) > now) continue;
			delete mem.p[id];
			res.changed = true;
		}
		for (const id of Object.keys(mem.b)) if (!res.byId.has(id)) { delete mem.b[id]; res.changed = true; }
		for (const id of Object.keys(mem.p)) {
			const it = res.byId.get(id);
			if (equip && it && (it.slot != null || it.belt)) { delete mem.p[id]; res.changed = true; }
		}
		const o = mem.o.filter((id) => res.containers.has(`pack:${id}`) || res.containers.has(`rig:${id}`));
		if (o.length !== mem.o.length) { mem.o = o; res.changed = true; }
	}
	return res;
}

// would an item `id` land inside itself on grid gk (a container into its own grid or into something it holds)
export function insideOf(mem, gk, id) {
	const seen = new Set();
	let o = ownerOf(gk);
	id = String(id);
	while (o && !seen.has(o)) {
		if (o === id) return true;
		seen.add(o);
		const p = mem.p[o];
		o = p ? ownerOf(p[0]) : null;
	}
	return false;
}

// all the items in a container and in the containers inside it (for "drop with the contents", the search)
export function contentsOf(res, ownerId) {
	const out = [];
	const seen = new Set([String(ownerId)]);
	const walk = (oid) => {
		for (const key of [`pack:${oid}`, `rig:${oid}`]) {
			const c = res.containers.get(key);
			if (!c) continue;
			for (const gk of c.grids) {
				for (const cell of res.grids.get(gk).cells) {
					const id = String(cell.it.id);
					if (seen.has(id)) continue;
					seen.add(id);
					out.push(cell.it, ...cell.members);
					walk(id);
				}
			}
		}
	};
	walk(String(ownerId));
	return out;
}

// the stored form of mem (compact) and back
// v2: a place carries the section of its item ([grid, x, y, turn, section]): an id the game gave to another object
// since (ids of released objects are reused) does not inherit it. byId: the items now (their sections)
export function packMem(mem, byId) {
	const p = {};
	for (const [k, e] of Object.entries(mem.p)) {
		const sec = byId?.get(k)?.sec || e[4];
		p[k] = sec ? [e[0], e[1], e[2], e[3] ? 1 : 0, sec] : [e[0], e[1], e[2], e[3] ? 1 : 0];
	}
	return { v: 2, p, s: mem.s, b: mem.b, o: mem.o };
}
export function unpackMem(v) {
	const m = emptyMem();
	if (!v || typeof v !== 'object' || (v.v !== 1 && v.v !== 2)) return m;
	if (v.p && typeof v.p === 'object') for (const [k, a] of Object.entries(v.p)) {
		if (Array.isArray(a) && typeof a[0] === 'string' && Number.isInteger(a[1]) && Number.isInteger(a[2])) {
			m.p[k] = [a[0], a[1], a[2], a[3] ? 1 : 0];
			if (typeof a[4] === 'string' && a[4]) m.p[k].push(a[4]);
		}
	}
	if (v.s && typeof v.s === 'object') for (const [k, h] of Object.entries(v.s)) if (k !== String(h)) m.s[k] = String(h);
	if (v.b && typeof v.b === 'object') for (const [k, i] of Object.entries(v.b)) if (Number.isInteger(i)) m.b[k] = i;
	if (Array.isArray(v.o)) m.o = v.o.map(String).slice(0, 8);
	return m;
}
