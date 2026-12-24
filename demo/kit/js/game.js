// webui kit: the game data on the page, over the protocol of scripts/webui_kit.script (see kit/README.md).
//
//   const actor = game.actor();                 // a store: actor.hp.value, actor.money.value ... (pushed by Lua)
//   const inv = game.inventory('actor');        // { items: collection, info: store({ money, weight, max_weight, owner }) }
//   ui.itemGrid({ items: inv.items, ... })      // the grid redraws only the items that changed
//   await game.act('use', item.id)             // use, drop, move (to), equip, unequip, unload -> { ok, error }
//   const full = await game.item(item.id)       // + description, upgrades
//
// The game API ("lua_help for pages", scripts/webui_kit_api.script, whitelist in js/api_catalog.js, types in game.d.ts):
//   await game.call('actor.money')                   any function of the catalog by name
//   await game.actor.give_money(500)                 the same through namespaces: actor, level, ini, alife, news, ui,
//   await game.level.name(); await game.translate_string('st_x')      item, storage, api (+ game.translate_string ...)
//   const o = await game.level.get_target_obj(); await o?.health()      objects come back as handles
//   await game.object(id).section()
//   const [a, b] = await game.batch([['actor.money'], ['level.name']])  -> [{ ok, data | error }]
//   const off = game.on('actor_hit', (e) => ...)     events of the game
//   await game.storage.set('best', 42)               the addon's storage in the save game
//   game.as('my_addon')                              the same, the calls of an addon module inside this page (via):
//                                                    the loader gives every module its own kit.game like that
// Errors are GameError with e.code: E_PERMISSION, E_ARGS, E_NOT_FOUND, E_RATE, E_FAILED, E_TIMEOUT, ...
import * as bridge from './bridge.js';
import { GameError, toError } from './bridge.js';
import { store, collection, batch, signal, asList } from './state.js';
import { CATALOG } from './api_catalog.js';
import { tex } from './textures.js';

let actorStore = null;
// Lua sends an empty table as {} (it can not tell an empty array): lists are arrays here
const arr = asList;
const invs = new Map();

// ------------------------------------------------------------------------------- the last known data (first paint)
// The actor and the player's inventory are kept in localStorage as they were last: a page (or a tab) paints them in
// its first frame, the live data replaces them a frame later. Only the player's own (a box may be another box).
const CACHE = 'kit.data.';
const loadCache = (k) => { try { return JSON.parse(localStorage.getItem(CACHE + k) || 'null'); } catch { return null; } };
const saveTimers = new Map();
const saveCache = (k, get) => {
	if (saveTimers.has(k)) return;
	saveTimers.set(k, setTimeout(() => { saveTimers.delete(k); try { localStorage.setItem(CACHE + k, JSON.stringify(get())); } catch { /* full */ } }, 1000));
};

// v: Lua counts the messages of a subscription; a gap (a lost message) -> ask for a full one again
function versioned(resync) {
	let v = null;
	return (m) => {
		if (m.v == null) return true;
		if (m.full || v == null) { v = m.v; return true; }
		if (m.v !== v + 1) { v = null; resync(); return false; }
		v = m.v;
		return true;
	};
}

// the actor: { name, community, rank, hp, stamina, radiation, bleeding, psy, satiety, thirst, sleep, money, weight,
// max_weight, ... } as signals; Lua pushes what changed (at once after an action)
function actor({ every } = {}) {
	if (actorStore) return actorStore;
	actorStore = store(loadCache('actor') || {});
	const ok = versioned(() => bridge.send({ type: 'kit.sub', topic: 'actor', every }));
	actorStore.stop = bridge.subscribe('actor', (m) => {
		if (!ok(m) && !m.full) return;
		actorStore.set(m.data || {});
		saveCache('actor', () => Object.fromEntries(Object.keys(actorStore).map((k) => [k, actorStore[k].peek()])));
	}, { every });
	return actorStore;
}

// an inventory: 'actor' (or 0) - the player, else the id of an NPC / a box / a trader the Lua side allowed for this
// view (webui_kit.allow(view, id)). Lua sends it all once, then only the items that changed or left, the moment they
// change. The player's one starts from the last known (cached) items: no empty first frame.
const own = (key) => key === 'actor' || key === '0';
function inventory(id = 'actor', { every } = {}) {
	const key = String(id);
	if (invs.has(key)) return invs.get(key);
	const items = collection((it) => it.id);
	const info = store({ money: 0, weight: 0, max_weight: 0, owner: null, loaded: false, cached: false });
	if (own(key)) {
		const c = loadCache(`inv.${key}`);
		if (c && Array.isArray(c.items)) {
			items.reset(c.items);
			info.set({ money: c.money ?? 0, weight: c.weight ?? 0, max_weight: c.max_weight ?? 0, owner: c.owner ?? null, cached: true });
		}
	}
	const resync = () => bridge.send({ type: 'kit.sub', topic: 'inv', id: key, every });
	const ok = versioned(resync);
	const apply = (m) => {
		if (!ok(m)) return;
		batch(() => {
			if (m.full) items.reset(arr(m.items).filter((it) => !heldOut(key, it.id)));
			else items.patch(arr(m.set).filter((it) => !heldOut(key, it.id)), arr(m.del).filter((d) => !heldIn(key, d)));
			const patch = { loaded: true, cached: false };
			for (const k of ['money', 'weight', 'max_weight', 'owner', 'error']) if (m[k] !== undefined) patch[k] = m[k];
			info.set(patch);
		});
		if (own(key)) saveCache(`inv.${key}`, () => ({ items: items.values(), money: info.money.peek(), weight: info.weight.peek(), max_weight: info.max_weight.peek(), owner: info.owner.peek() }));
	};
	const stop = bridge.subscribe('inv', apply, { id: key, every });
	const inv = { id: key, items, info, stop: () => { stop(); invs.delete(key); }, refresh: resync };
	invs.set(key, inv);
	return inv;
}

// ------------------------------------------------------------------------------------------- optimistic actions
// An action shows its result at once: the item leaves / moves / changes in the page's data before Lua answers; an
// error answer puts it back. While it is under way, a push that Lua sent before it saw the action can not undo it on
// the page (heldOut / heldIn); the push after the action (the next game frame) is the truth.
const underWay = new Map(); // item id -> { from: inv key, to: inv key | null }
const heldOut = (invKey, itemId) => { const u = underWay.get(String(itemId)); return !!u && u.from === invKey && u.to !== invKey; };
const heldIn = (invKey, itemId) => { const u = underWay.get(String(itemId)); return !!u && u.to === invKey; };
function findItem(id) {
	for (const inv of invs.values()) { const it = inv.items.get(id); if (it) return { inv, it }; }
	return null;
}
function optimistic(action, id, extra) {
	const f = findItem(id);
	if (!f) return null;
	const { inv, it } = f;
	const k = String(id);
	const put = (target, item) => target.items.patch([item], []);
	const take = (target) => target.items.patch([], [k]);
	switch (action) {
	case 'drop':
		underWay.set(k, { from: inv.id, to: null });
		take(inv);
		return () => put(inv, it);
	case 'move': {
		const to = extra.to != null ? invs.get(String(extra.to)) : null;
		if (!to || to === inv) return null;
		underWay.set(k, { from: inv.id, to: to.id });
		batch(() => { take(inv); put(to, it); });
		return () => batch(() => { to.items.patch([], [k]); put(inv, it); });
	}
	case 'equip': {
		if (extra.slot == null) return null; // the slot comes from the section in Lua: no guess
		const n = Number(extra.slot);
		const old = inv.items.values().find((x) => x.slot === n && String(x.id) !== k);
		const was = old && { ...old };
		batch(() => { if (old) { const o = { ...old }; delete o.slot; put(inv, o); } put(inv, { ...it, slot: n }); });
		return () => batch(() => { put(inv, it); if (was) put(inv, was); });
	}
	case 'unequip': {
		const n = { ...it };
		delete n.slot;
		put(inv, n);
		return () => put(inv, it);
	}
	case 'use':
		if (it.uses > 1) put(inv, { ...it, uses: it.uses - 1 });
		else if (it.count > 1) put(inv, { ...it, count: it.count - 1 });
		else { underWay.set(k, { from: inv.id, to: null }); take(inv); }
		return () => put(inv, it);
	case 'unload':
		if (!it.mag) return null;
		put(inv, { ...it, mag: { ...it.mag, n: 0 } });
		return () => put(inv, it);
	default:
		return null;
	}
}

// an action on an item: game.act('move', id, { to: 'actor' }) -> { ok, error }. Optimistic (above): the page shows it
// at once; { optimistic: false } waits for the game.
async function act(action, id, extra = {}) {
	const { optimistic: opt = true, ...rest } = extra || {};
	let undo = null;
	try { undo = opt ? optimistic(action, id, rest) : null; } catch (e) { console.error('webui kit: optimistic', e); }
	let r;
	try {
		r = await bridge.request('act', { act: action, id, ...rest });
	} catch (e) {
		r = { ok: false, error: e.message };
	}
	underWay.delete(String(id));
	if ((!r || r.ok === false) && undo) undo();
	return r;
}

const item = (id) => bridge.request('item', { id });

// strings of the game and key names, asked in batches: t('st_ui_trade') -> a signal (the id until it comes)
function batcher(op, field) {
	const cache = new Map();   // id -> signal
	let want = new Set();
	let timer = 0;
	const flush = async () => {
		timer = 0;
		const ids = [...want];
		want = new Set();
		try {
			const got = await bridge.request(op, { [field]: ids });
			batch(() => { for (const id of ids) if (got && got[id] != null) cache.get(id).value = got[id]; });
		} catch { /* no game: the fallbacks stay */ }
	};
	return (id, fallback) => {
		let s = cache.get(id);
		if (!s) {
			s = signal(fallback ?? id);
			cache.set(id, s);
			want.add(id);
			if (!timer) timer = setTimeout(flush, 0);
		}
		return s;
	};
}
const t = batcher('strings', 'ids');
const key = batcher('keys', 'binds');

// the picture of an item: its native inventory icon, served by the engine (/icon/<section>.png); a page or an addon
// may set another resolver: game.icon.resolver = (item) => url | null
const icon = Object.assign((it) => {
	if (icon.resolver) return icon.resolver(it);
	if (it.icon) return it.icon;
	return tex.icons && it.sec ? tex.icon(it.sec) : null;
}, { resolver: null });

// ------------------------------------------------------------------------------------------------- the game API
const FNS = new Map(CATALOG.functions.map((f) => [f.name, f]));
const EVENTS = new Map(CATALOG.events.map((e) => [e.name, e]));

// early checks on the page (the game checks again, and more: sections, objects, reach, permissions)
function precheck(f, args) {
	if (!f) return null;
	if (args.length > f.args.length) return `${f.name} takes ${f.args.length} argument(s), got ${args.length}`;
	for (let i = 0; i < f.args.length; i++) {
		const s = f.args[i], v = args[i];
		if (v === undefined || v === null) { if (!s.opt) return `${f.name}: argument ${i + 1} (${s.name}) is required`; continue; }
		const bad = (why) => `${f.name}: argument ${i + 1} (${s.name}): ${why}`;
		if (s.type === 'int' || s.type === 'number') {
			if (typeof v !== 'number' || !Number.isFinite(v)) return bad('a number expected');
			if (s.type === 'int' && !Number.isInteger(v)) return bad('an integer expected');
			if ((s.min != null && v < s.min) || (s.max != null && v > s.max)) return bad(`out of range ${s.min}..${s.max}`);
		} else if (s.type === 'bool') {
			if (typeof v !== 'boolean') return bad('a boolean expected');
		} else if (['string', 'section', 'key', 'window'].includes(s.type)) {
			if (typeof v !== 'string') return bad('a string expected');
			if (s.max != null && v.length > s.max) return bad(`longer than ${s.max}`);
		}
	}
	return null;
}

// handles go to Lua as ids; a value for the storage (an argument of type json) as JSON text: Lua keeps that text, so []
// stays an array, null stays null and numbers keep their digits (a Lua table can not tell [] from {})
const plain = (a, f) => a.map((x, i) => {
	if (f?.args[i]?.type === 'json') return { $json: JSON.stringify(x === undefined ? null : x) };
	return x && typeof x === 'object' && typeof x.$obj === 'number' ? x.$obj : x;
});

// what Lua sends back: { $json } -> the value; an empty table where the catalog promises a list ("...[]") -> []
function shape(f, v) {
	if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.$json === 'string') {
		try { return listsOf(f?.ret, JSON.parse(v.$json)); } catch { return null; }
	}
	if (f && /\[\]$/.test(f.ret || '') && v && typeof v === 'object' && !Array.isArray(v)) return asList(v);
	return listsOf(f?.ret, v);
}
// the fields of a result / an event the kit knows are lists (Lua sends an empty one as {})
const LIST_FIELDS = { TalkState: ['log', 'questions'] };
function listsOf(type, v) {
	const fields = LIST_FIELDS[type];
	if (!fields || !v || typeof v !== 'object') return v;
	for (const k of fields) if (k in v || type === 'TalkState') v[k] = asList(v[k]);
	return v;
}
// an event payload: { $json } parts parsed; the lists of the known events made lists
const EVENT_SHAPE = { talk: (d) => { if (d && d.state) d.state = listsOf('TalkState', d.state); return d; } };
function unjson(v) {
	if (Array.isArray(v)) return v.map(unjson);
	if (v && typeof v === 'object') {
		if (typeof v.$json === 'string' && Object.keys(v).length === 1) { try { return JSON.parse(v.$json); } catch { return null; } }
		for (const k of Object.keys(v)) v[k] = unjson(v[k]);
	}
	return v;
}

// The calls of the game API, of the page itself (via = null) or of an addon module inside it (via = its id: Lua then
// checks the permissions of the page AND of that addon, and the storage is the addon's own). Handles that come back
// call with the same via.
function makeApi(via) {
	const tag = via ? { via } : {};

	// a handle: an object of the game by id. Every game_object.<m> of the catalog is a method, also where the data has a
	// field of that name (name, kind): obj.name() asks the game, obj.data.name is what came with the handle
	function handleOf(id, data = {}) {
		return new Proxy({ ...data, id, data }, {
			get(t, k) {
				if (typeof k !== 'string' || k === 'id' || k === 'data' || k === '$obj') return t[k];
				if (k === 'then') return undefined; // not a thenable
				if (FNS.has(`game_object.${k}`)) return (...a) => call(`game_object.${k}`, id, ...a);
				return t[k];
			},
		});
	}

	// the results: { $obj: id, ... } -> handles (deep)
	function revive(v) {
		if (Array.isArray(v)) return v.map(revive);
		if (v && typeof v === 'object') {
			const o = {};
			for (const [k, x] of Object.entries(v)) o[k] = revive(x);
			if (typeof v.$obj === 'number') return handleOf(v.$obj, o);
			return o;
		}
		return v;
	}

	// a name the catalog of the page does not know goes to Lua all the same: an addon's Lua may register functions
	// (webui_kit_api.register); Lua answers E_UNKNOWN for a name it does not have either
	async function call(fn, ...args) {
		if (typeof fn !== 'string' || !/^[\w]+\.[\w]+$/.test(fn)) throw new GameError('E_UNKNOWN', `no function ${fn} in the API`, String(fn));
		const f = FNS.get(fn);
		while (args.length && args[args.length - 1] === undefined) args.pop();
		const why = precheck(f, args);
		if (why) throw new GameError('E_ARGS', why, fn);
		// money shows at once (the game confirms with its push, or the error puts it back)
		let undo = null;
		if (fn === 'actor.give_money' && actorStore && typeof args[0] === 'number') {
			const m = actorStore.money?.peek?.();
			if (typeof m === 'number') { actorStore.set({ money: m + args[0] }); undo = () => actorStore.set({ money: actorStore.money.peek() - args[0] }); }
		}
		try {
			return revive(shape(f, await bridge.rpc({ type: 'kit.call', fn, args: plain(args, f), ...tag }, { what: fn })));
		} catch (e) {
			undo?.();
			throw e;
		}
	}

	// [[fn, ...args], ...] -> [{ ok, data } | { ok: false, error: GameError }] (one message, one answer)
	async function batchCall(calls) {
		const out = new Array(calls.length);
		const send = [];
		const at = [];
		calls.forEach(([fn, ...args], i) => {
			const f = FNS.get(fn);
			const bad = typeof fn !== 'string' || !/^[\w]+\.[\w]+$/.test(fn);
			const why = bad ? `no function ${fn} in the API` : precheck(f, args);
			if (why) out[i] = { ok: false, error: new GameError(bad ? 'E_UNKNOWN' : 'E_ARGS', why, fn) };
			else { send.push({ fn, args: plain(args, f) }); at.push(i); }
		});
		if (send.length) {
			const res = arr(await bridge.rpc({ type: 'kit.batch', calls: send, ...tag }, { what: 'batch' }));
			res.forEach((r, j) => {
				out[at[j]] = r && r.ok ? { ok: true, data: revive(shape(FNS.get(send[j].fn), r.data)) } : { ok: false, error: toError(r && r.error, send[j].fn) };
			});
		}
		return out;
	}

	// game.level.name() -> call('level.name')
	const ns = (prefix, target = {}) => new Proxy(target, {
		get(t, k) {
			if (k in t || typeof k !== 'string') return t[k];
			if (k === 'then') return undefined;
			return (...a) => call(`${prefix}.${k}`, ...a);
		},
	});

	return {
		call, batch: batchCall, revive, ns,
		object: (id) => handleOf(typeof id === 'object' ? id.$obj : id),
		level: ns('level'), ini: ns('ini'), alife: ns('alife'), news: ns('news'), ui: ns('ui'), api: ns('api'), storage: ns('storage'), net: ns('net'),
		screen: ns('screen'), camera: ns('camera'), sound: ns('sound'), container: ns('container'), talk: ns('talk'),
		translate_string: (id) => call('game.translate_string', id), get_game_time: () => call('game.get_game_time'), time: () => call('game.time'),
		permissions: () => call('api.permissions'),
	};
}
const pageApi = makeApi(null);

// events: game.on('actor_hit', fn) -> off()
const eventFns = new Map();
bridge.on('kit.event', (m) => {
	const fns = eventFns.get(m.event);
	if (!fns || !fns.size) return;
	let data = unjson(m.data);
	if (EVENT_SHAPE[m.event]) data = EVENT_SHAPE[m.event](data);
	for (const fn of [...fns]) {
		try { fn(data); } catch (e) { console.error(`webui kit: game.on(${m.event})`, e); }
	}
});
// (revive: the handles in the data call with the via of who listens)
function on(event, fn, revive = pageApi.revive) {
	// an event the page's catalog does not know may be one an addon's Lua registered (webui_kit_api.register_event):
	// it is asked from Lua all the same (Lua ignores a name it does not have)
	if (typeof event !== 'string' || !/^[\w]{1,48}$/.test(event)) throw new GameError('E_UNKNOWN', `no event ${event}`);
	if (!eventFns.has(event)) eventFns.set(event, new Set());
	const set = eventFns.get(event);
	const wrap = (data) => fn(revive(data));
	if (!set.size) bridge.send({ type: 'kit.on', event });
	set.add(wrap);
	return () => {
		set.delete(wrap);
		if (!set.size) bridge.send({ type: 'kit.off', event });
	};
}

// a game object over one api: the kit's live data + the calls
function gameOf(api, via) {
	const { revive, ns, ...calls } = api;
	return {
		// the kit's live data (shared by the page and its addons)
		actor: ns('actor', actor), inventory, act, item: ns('item', item), t, key, icon,
		// the game API
		...calls, on: (event, fn) => on(event, fn, revive), catalog: CATALOG, GameError, via,
		// the game of an addon module in this page: its calls carry via (the loader gives one to every module)
		as: (id) => forAddon(id),
	};
}
const addonGames = new Map();
function forAddon(id) {
	if (!id) return game;
	if (!addonGames.has(id)) addonGames.set(id, gameOf(makeApi(String(id)), String(id)));
	return addonGames.get(id);
}

export const game = gameOf(pageApi, null);
export default game;
