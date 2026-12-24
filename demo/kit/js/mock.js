import { CATALOG as API } from './api_catalog.js';

// webui kit: a pretend game for a plain browser. It answers the protocol of webui_kit.script (kit.req / kit.sub) with
// sample data, so a page made with the kit previews outside the game: kit.boot() uses it when there is no window.webui.
// Inventories: 'actor', 'box' (a stash), 'trader', 'stress' (3000 items for the virtual list).

const CATALOG = [
	// sec, name, cat, w, h, weight, cost, extra
	['wpn_ak74', 'АК-74', 'weapon', 5, 2, 3.6, 14500, { mag: { n: 30, max: 30 } }],
	['wpn_aks74u', 'АКС-74У', 'weapon', 4, 2, 2.7, 11800, { mag: { n: 12, max: 30 } }],
	['wpn_pm', 'ПМ', 'weapon', 2, 1, 0.73, 1900, { mag: { n: 8, max: 8 } }],
	['wpn_toz34', 'ТОЗ-34', 'weapon', 6, 2, 3.4, 5200, { mag: { n: 2, max: 2 } }],
	['wpn_svd', 'СВД', 'weapon', 7, 2, 4.3, 32000, { mag: { n: 10, max: 10 } }],
	['wpn_knife', 'Нож', 'weapon', 2, 1, 0.3, 400],
	['grenade_f1', 'Ф-1', 'weapon', 1, 1, 0.6, 600],
	['ammo_5.45x39_fmj', '5.45x39 ПС', 'ammo', 1, 1, 0.3, 900, { count: 30 }],
	['ammo_9x18_fmj', '9x18 ПМ', 'ammo', 1, 1, 0.2, 300, { count: 20 }],
	['ammo_12x70_buck', '12x70 картечь', 'ammo', 1, 1, 0.4, 450, { count: 10 }],
	['ammo_7.62x54_7h1', '7.62x54 7Н1', 'ammo', 1, 1, 0.4, 2100, { count: 20 }],
	['stalker_outfit', 'Куртка сталкера', 'outfit', 2, 3, 6, 11000],
	['scientific_outfit', 'ССП-99 «Эколог»', 'outfit', 2, 3, 9, 38000],
	['exo_outfit', 'Экзоскелет', 'outfit', 3, 4, 18, 95000],
	['helm_respirator', 'Респиратор', 'outfit', 2, 2, 0.9, 2400],
	['af_medusa', 'Медуза', 'artefact', 1, 1, 0.5, 4000],
	['af_fireball', 'Огненный шар', 'artefact', 1, 1, 0.5, 9000],
	['af_soul', 'Душа', 'artefact', 1, 1, 0.5, 18000],
	['medkit', 'Аптечка', 'consumable', 1, 1, 0.3, 700, { uses: 1 }],
	['medkit_army', 'Армейская аптечка', 'consumable', 1, 1, 0.3, 1600],
	['bandage', 'Бинт', 'consumable', 1, 1, 0.05, 150, { uses: 2 }],
	['antirad', 'Антирад', 'consumable', 1, 1, 0.05, 600],
	['bread', 'Хлеб', 'consumable', 1, 1, 0.3, 60],
	['conserva', 'Консервы «Завтрак туриста»', 'consumable', 1, 1, 0.35, 120],
	['vodka', 'Водка «Казаки»', 'consumable', 1, 2, 0.6, 180, { uses: 3 }],
	['energy_drink', 'Энергетик', 'consumable', 1, 1, 0.33, 200],
	['detector_simple', 'Отклик', 'device', 1, 2, 0.4, 3000],
	['device_torch', 'Фонарик', 'device', 1, 1, 0.2, 500],
	['device_pda_1', 'КПК', 'device', 1, 2, 0.3, 800],
	['toolkit_s', 'Набор инструментов', 'misc', 2, 2, 3, 6000],
	['swiss_knife', 'Швейцарский нож', 'misc', 1, 1, 0.1, 900],
	['flash_drive', 'Флешка с данными', 'quest', 1, 1, 0.05, 0],
];
const STRINGS = { st_ui_trade: 'Торговля', st_ui_inventory: 'Инвентарь', ui_st_drop: 'Выбросить', st_use: 'Использовать' };
const KEYS = { kUSE: 'F', kINVENTORY: 'I', kWPN_RELOAD: 'R', kQUIT: 'Esc', kSPRINT_TOGGLE: 'Shift', kJUMP: 'Space' };
const BY_SEC = new Map(CATALOG.map((c) => [c[0], c]));

let nextId = 100;
function make(sec, extra = {}) {
	const [s, name, cat, w, h, weight, cost, more = {}] = BY_SEC.get(sec);
	const it = { id: nextId++, sec: s, name, cat, w, h, weight, cost, ...more, ...extra };
	if (cat !== 'ammo' && cat !== 'quest' && it.cond == null) it.cond = Math.round((0.35 + Math.random() * 0.65) * 100) / 100;
	if (cat === 'weapon' && Math.random() < 0.4) it.upgrades = ['up_a', 'up_b'];
	return it;
}
const pick = () => CATALOG[Math.floor(Math.random() * CATALOG.length)][0];

const world = {
	actor: { owner: { id: 0, name: 'Меченый', kind: 'actor' }, money: 12500, max_weight: 50, items: [] },
	box: { owner: { id: 7001, name: 'Тайник', kind: 'box' }, money: 0, max_weight: 0, items: [] },
	trader: { owner: { id: 7002, name: 'Сидорович', kind: 'trader' }, money: 250000, max_weight: 0, items: [] },
	stress: { owner: { id: 7003, name: 'Склад (3000)', kind: 'box' }, money: 0, max_weight: 0, items: [] },
};
for (const s of ['wpn_ak74', 'wpn_pm', 'ammo_5.45x39_fmj', 'ammo_5.45x39_fmj', 'ammo_9x18_fmj', 'stalker_outfit', 'helm_respirator',
	'af_medusa', 'medkit', 'medkit', 'bandage', 'bread', 'vodka', 'detector_simple', 'device_torch', 'conserva', 'antirad', 'flash_drive']) {
	world.actor.items.push(make(s));
}
world.actor.items[0].slot = 3;
world.actor.items[5].slot = 7;
for (let i = 0; i < 26; i++) world.box.items.push(make(pick()));
for (const s of ['wpn_svd', 'wpn_aks74u', 'scientific_outfit', 'exo_outfit', 'af_fireball', 'af_soul', 'medkit_army', 'energy_drink', 'toolkit_s', 'ammo_7.62x54_7h1', 'ammo_12x70_buck', 'wpn_toz34']) {
	world.trader.items.push(make(s, { cond: 1 }));
}
for (let i = 0; i < 3000; i++) world.stress.items.push(make(pick()));

const actor = {
	name: 'Меченый', community: 'Одиночки', rank: 'Опытный', reputation: 'Нейтральный', faction_icon: null,
	hp: 0.82, stamina: 0.9, radiation: 0.1, bleeding: 0, psy: 1, satiety: 0.6, thirst: 0.7, sleep: 0.8,
	money: world.actor.money, weight: 0, max_weight: 50, level: 'Кордон', time: '13:37',
};
const weightOf = (inv) => Math.round(inv.items.reduce((s, it) => s + (it.weight || 0), 0) * 100) / 100;
const subs = { actor: false, inv: new Set(), names: new Map() }; // names: inventory -> the ids the page asked it by

function invMessage(key, full = true) {
	const inv = world[key];
	return { type: 'kit.inv', id: key, full, items: full ? inv.items : undefined, owner: inv.owner, money: inv.money, weight: weightOf(inv), max_weight: inv.max_weight };
}
// 'npc': the NPC a window was opened with (from a talk, webui_kit_api.open_window(id, { npc })) - here the trader
function invOf(key) {
	const k = String(key) === '0' ? 'actor' : String(key) === 'npc' ? 'trader' : String(key);
	if (world[k]) return k;
	// an inventory by the id of its owner (container.open(id) -> game.inventory(id))
	return Object.keys(world).find((w) => String(world[w].owner?.id) === k) || null;
}
function findItem(id) {
	for (const [k, inv] of Object.entries(world)) {
		const i = inv.items.findIndex((it) => String(it.id) === String(id));
		if (i >= 0) return { key: k, inv, i, it: inv.items[i] };
	}
	return null;
}

export function mock(m, emit) {
	if (!m || typeof m !== 'object') return;
	const res = (data, ok = true, error) => emit({ type: 'kit.res', rid: m.rid, ok, data, error });
	const changed = (key, set = [], del = []) => {
		// answered under every name the page used for it ('trader' and 'npc' are the same inventory here)
		for (const id of subs.names.get(key) || []) emit({ type: 'kit.inv', id, full: false, set, del, money: world[key].money, weight: weightOf(world[key]) });
		if (key === 'actor') { actor.money = world.actor.money; actor.weight = weightOf(world.actor); pushActor(); }
	};
	// the manager of the addons (pages/addons.js): sample addons
	if (typeof m.type === 'string' && m.type.startsWith('addons.')) {
		if (m.type === 'addons.settings') return res({ view: `${m.folder}.settings` });
		if (m.type === 'addons.list') return res({ can_toggle: true, can_perm: true, addons: mockAddons, conflicts: [] });
		if (m.type === 'addons.perm') {
			const p = mockAddons.find((x) => x.folder === m.folder)?.permissions.find((x) => x.name === m.perm && (x.dangerous || x.toggled));
			if (!p || !['ask', 'on', 'off', 'default'].includes(m.state) || (p.toggled && m.state === 'ask')) return res(null, false, 'bad permission');
			p.state = m.state === 'default' ? 'ask' : m.state;
			return res({ state: p.state });
		}
		if (m.type === 'addons.apply') {
			const ch = m.enabled && typeof m.enabled === 'object' ? m.enabled : {};
			for (const [f, on] of Object.entries(ch)) { const a = mockAddons.find((x) => x.folder === f); if (!a || typeof on !== 'boolean') return res(null, false, `bad addon: ${f}`); }
			for (const [f, on] of Object.entries(ch)) mockAddons.find((x) => x.folder === f).enabled = on;
			return res({ changed: Object.keys(ch).length });
		}
		if (m.type === 'addons.close') { mockToast({ text: 'addons.close: Lua закрыл бы страницу' }); return; }
		return;
	}
	if (m.type === 'kit.call') {
		const answer = (r) => emit(r.ok ? { type: 'kit.res', rid: m.rid, ok: true, data: r.data } : { type: 'kit.res', rid: m.rid, ok: false, error: r.error });
		const f = FNS.get(m.fn);
		// a dangerous permission in the state "ask" (?ask=money.write): the page waits, the "player" answers
		if (f && askState.get(f.perm) === 'ask') {
			emit({ type: 'kit.wait', rid: m.rid, ms: 65000 });
			mockAsk({ perm: f.perm, fn: m.fn, addon: m.via || 'page' }).then((ans) => {
				if (ans === 'always') askState.set(f.perm, 'on');
				else if (ans !== 'once') askState.set(f.perm, 'off');
				if (ans !== 'once' && ans !== 'always') return answer(err('E_PERMISSION', `${m.fn} needs the permission ${f.perm}: the player did not allow it`));
				answer(apiCall(m.fn, m.args || [], emit, m.via ?? null));
				if (ans === 'once') askState.set(f.perm, 'ask');
			});
			return;
		}
		if (f && askState.get(f.perm) === 'off') return answer(err('E_PERMISSION', `${m.fn} needs the permission ${f.perm}: the player did not allow it`));
		answer(apiCall(m.fn, m.args || [], emit, m.via ?? null));
		return;
	}
	if (m.type === 'kit.batch') {
		if ((m.calls || []).length > 64) return emit({ type: 'kit.res', rid: m.rid, ok: false, error: { code: 'E_BATCH', message: 'at most 64 calls in a batch' } });
		const data = (m.calls || []).map((c) => apiCall(c.fn, c.args || [], emit, m.via ?? null));
		return emit({ type: 'kit.res', rid: m.rid, ok: true, data });
	}
	if (m.type === 'kit.on') { apiEvents.add(m.event); return; }
	if (m.type === 'kit.off') { apiEvents.delete(m.event); return; }
	if (m.type === 'kit.sub') {
		if (m.topic === 'actor') { subs.actor = true; actor.weight = weightOf(world.actor); emit({ type: 'kit.actor', data: actor }); }
		if (m.topic === 'inv') {
			const k = invOf(m.id);
			if (k) {
				subs.inv.add(k);
				if (!subs.names.has(k)) subs.names.set(k, new Set());
				subs.names.get(k).add(String(m.id));
				emit({ ...invMessage(k), id: m.id });
			}
		}
		return;
	}
	if (m.type === 'kit.unsub') {
		if (m.topic === 'actor') subs.actor = false;
		if (m.topic === 'inv') { const k = invOf(m.id); subs.names.get(k)?.delete(String(m.id)); if (!subs.names.get(k)?.size) subs.inv.delete(k); }
		return;
	}
	if (m.type !== 'kit.req') return;
	const a = m.args || {};
	switch (m.op) {
		case 'actor': return res(actor);
		case 'inv': { const k = invOf(a.id); return k ? res(invMessage(k)) : res(null, false, 'no such inventory'); }
		case 'item': {
			const f = findItem(a.id);
			if (!f) return res(null, false, 'no item');
			return res({ ...f.it, desc: `%c[ui_gray_1]Описание предмета «${f.it.name}». В игре оно приходит из description секции ${f.it.sec},\\n с разметкой игры: %c[d_orange]цвет%c[default] и переносы.\\n \\n`,
				upgrades: (f.it.upgrades || []).map((u) => ({ sec: u, name: `Улучшение ${u}` })) });
		}
		case 'addons': return res([]);
		case 'windows': return res([{ id: 'lockpick.main', page: 'kit/examples/lockpick/lockpick.html', addon: 'Взлом замка (пример JS SDK)' }]);
		case 'strings': return res(Object.fromEntries((a.ids || []).map((id) => [id, STRINGS[id] ?? id])));
		case 'keys': return res(Object.fromEntries((a.binds || []).map((b) => [b, KEYS[b] ?? '?'])));
		case 'act': {
			const f = findItem(a.id);
			if (!f) return res(null, false, 'no item');
			if (a.act === 'move') {
				const to = invOf(a.to);
				if (!to) return res(null, false, 'no target');
				f.inv.items.splice(f.i, 1);
				world[to].items.push(f.it);
				changed(f.key, [], [f.it.id]);
				changed(to, [f.it]);
				return res({ ok: true });
			}
			if (a.act === 'use') {
				if (f.it.cat !== 'consumable') return res(null, false, 'not usable');
				if (f.it.uses > 1) { f.it = f.inv.items[f.i] = { ...f.it, uses: f.it.uses - 1 }; changed(f.key, [f.it]); }
				else { f.inv.items.splice(f.i, 1); changed(f.key, [], [f.it.id]); }
				fireEvent(emit, 'item_use', { item: handle(f.it) });
				actor.hp = Math.min(1, actor.hp + 0.15);
				pushActor();
				return res({ ok: true });
			}
			if (a.act === 'drop') { f.inv.items.splice(f.i, 1); changed(f.key, [], [f.it.id]); return res({ ok: true }); }
			if (a.act === 'equip' || a.act === 'unequip') {
				f.it = f.inv.items[f.i] = { ...f.it, slot: a.act === 'equip' ? (a.slot ?? 1) : undefined };
				changed(f.key, [f.it]);
				return res({ ok: true });
			}
			if (a.act === 'unload' && f.it.mag) {
				f.it = f.inv.items[f.i] = { ...f.it, mag: { ...f.it.mag, n: 0 } };
				changed(f.key, [f.it]);
				return res({ ok: true });
			}
			return res(null, false, `can not ${a.act}`);
		}
		default: return res(null, false, `unknown op ${m.op}`);
	}
}

// ---------------------------------------------------------------------------------- the game API (webui_kit_api)
// A pretend Lua side of the catalog: the same names, permissions, argument checks, rates and error codes. In a browser
// every permission is granted, unless the address says ?perms=money.write,storage (then only those + the reads).
const FNS = new Map(API.functions.map((f) => [f.name, f]));
const DEFAULT = API.permissions.filter((p) => p.default).map((p) => p.name);
const qp = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('perms') : null;
const granted = new Set(qp != null ? [...DEFAULT, ...qp.split(',').filter(Boolean)] : API.permissions.map((p) => p.name));
// an addon module calling inside the page (via): the reads, plus ?addonperms=my_addon:storage+ui.notify;other:spawn
const addonPerms = new Map();
for (const part of (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('addonperms') || '' : '').split(';')) {
	const [id, list] = part.split(':');
	if (id) addonPerms.set(id, new Set((list || '').split('+').filter(Boolean)));
}
const viaMay = (via, perm) => DEFAULT.includes(perm) || !!addonPerms.get(via)?.has(perm);
let curVia = null;
const lsKey = (k) => LS + (curVia ? `${curVia}:` : '') + k; // keys have no ':' (an addon's are '<addon>:<key>')
const apiEvents = new Set();
const rates = new Map();
const LS = 'kit.mock.storage.';
const handle = (it, extra = {}) => it && { $obj: it.id, sec: it.sec, name: it.name, kind: it.kind || 'item', ...extra };
const world3d = [
	{ id: 9001, sec: 'stalker_novice', name: 'Волк', kind: 'stalker', health: 1, community: 'stalker', alive: true, dist: 6.2 },
	{ id: 9002, sec: 'dog_weak', name: 'Слепой пёс', kind: 'monster', health: 0.4, alive: true, dist: 23.5 },
	{ id: 7001, sec: 'inventory_box', name: 'Тайник', kind: 'box', dist: 1.4 },
];
let target = world3d[0];
const err = (code, message) => ({ ok: false, error: { code, message } });

function argCheck(f, args) {
	if (args.length > f.args.length) return `${f.name} takes ${f.args.length} argument(s), got ${args.length}`;
	for (let i = 0; i < f.args.length; i++) {
		const s = f.args[i], v = args[i];
		if (v == null) { if (!s.opt) return `argument ${i + 1} (${s.name}) is required`; continue; }
		if ((s.type === 'int' || s.type === 'number') && (typeof v !== 'number' || (s.min != null && v < s.min) || (s.max != null && v > s.max))) return `argument ${i + 1} (${s.name}): out of range ${s.min}..${s.max}`;
		if (s.type === 'section' && !BY_SEC.has(v) && !(typeof v === 'string' && /^(stalker_|dog_|inventory_box)/.test(v))) return `argument ${i + 1} (${s.name}): no section ${v}`;
		if (s.type === 'key' && !/^[A-Za-z0-9_.-]{1,64}$/.test(v)) return `argument ${i + 1} (${s.name}): a key [A-Za-z0-9_.-]{1,64} expected`;
		if (s.type === 'json' && JSON.stringify(v).length > 16384) return `argument ${i + 1}: larger than 16384 bytes`;
		if (['string', 'window'].includes(s.type) && (typeof v !== 'string' || (s.max && v.length > s.max))) return `argument ${i + 1} (${s.name}): a string up to ${s.max} expected`;
	}
	return null;
}

function rateOk(f) {
	if (!f.rate) return true;
	const now = Date.now();
	const l = (rates.get(f.name) || []).filter((t) => now - t < f.rate.per_ms);
	if (l.length >= f.rate.n) { rates.set(f.name, l); return false; }
	l.push(now);
	rates.set(f.name, l);
	return true;
}

function fireEvent(emit, event, data) { if (apiEvents.has(event)) emit({ type: 'kit.event', event, data }); }

const impl = {
	'api.version': () => API.version,
	'api.permissions': () => [...granted].filter((p) => !curVia || viaMay(curVia, p)).sort(),
	'api.list': () => API.functions.map((f) => ({ name: f.name, perm: f.perm, kind: f.kind,
		allowed: f.perm === 'api' || (granted.has(f.perm) && (!curVia || viaMay(curVia, f.perm))) })),
	'game.translate_string': (id) => STRINGS[id] ?? id,
	'game.time': () => Math.round(performance.now()),
	'game.get_game_time': () => { const [h, mi] = actor.time.split(':').map(Number); return { year: 2012, month: 5, day: 14, hour: h, min: mi, sec: 0 }; },
	'level.name': () => 'l01_escape',
	'level.get_time_hours': () => Number(actor.time.split(':')[0]),
	'level.get_time_minutes': () => Number(actor.time.split(':')[1]),
	'level.get_time_days': () => 14,
	'level.get_weather': () => 'w_partly1',
	'level.rain_factor': () => 0,
	'ini.section_exist': (sec) => BY_SEC.has(sec),
	'ini.r_string': (sec, key) => (BY_SEC.has(sec) && key === 'inv_name' ? BY_SEC.get(sec)[1] : null),
	'ini.r_float': (sec, key) => { const c = BY_SEC.get(sec); if (!c) return null; return { inv_grid_width: c[3], inv_grid_height: c[4], inv_weight: c[5], cost: c[6] }[key] ?? null; },
	'ini.r_bool': () => null,
	'actor.id': () => 0,
	'actor.state': () => ({ ...actor }),
	'actor.health': () => actor.hp, 'actor.power': () => actor.stamina, 'actor.radiation': () => actor.radiation,
	'actor.bleeding': () => actor.bleeding, 'actor.psy_health': () => actor.psy,
	'actor.money': () => world.actor.money,
	'actor.character_name': () => actor.name, 'actor.character_community': () => 'stalker',
	'actor.character_rank': () => 3200, 'actor.character_reputation': () => 150,
	'actor.position': () => ({ x: -213.5, y: -20.1, z: -142.7 }),
	'actor.active_item': () => handle(world.actor.items.find((it) => it.slot === 3)),
	'actor.item_in_slot': (n) => handle(world.actor.items.find((it) => it.slot === n)),
	'actor.inventory': () => world.actor.items,
	'actor.object': (sec) => handle(world.actor.items.find((it) => it.sec === sec)),
	'actor.count': (sec) => world.actor.items.filter((it) => it.sec === sec).reduce((n, it) => n + (it.cat === 'ammo' ? it.count || 1 : 1), 0),
	'game_object.inventory': (c) => { const k = invOf(c && c.$obj != null ? c.$obj : c); return k ? world[k].items : err('E_NOT_FOUND', 'no such container'); },
	'game_object.item_info': (id) => { const f = findItem(id && id.$obj != null ? id.$obj : id); return f ? { ...f.it, desc: `Описание «${f.it.name}»` } : err('E_NOT_FOUND', 'no such item'); },
	'level.object_by_id': (id) => { const o = world3d.find((x) => x.id === id) || findItem(id)?.it; return handle(o, o && o.kind ? { kind: o.kind } : {}); },
	'level.get_target_obj': () => handle(target, { kind: target.kind }),
	'actor.nearby': (r, kind = 'any', limit = 20) => [...world3d].sort((a, b) => a.dist - b.dist).filter((o) => o.dist <= r && (kind === 'any' || o.kind === kind)).slice(0, limit).map((o) => handle(o, { kind: o.kind, dist: o.dist })),
	'actor.give_money': (n) => {
		const emit = curEmit;
		if (n < 0 && world.actor.money < -n) return err('E_FAILED', 'not enough money');
		world.actor.money += n;
		actor.money = world.actor.money;
		pushActor();
		fireEvent(emit, 'money_change', { money: world.actor.money, delta: n });
		return world.actor.money;
	},
	'actor.change_health': (d) => (actor.hp = Math.max(0, Math.min(1, actor.hp + d)), pushActor(), actor.hp),
	'actor.change_power': (d) => (actor.stamina = Math.max(0, Math.min(1, actor.stamina + d)), pushActor(), actor.stamina),
	'actor.change_radiation': (d) => (actor.radiation = Math.max(0, Math.min(1, actor.radiation + d)), pushActor(), actor.radiation),
	'alife.create_in_actor': (sec, n = 1) => { for (let i = 0; i < n; i++) world.actor.items.push(make(sec)); return true; },
	'level.change_game_time': () => true,
	'news.give_game_news': (title, text) => { mockToast({ kind: 'info', title: `КПК: ${title}`, text }); return true; },
	'ui.message': (text) => { mockToast({ text }); return true; },
	'ui.windows': () => [],
	'ui.open_window': (id) => err('E_NOT_FOUND', `no web page for ${id} (a browser)`),
	// as in Lua: the JSON text the page sent is kept and given back as { $json }
	'storage.get': (k) => { try { const v = localStorage.getItem(lsKey(k)); return v == null ? null : { $json: v }; } catch { return null; } },
	'storage.set': (k, v) => { try { localStorage.setItem(lsKey(k), v && typeof v.$json === 'string' ? v.$json : JSON.stringify(v)); } catch { /* none */ } return true; },
	'storage.remove': (k) => { try { localStorage.removeItem(lsKey(k)); } catch { /* none */ } return true; },
	'storage.keys': () => { try { const pre = lsKey(''); return Object.keys(localStorage).filter((k) => k.startsWith(pre)).map((k) => k.slice(pre.length)).filter((k) => !k.includes(':')).sort(); } catch { return []; } },
};
// the NPC reads (a sample stalker)
const npcInfo = { profile_name: 'esc_m_trader', character_rank: 2400, character_icon: 'ui_inGame2_sidorovich', goodwill: 150, general_goodwill: 420,
	relation: 'neutral', community_goodwill: 0, is_trader: true };
let mockGoodwill = npcInfo.goodwill;
for (const [m, v] of Object.entries(npcInfo)) impl[`game_object.${m}`] = () => (m === 'goodwill' ? mockGoodwill : v);
// item.stats / item.params: plausible numbers in the shape of the game's (utils_ui.UIInfoItem)
{
	const itemOf = (ref) => findItem(ref && ref.$obj != null ? ref.$obj : ref)?.it;
	const bar = (key, index, name, v) => ({ key, index, name, track: true, value: v, bar: Math.min(1, Math.abs(v)), text: `${Math.ceil(Math.min(1, Math.abs(v)) * 100)}%`, neg: false,
		sign_inverse: false, magnitude: 1, unit: '', sign: true, sign_inverse_txt: false });
	// (the mock rows have magnitude 1: value is already the shown number)
	const txt = (key, index, name, v, unit = '', sign = true, signInverse = false) => {
		const n = Math.ceil(v);
		return { key, index, name, track: false, value: v, num: n, text: `${sign && n > 0 ? '+' : ''}${n}${unit ? ` ${unit}` : ''}`, neg: signInverse ? !(n < 0) : v < 0,
			sign_inverse: signInverse, magnitude: 1, unit, sign, sign_inverse_txt: false };
	};
	const k = (it) => (it.cond ?? 1);
	impl['item.stats'] = (ref) => {
		const it = itemOf(ref);
		if (!it) return err('E_NOT_FOUND', 'item.stats: no such item');
		const c = k(it);
		if (it.cat === 'weapon') {
			return { group: 'weapon', slot: 3, rows: [bar('accuracy', 1, 'Точность', 0.55 * c), bar('handling', 2, 'Удобство', 0.62), bar('damage', 3, 'Урон', 0.48), bar('fire_rate', 4, 'Скорострельность', 0.7),
				txt('ammo_mag_size', 5, 'Магазин', it.mag?.max ?? 30, '', false)],
				ammo: [{ sec: 'ammo_5.45x39_fmj', name: '5.45x39 ПС', k_hit: 1, k_ap: 0.05, buck_shot: 1 }, { sec: 'ammo_5.45x39_ap', name: '5.45x39 БП', k_hit: 0.95, k_ap: 0.21, buck_shot: 1 }],
				addons: { scope: { status: 2, on: false }, silencer: { status: 2, on: true, name: 'ПБС-5' }, gl: { status: 0, on: false } } };
		}
		if (it.cat === 'outfit') {
			const p = [['fire_wound_protection', 'Пулестойкость', 0.42], ['burn_protection', 'Термостойкость', 0.3], ['shock_protection', 'Электростойкость', 0.25], ['chemical_burn_protection', 'Химзащита', 0.33],
				['radiation_protection', 'Радиозащита', 0.4], ['telepatic_protection', 'Пси-защита', 0.1], ['wound_protection', 'Защита от разрыва', 0.5], ['strike_protection', 'Защита от удара', 0.45], ['explosion_protection', 'Защита от взрыва', 0.38]];
			return { group: 'outfit', slot: 7, rows: [...p.map(([key, name, v], i) => bar(key, i + 1, name, v * c)), txt('artefact_count', 10, 'Контейнеры для артефактов', 3, '', false), txt('additional_inventory_weight', 11, 'Доп. переносимый вес', 5, 'кг')] };
		}
		if (it.cat === 'artefact') {
			return { group: 'artefact', rows: [txt('condition', 1, 'Состояние', 100 * c, '%'), txt('health_restore_speed', 2, 'Здоровье', 4), txt('radiation_restore_speed', 3, 'Радиация', 2, 'мЗв/с', true, true)] };
		}
		if (it.cat === 'consumable') return { group: 'booster', rows: [txt('boost_time', 1, 'Время действия', 30, 'сек.'), txt('boost_health_restore', 2, 'Здоровье', 15, '%')] };
		return { group: null, rows: [] };
	};
	const P = { rpm: 600, cam_dispersion: 0.4, cam_dispersion_inc: 0.12, fire_distance: 1000, bullet_speed: 900, ammo_mag_size: 30, control_inertion_factor: 1.2,
		hit_power: 0.55, fire_dispersion_base: 0.18, PDM_disp_base: 1, af_radius: 0, inv_weight: 1 };
	impl['item.params'] = (ref, keys) => {
		const it = itemOf(ref);
		if (!it) return err('E_NOT_FOUND', 'item.params: no such item');
		if (!Array.isArray(keys) || keys.length > 24 || keys.some((x) => typeof x !== 'string' || !/^[A-Za-z0-9_]{1,48}$/.test(x))) return err('E_ARGS', 'item.params: argument 2 (keys): a list of names expected');
		return Object.fromEntries(keys.map((x) => [x, x === 'inv_weight' ? (it.weight ?? 1) : x === 'ammo_mag_size' ? (it.mag?.max ?? null) : (it.cat === 'weapon' ? (P[x] ?? null) : null)]));
	};
}
// talk: a sample talk with the trader (talk.* and the event 'talk'), as the engine's mirror would give it
{
	const talk = { open: true, npc: 9001, actor: 0, mode: 'topics', trade: true, upgrade: false, can_break: true, osoznanie: false, covered: false, seq: 1,
		log: [{ n: 1, who: 'npc', name: 'Сидорович', text: '%c[ui_gray_1]Ну, что у тебя?' }],
		questions: [{ id: 'q_job', text: 'Есть работа?', num: 1, final: false }, { id: 'q_news', text: 'Что нового?', num: 2, final: false }, { id: 'q_bye', text: 'Бывай.', num: 3, final: true }] };
	const answers = { q_job: 'Работа есть всегда. Сходи на элеватор.', q_news: 'Тихо пока. Военные зашевелились.' };
	const view = (from = 0) => ({ ...talk, log: talk.log.filter((e) => e.n > from) });
	let seen = 0;
	const fire = (kind) => { talk.seq++; fireEvent(curEmit, 'talk', { kind, seq: talk.seq, state: kind === 'close' ? undefined : view(seen) }); seen = talk.log.length; };
	impl['talk.state'] = (from) => view(from || 0);
	impl['talk.ask'] = (id) => {
		const q = talk.questions.find((x) => x.id === id);
		if (!q) return err('E_FAILED', `talk.ask: refused by the talk (${id})`);
		talk.log.push({ n: talk.log.length + 1, who: 'actor', name: actor.name || 'Меченый', text: q.text });
		if (q.final) { talk.open = false; setTimeout(() => fire('close'), 0); return true; }
		talk.log.push({ n: talk.log.length + 1, who: 'npc', name: 'Сидорович', text: answers[id] || '...' });
		setTimeout(() => fire('update'), 0);
		return true;
	};
	impl['talk.trade'] = () => (talk.covered = true, setTimeout(() => fire('covered'), 0), true);
	impl['talk.upgrade'] = () => err('E_FAILED', 'talk.upgrade: refused by the talk ()');
	impl['talk.close'] = () => (talk.open = false, setTimeout(() => fire('close'), 0), true);
	impl['game_object.rank_name'] = () => 'Опытный';
	impl['game_object.reputation_name'] = () => 'Хорошая';
}
// effects: ids as in the game; the engine-only ones answer as a game without them
{
	let fxId = 0;
	const toast = (t) => mockToast({ kind: 'info', text: `эффект: ${t}` });
	impl['screen.pp_play'] = (f) => (toast(`постобработка ${f}`), 1520000 + (++fxId));
	impl['screen.pp_factor'] = () => true;
	impl['screen.pp_stop'] = () => true;
	impl['camera.play'] = (f) => (toast(`камера ${f}`), 1530000 + (++fxId));
	impl['camera.stop'] = () => true;
	impl['sound.play'] = (f) => (toast(`звук ${f}`), ++fxId);
	impl['sound.stop'] = () => true;
	// the engine's own (a browser has none): the same answer as a game without them
	for (const n of ['screen.fx_set', 'screen.fx_clear', 'screen.displace', 'camera.shake']) impl[n] = () => err('E_FAILED', `${n}: the engine has no such effect yet (a browser)`);
}
impl['container.open'] = (ref) => { const id = ref && ref.$obj != null ? ref.$obj : ref; const o = world3d.find((x) => x.id === id && (x.kind === 'box' || x.alive === false)); return o ? handle(o) : err('E_ARGS', 'container.open: the container is out of reach'); };
impl['container.close'] = () => true;
impl['game_object.change_goodwill'] = (ref, d) => { mockGoodwill += d; return mockGoodwill; };
for (const m of ['section', 'name', 'kind', 'alive', 'health', 'condition', 'position', 'distance_to_actor', 'character_name', 'character_community', 'parent', 'weight', 'cost']) {
	impl[`game_object.${m}`] = (ref) => {
		const id = ref && ref.$obj != null ? ref.$obj : ref;
		const o = world3d.find((x) => x.id === id);
		const it = findItem(id)?.it;
		if (!o && !it) return err('E_NOT_FOUND', 'no such object (offline or gone)');
		const v = o || it;
		return ({ section: v.sec, name: v.sec + id, kind: v.kind || 'item', alive: v.alive ?? false, health: v.health ?? null,
			condition: v.cond ?? null, position: { x: 0, y: 0, z: 0 }, distance_to_actor: v.dist ?? 0, character_name: v.kind === 'stalker' ? v.name : null,
			character_community: v.community ?? null, parent: it ? { $obj: 0, sec: 'actor', name: actor.name, kind: 'actor' } : null,
			weight: v.weight ?? null, cost: v.cost ?? null })[m];
	};
}

const mockAddons = [
	{ folder: 'pda', name: 'КПК', version: '1.0', author: 'WebUI', description: 'КПК игры на WebUI: задания, карта, контакты.', enabled: true, builtin: true,
		windows: ['pda.main'], hud: [], extends: [], module: false, theme: false, pages: [], conflicts: [], error: '',
		permissions: [{ name: 'tasks.write', state: 'on', builtin: true }, { name: 'addons.host', state: 'on', builtin: true }, { name: 'ui.notify', state: 'on' }] },
	{ folder: 'lockpick', name: 'Взлом замка', settings: 'lockpick.settings', version: '1.0', author: 'webui kit', description: '%c[ui_gray_1]Мини-игра: вскрыть замок и получить деньги.\\n', enabled: true,
		windows: ['lockpick.main'], hud: [], extends: [], module: false, theme: false, pages: [], conflicts: [], error: '',
		permissions: [{ name: 'money.write', state: 'ask', dangerous: true }, { name: 'ui.notify', state: 'on', dangerous: false }, { name: 'storage', state: 'on', dangerous: false }] },
	{ folder: 'pda_dark', name: 'Тёмный КПК', version: '0.3', author: 'someone', description: 'Тема и виджет часов.', enabled: true,
		windows: [], hud: ['clock'], extends: ['inventory.main'], module: true, pages: ['inventory'], theme: true, error: '',
		conflicts: ['window inventory.main: pda_dark (100) over other_inv (100), the same priority: the later in the load order'],
		permissions: [{ name: 'inventory.write', state: 'off', dangerous: true }, { name: 'spawn', state: 'ask', dangerous: true },
			{ name: 'screen.fx', state: 'on', dangerous: false, toggled: true }, { name: 'sound.play', state: 'off', dangerous: false, toggled: true }] },
	{ folder: 'broken', name: 'broken', version: '', author: '', description: '', enabled: false, windows: [], hud: [], extends: [], module: false, theme: false,
		pages: [], conflicts: [], error: 'addon.ltx: no [addon] section', permissions: [] },
];

let curEmit = () => {};
// ?ask=money.write,spawn: those permissions are in the state "ask" (the game asks the player on the first call)
const askState = new Map((typeof location !== 'undefined' ? new URLSearchParams(location.search).get('ask') || '' : '').split(',').filter(Boolean).map((p) => [p, 'ask']));
let mockAsk = async () => 'deny';
export function setAsk(fn) { mockAsk = fn; }
let mockToast = (o) => console.info('webui mock:', o);
export function setToast(fn) { mockToast = fn; }

function apiCall(fn, args, emit, via = null) {
	const f = FNS.get(fn);
	if (!f) return err('E_UNKNOWN', `no function ${fn} in the API`);
	if (via != null && (typeof via !== 'string' || !/^[\w.-]{1,64}$/.test(via))) return err('E_ARGS', 'via: an addon id expected');
	if (f.perm !== 'api' && !(granted.has(f.perm) && (!via || viaMay(via, f.perm)))) {
		return err('E_PERMISSION', `${fn} needs the permission ${f.perm}${via ? ` (the page and the addon ${via})` : ''}`);
	}
	curVia = via;
	const why = argCheck(f, args);
	if (why) return err(/no section/.test(why) ? 'E_NOT_FOUND' : 'E_ARGS', `${fn}: ${why}`);
	if (!rateOk(f)) return err('E_RATE', `${fn}: at most ${f.rate.n} calls in ${f.rate.per_ms / 1000} s`);
	const run = impl[fn];
	if (!run) return err('E_FAILED', `${fn}: not in the browser mock`);
	try {
		curEmit = emit;
		const r = run(...args);
		if (r && r.ok === false && r.error) return r;
		return { ok: true, data: r ?? null };
	} catch (e) {
		return err('E_FAILED', `${fn}: ${e.message}`);
	}
}

let lastActor = '';
function pushActor() {
	if (!mockEmit || !subs.actor) return;
	const j = JSON.stringify(actor);
	if (j === lastActor) return;
	lastActor = j;
	mockEmit({ type: 'kit.actor', data: actor });
}
let mockEmit = null;
// the world lives: stamina and hp drift, the clock goes
export function start(emit) {
	mockEmit = emit;
	let minute = 13 * 60 + 37;
	setInterval(() => {
		actor.stamina = Math.round(Math.max(0, Math.min(1, actor.stamina + (Math.random() - 0.5) * 0.1)) * 100) / 100;
		actor.radiation = Math.round(Math.max(0, actor.radiation - 0.01) * 100) / 100;
		minute = (minute + 1) % (24 * 60);
		if (minute % 60 === 0) fireEvent(emit, 'hour_change', { hour: minute / 60 });
		actor.time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
		pushActor();
	}, 1000);
}

export default { mock, start, world, actor };
