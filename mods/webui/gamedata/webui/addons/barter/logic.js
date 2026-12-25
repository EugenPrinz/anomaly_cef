// Barter: the rules of the mechanic, pure functions (no DOM, no game): who the NPC is, what he wants and refuses, what an
// item is worth to him, his answer to an offer, his counter-offer, the goods of his day. barter.js draws and calls the
// game; this file only decides. The numbers come from barter.json (README.md, "The config").

import { tx } from '/kit/js/lang.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// a list from the config or the game: Lua sends an empty table as {} and a hand-edited barter.json may have a string
// where a list belongs - anything that is not an array is an empty list
export const A = (v) => (Array.isArray(v) ? v : []);
const O = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// ------------------------------------------------------------------------------------------------- the rules
export function compile(cfg) {
	const groups = {};
	for (const [id, g] of Object.entries(O(cfg.groups))) {
		groups[id] = {
			id, name: g.name || id,
			cats: new Set(A(g?.cats)),
			res: A(g?.sections).filter((x) => typeof x === 'string').map((x) => new RegExp(x, 'i')),
		};
	}
	return { cfg, t: O(cfg.tuning), groups };
}

export function groupsOf(rules, item) {
	const out = [];
	for (const g of Object.values(rules.groups)) {
		if (g.cats.has(item.cat) || g.res.some((r) => r.test(item.sec || ''))) out.push(g.id);
	}
	return out;
}

// npc (barter.npc from Lua): { profile, obj, trader, community, general, ... } -> the role entry of the config
export function roleOf(rules, npc) {
	const roles = A(rules.cfg.roles).filter((r) => r && typeof r === 'object');
	const hay = `${npc.profile || ''} ${npc.obj || ''}`.toLowerCase();
	for (const r of roles) {
		if (A(r.match).some((m) => typeof m === 'string' && hay.includes(m.toLowerCase())) || (r.trader && npc.trader)) return r;
	}
	return roles[roles.length - 1] || { id: 'stalker', name: tx('сталкер', 'stalker'), wants: {} };
}

// the NPC as the mechanic sees him
export function makeNpc(rules, info) {
	const role = roleOf(rules, info);
	const f = O(O(rules.cfg.factions)[info.community]);
	const faction = { ...f, wants: O(f.wants), refuses: A(f.refuses) };
	const t = rules.t;
	const gw = Number(info.general ?? info.goodwill ?? 0);
	const bonus = clamp(gw / 1000 * (t.goodwill_per_1000 ?? 0.08), -(t.goodwill_bonus_max ?? 0.15), t.goodwill_bonus_max ?? 0.15);
	const markup = info.trader || role.trader ? (t.markup?.trader ?? 1.15) : (t.markup?.stalker ?? 1.3);
	return { info, role, faction, bonus, markup };
}

export function attitude(gw) {
	if (gw >= 1000) return { id: 'friend', label: tx('друг', 'friend'), kind: 'good' };
	if (gw >= 300) return { id: 'good', label: tx('доброжелателен', 'friendly'), kind: 'good' };
	if (gw > -300) return { id: 'neutral', label: tx('нейтрален', 'neutral'), kind: '' };
	return { id: 'cold', label: tx('недолюбливает', 'unfriendly'), kind: 'warn' };
}

// the want factor of an item for this NPC: the highest of the role's matching groups × the faction's
export function wantOf(rules, npc, item) {
	const gs = groupsOf(rules, item);
	const pick = (wants) => {
		let f = null;
		for (const g of gs) if (wants && wants[g] != null) f = f == null ? wants[g] : Math.max(f, wants[g]);
		return f ?? 1;
	};
	return Math.round(pick(npc.role.wants) * pick(npc.faction.wants) * 100) / 100;
}

// why the NPC will not take it (a group name, 'quest', 'junk') or null
export function refusalOf(rules, npc, item) {
	if (item.quest || item.cat === 'quest') return tx('квестовый предмет', 'quest item');
	if (!(item.cost > 0)) return tx('ничего не стоит', 'worthless');
	const gs = groupsOf(rules, item);
	for (const r of A(npc.faction.refuses)) if (gs.includes(r)) return rules.groups[r]?.name || r;
	return null;
}

// what the thing is worth by itself: the cost, worn by condition (and by the uses left)
export function baseValue(rules, item) {
	const t = rules.t;
	let v = Number(item.cost) || 0;
	if (item.cond != null) v *= Math.max(t.cond_min ?? 0.1, Math.pow(clamp(item.cond, 0, 1), t.cond_power ?? 1.4));
	if (item.max_uses > 0 && item.uses != null) v *= clamp(item.uses / item.max_uses, 0, 1);
	return v * (item.n || 1); // a stock line taken several at once
}

// what he pays for the player's item / what he asks for his own
export const playerValue = (rules, npc, item) => (refusalOf(rules, npc, item) ? 0 : Math.round(baseValue(rules, item) * wantOf(rules, npc, item) * (1 + npc.bonus)));
export const npcValue = (rules, npc, item) => Math.round(baseValue(rules, item) * (item.value || 1) * npc.markup * (1 - npc.bonus));

export function totals(rules, npc, give, get) {
	const g = give.reduce((s, it) => s + playerValue(rules, npc, it), 0);
	const r = get.reduce((s, it) => s + npcValue(rules, npc, it), 0);
	return { give: g, get: r, ratio: r > 0 ? g / r : (g > 0 ? Infinity : 0) };
}

// ------------------------------------------------------------------------------------------------- the answer
// -> { verdict: 'refused_item' | 'empty' | 'nothing' | 'accept' | 'generous' | 'counter' | 'refuse', item?, ratio }
export function judge(rules, npc, give, get) {
	const t = rules.t;
	const bad = give.find((it) => refusalOf(rules, npc, it));
	if (bad) return { verdict: 'refused_item', item: bad, why: refusalOf(rules, npc, bad) };
	const s = totals(rules, npc, give, get);
	if (!get.length && !give.length) return { verdict: 'nothing', ...s };
	if (!give.length) return { verdict: 'empty', ...s };
	if (!get.length) return { verdict: 'nothing', ...s };
	if (s.ratio >= (t.generous_ratio ?? 1.4)) return { verdict: 'generous', ...s };
	if (s.ratio >= (t.accept_ratio ?? 1)) return { verdict: 'accept', ...s };
	if (s.ratio >= (t.counter_ratio ?? 0.8)) return { verdict: 'counter', ...s };
	return { verdict: 'refuse', ...s };
}

// a counter-offer: { add: [player items he would take more], drop: [his items he would keep] } that make it fair, or null.
// pool: the player's items not on the table; upTo: how many more things he may name (3 when he haggles, more when
// the player asks "what do you want for this?")
export function counter(rules, npc, give, get, pool, upTo = 3) {
	const t = rules.t;
	const need = (s) => s.get * (t.accept_ratio ?? 1) - s.give;
	const s = totals(rules, npc, give, get);
	let gap = need(s);
	if (gap <= 0) return { add: [], drop: [] };
	const max = t.max_items_side ?? 16;
	// 1) one more thing of the player's: the cheapest single item that closes the gap, the ones he wants most first
	const cands = pool.filter((it) => !refusalOf(rules, npc, it)).map((it) => ({ it, v: playerValue(rules, npc, it), w: wantOf(rules, npc, it) }))
		.filter((c) => c.v > 0);
	if (give.length < max) {
		const one = cands.filter((c) => c.v >= gap).sort((a, b) => (b.w - a.w) || (a.v - b.v))[0];
		if (one && one.v <= gap * 3) return { add: [one.it], drop: [] };
		// 2) a few of them (most wanted, then the dearest) up to three
		const add = [];
		let left = gap;
		for (const c of [...cands].sort((a, b) => (b.w - a.w) || (b.v - a.v))) {
			if (left <= 0 || add.length >= upTo || give.length + add.length >= max) break;
			add.push(c.it);
			left -= c.v;
		}
		if (left <= 0) return { add, drop: [] };
	}
	// 3) he keeps one of his things: the cheapest whose removal makes it fair
	if (get.length > 1) {
		const keep = get.map((it) => ({ it, v: npcValue(rules, npc, it) }))
			.filter((c) => (s.get - c.v) * (t.accept_ratio ?? 1) <= s.give)
			.sort((a, b) => a.v - b.v)[0];
		if (keep) return { add: [], drop: [keep.it] };
	}
	return null;
}

// "what would you give for this?" - he fills his side from his goods (the day's stock first) up to what the player
// offers; returns his items (the best value first, not over the budget)
export function offerFor(rules, npc, give, mine) {
	const t = rules.t;
	const budget = totals(rules, npc, give, []).give / (t.accept_ratio ?? 1);
	const max = t.max_items_side ?? 16;
	const out = [];
	let left = budget;
	const cands = mine.map((it) => ({ it, v: npcValue(rules, npc, it) })).filter((c) => c.v > 0 && c.v <= budget)
		.sort((a, b) => (Number(!!b.it.stock) - Number(!!a.it.stock)) || (b.v - a.v));
	for (const c of cands) {
		if (out.length >= max) break;
		if (c.v <= left) { out.push(c.it); left -= c.v; }
	}
	return out;
}

// the goodwill a deal brings: a fair one a little, more for a large one, a generous one more
export function goodwillOf(rules, verdict, s) {
	const g = rules.t.goodwill || {};
	if (verdict === 'refuse') return g.lowball ?? -6;
	let d = (g.fair ?? 2) + Math.floor((s.get || 0) / (g.per_value || 4000));
	if (verdict === 'generous') d += g.generous ?? 4;
	return clamp(d, -20, Math.min(20, g.max ?? 8));
}

// ------------------------------------------------------------------------------------------------- the day's goods
// a game day as a number (the same all day, the next one tomorrow)
export const dayOf = (gt) => Math.floor(Date.UTC(gt.year, (gt.month || 1) - 1, gt.day || 1) / 86400000);

function rng(seedText) {
	let h = 2166136261;
	for (let i = 0; i < seedText.length; i++) { h ^= seedText.charCodeAt(i); h = Math.imul(h, 16777619); }
	let a = h >>> 0;
	return () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}

// the lines of the role's stock for this NPC and day: [{ sec, count, value }] - the same every time that day
export function stockLines(rules, npc, day) {
	const st = O(O(rules.cfg.stock)[npc.role.stock || npc.role.id]);
	if (!Array.isArray(st.items)) return [];
	const r = rng(`${npc.info.id}|${npc.info.profile}|${day}`);
	const pool = st.items.filter((x) => x && x.sec).map((x) => ({ ...x }));
	const out = [];
	while (out.length < (st.slots ?? 3) && pool.length) {
		const total = pool.reduce((s, x) => s + (x.weight ?? 1), 0);
		let p = r() * total;
		let i = 0;
		for (; i < pool.length - 1; i++) { p -= pool[i].weight ?? 1; if (p < 0) break; }
		const x = pool.splice(i, 1)[0];
		const [a, b] = Array.isArray(x.count) ? x.count : [x.count ?? 1, x.count ?? 1];
		out.push({ sec: x.sec, count: a + Math.floor(r() * (b - a + 1)), value: x.value ?? 1 });
	}
	return out;
}

// the category of a section by its name (the stock has no game object yet)
export function catOfSection(sec) {
	if (/^af_/.test(sec)) return 'artefact';
	if (/^ammo_/.test(sec)) return 'ammo';
	if (/^(wpn_|grenade_)/.test(sec)) return 'weapon';
	if (/(_outfit|^helm_|^itm_backpack)/.test(sec)) return 'outfit';
	if (/^(detector_|device_)/.test(sec)) return 'device';
	return 'consumable';
}

export function pickLine(cfg, kind, r = Math.random) {
	const l = O(cfg.lines)[kind];
	return Array.isArray(l) && l.length ? l[Math.floor(r() * l.length)] : '';
}
