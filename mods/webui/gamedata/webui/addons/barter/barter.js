// Barter: trading items for items with a stalker or a trader - a new game mechanic as a webui addon on the JS game SDK.
//
//   left   - the player's things (game.inventory('actor'), without what he wears and quest items)
//   centre - the NPC, his words, "you give" / "you get" tables, the balance of the deal, the buttons
//   right  - the NPC's things (game.inventory('npc') - the kit opened this window from the talk with him) and his goods
//            of the day
//            (barter-only, they appear in the player's inventory when the deal is done)
// The rules are logic.js with the numbers of barter.json; the deal is SDK calls: actor.transfer (inventory.write),
// alife.create_in_actor (spawn), game_object.change_goodwill (relations.write), game.storage (storage). No Lua of its
// own: the phrase in the talk is [dialog] of addon.ltx (the kit makes it and opens this window with the NPC).
// The window paints at once; every piece of data fills in when it comes, nothing waits for a reply before drawing.
import { tx, lang } from '/kit/js/lang.js';
import kit, { ui, h, signal, computed, effect, batch, game, toast } from '/kit/js/kit.js';
import * as L from './logic.js';

// ------------------------------------------------------------------------------------------------- the browser
// In a browser the kit's mock is the game ('npc' is its trader); actor.transfer is faked here (the deal shows anyway).
let kitMock = null;
if (!kit.bridge.inGame) kitMock = await import('/kit/js/mock.js');
function mockCall(fn) {
	if (fn === 'actor.transfer') return { ok: true, data: true };
	return null;
}
function myMock(m, emit) {
	if (m && m.type === 'kit.call') {
		const r = mockCall(m.fn);
		if (r) return emit({ type: 'kit.res', rid: m.rid, ok: r.ok, data: r.data, error: r.error });
	}
	if (m && m.type === 'kit.batch' && (m.calls || []).some((c) => mockCall(c.fn))) {
		return emit({ type: 'kit.res', rid: m.rid, ok: true, data: m.calls.map((c) => mockCall(c.fn) || { ok: false, error: { code: 'E_UNKNOWN', message: c.fn } }) });
	}
	return kitMock.mock(m, emit);
}

await kit.boot({ page: 'barter.main', mock: kitMock ? myMock : undefined });
if (kitMock) { kitMock.setToast((o) => toast(o)); kitMock.start(kit.bridge.emit); }

// the NPC of this window: the kit puts his id into the address (webui_kit_api.open_window(id, { npc })); a page can
// not choose it. In a browser: a stalker of the kit's mock (his things are the mock's trader)
const NPC_ID = Number(kit.page.params.npc) || (kit.bridge.inGame ? 0 : 9001);

// ------------------------------------------------------------------------------------------------- the state
const me = game.inventory('actor');
const his = game.inventory('npc');
const rules = signal(null);      // logic.compile(barter.json)
const npc = signal(null);        // logic.makeNpc(rules, the NPC's data)
const day = signal(null);        // the game day (stock, patience)
const stockLines = signal([]);   // [{ sec, count, value }] of today
const stockInfo = signal({});    // sec -> { name, w, h, cost, cat } (ini)
const sold = signal({});         // sec -> taken today
const mood = signal({ lowballs: 0, fed: false });
const give = signal([]);         // ids of the player's items on the table
const get = signal([]);          // ids of the NPC's items and stock units ('s:<sec>:<n>') on the table
const line = signal({ text: '…', kind: '' });
const proposal = signal(null);   // a counter-offer { add, drop }
const busy = signal(false);
const ctxVer = computed(() => (rules.value && npc.value ? `${npc.value.bonus}|${npc.value.info.id}` : ''));

const say = (kind, extra = '') => {
	const cfg = rules.peek()?.cfg;
	line.value = { text: ((cfg ? L.pickLine(cfg, kind) : '') + (extra ? ` ${extra}` : '')).trim() || '…', kind };
};

// the stock units of today: one grid item per piece (no amounts to ask), ids s:<sec>:<i>
const stockUnits = computed(() => {
	const info = stockInfo.value, out = [];
	for (const l of stockLines.value) {
		const inf = info[l.sec];
		if (!inf) continue;
		const left = Math.max(0, l.count - (sold.value[l.sec] || 0));
		for (let i = 0; i < left; i++) {
			out.push({ id: `s:${l.sec}:${i}`, sec: l.sec, name: inf.name, cat: inf.cat, w: inf.w, h: inf.h, cost: inf.cost, weight: inf.weight,
				value: l.value, stock: true });
		}
	}
	return out;
});
const stockById = computed(() => new Map(stockUnits.value.map((u) => [u.id, u])));

// what may be traded: not worn, not in hands, not quest
const tradable = (it) => !it.quest && it.cat !== 'quest' && it.slot == null && !it.active;

// an item with what this NPC thinks of it (the same object while nothing about it changed: the grid keeps it)
const decorated = new WeakMap();
function dec(it, side) {
	const R = rules.peek(), N = npc.peek(), v = ctxVer.peek();
	if (!R || !N) return it;
	const c = decorated.get(it);
	if (c && c.v === v && c.side === side) return c.out;
	const out = { ...it };
	if (side === 'p') {
		out.bx = L.refusalOf(R, N, it);
		out.bw = L.wantOf(R, N, it);
		out.bv = L.playerValue(R, N, it);
	} else {
		out.bv = L.npcValue(R, N, it);
	}
	decorated.set(it, { v, side, out });
	return out;
}

const onGive = computed(() => new Set(give.value));
const onGet = computed(() => new Set(get.value));
const mine = computed(() => { me.items.version.value; ctxVer.value; return me.items.values().filter((it) => tradable(it, 'p') && !onGive.value.has(it.id)).map((it) => dec(it, 'p')); });
const theirs = computed(() => { his.items.version.value; ctxVer.value; return his.items.values().filter((it) => tradable(it, 'n') && !onGet.value.has(it.id)).map((it) => dec(it, 'n')); });
const stockLeft = computed(() => { ctxVer.value; return stockUnits.value.filter((u) => !onGet.value.has(u.id)).map((u) => dec(u, 'n')); });
const giveItems = computed(() => { me.items.version.value; ctxVer.value; return give.value.map((id) => me.items.get(id)).filter(Boolean).map((it) => dec(it, 'p')); });
const getItems = computed(() => {
	his.items.version.value; ctxVer.value;
	const st = stockById.value;
	return get.value.map((id) => (typeof id === 'string' ? st.get(id) : his.items.get(id))).filter(Boolean).map((it) => dec(it, 'n'));
});
const sums = computed(() => (rules.value && npc.value ? L.totals(rules.value, npc.value, giveItems.value, getItems.value) : { give: 0, get: 0, ratio: 0 }));
const verdict = computed(() => (rules.value && npc.value ? L.judge(rules.value, npc.value, giveItems.value, getItems.value) : { verdict: 'nothing' }));

// a thing left the inventory (used, dropped, the push of the game): off the table too
effect(() => {
	me.items.version.value; his.items.version.value;
	const g = give.peek().filter((id) => me.items.get(id));
	const r = get.peek().filter((id) => typeof id === 'string' || his.items.get(id));
	if (g.length !== give.peek().length) give.value = g;
	if (r.length !== get.peek().length) get.value = r;
});
// any change of the tables makes an old counter-offer stale
effect(() => { give.value; get.value; proposal.value = null; });

const maxSide = () => rules.peek()?.t.max_items_side ?? 16;
function put(list, id) {
	if (list.peek().includes(id)) return true;
	if (list.peek().length >= maxSide()) { toast({ kind: 'warn', text: tx(`Не больше ${maxSide()} вещей с одной стороны`, `At most ${maxSide()} items on a side`) }); return false; }
	list.value = [...list.peek(), id];
	return true;
}
const take = (list, id) => { list.value = list.peek().filter((x) => x !== id); return true; };

// the tutorials of the kit (kit/js/tutorial.js): anchors are data-tut on the parts, events go as 'kit:tut' (nothing
// happens when no lesson runs). Events: barter.add (the player put a thing on a table), barter.deal (a deal done),
// barter.refused (he said no), barter.counter (his counter-offer), barter.fedup (no more today)
const tut = (name) => document.dispatchEvent(new CustomEvent('kit:tut', { detail: name }));
const anchor = (el, name) => { el.dataset.tut = name; return el; };
const putByHand = (list, id) => { const ok = put(list, id); if (ok) tut('barter.add'); return ok; };

// ------------------------------------------------------------------------------------------------- the data
const STORE = (k) => `${k}.${NPC_ID}`;

// the texts of barter.json: "name_en", "says_en", "lines_en" stand next to the Russian ones
function localized(o) {
	if (!o || typeof o !== 'object') return o;
	for (const k of Object.keys(o)) {
		if (lang === 'en' && o[`${k}_en`] !== undefined) o[k] = o[`${k}_en`];
		else localized(o[k]);
	}
	return o;
}

// barter.json: the addon's own file (same origin)
fetch('barter.json').then((r) => r.json()).then((cfg) => { rules.value = L.compile(localized(cfg)); })
	.catch((e) => toast({ kind: 'bad', title: 'barter.json', text: String(e) }));

// who he is (the addon's Lua: goodwill, rank, profile, what he wears)
const npcInfoData = signal(null);
let npcReadyFn;
const npcReady = new Promise((r) => { npcReadyFn = r; });
effect(() => {
	const R = rules.value, I = npcInfoData.value;
	if (!R || !I) return;
	const first = !npc.peek();
	npc.value = L.makeNpc(R, I);
	if (first) { say('hello'); npcReadyFn(); }
});
// who he is: the reads of the catalog in one batch (world.read, every page has it)
const NPC_READS = ['character_name', 'profile_name', 'name', 'section', 'character_community', 'character_icon', 'character_rank',
	'goodwill', 'general_goodwill', 'community_goodwill', 'relation', 'is_trader'];
game.batch(NPC_READS.map((r) => [`game_object.${r}`, NPC_ID]))
	.then(async (res) => {
		res = L.A(res);
		const v = Object.fromEntries(NPC_READS.map((r, i) => [r, res[i]?.ok ? res[i].data : null]));
		if (!res[0]?.ok) throw res[0]?.error || new Error('no answer');
		const comm = v.character_community || 'stalker';
		const commName = await game.translate_string(comm).catch(() => comm);
		npcInfoData.value = { id: NPC_ID, name: v.character_name || v.name || '?', profile: v.profile_name || '', obj: v.name || '',
			section: v.section || '', trader: !!v.is_trader, community: comm, community_name: commName, icon: v.character_icon || '',
			rank: v.character_rank || 0, goodwill: v.goodwill || 0, general: v.general_goodwill || 0, faction_goodwill: v.community_goodwill || 0,
			relation: v.relation || 'neutral' };
	})
	.catch((e) => { line.value = { text: tx(`(нет данных о собеседнике: ${e.code || e})`, `(no data about the other person: ${e.code || e})`), kind: 'bad' }; });

// the day, the stock of the day and his patience (from the save: game.storage)
Promise.all([game.get_game_time(), npcReady])
	.then(async ([gt]) => {
		const d = L.dayOf(gt);
		day.value = d;
		const N = npc.peek(), R = rules.peek();
		const [st, md] = await Promise.all([game.storage.get(STORE('stock')).catch(() => null), game.storage.get(STORE('mood')).catch(() => null)]);
		const same = (x) => x && x.day === d && x.profile === N.info.profile;
		sold.value = same(st) && st.sold && typeof st.sold === 'object' && !Array.isArray(st.sold) ? st.sold : {};
		mood.value = same(md) ? { lowballs: md.lowballs || 0, fed: !!md.fed } : { lowballs: 0, fed: false };
		if (mood.peek().fed) say('fed_up');
		const lines = L.stockLines(R, N, d);
		// the sections of the stock as items: one batch of ini reads (a section that is not there is skipped)
		const calls = [];
		for (const l of lines) for (const k of ['inv_grid_width', 'inv_grid_height', 'cost', 'inv_weight']) calls.push(['ini.r_float', l.sec, k]);
		for (const l of lines) calls.push(['ini.r_string', l.sec, 'inv_name']);
		const res = calls.length ? L.A(await game.batch(calls)) : [];
		const info = {};
		const names = [];
		lines.forEach((l, i) => {
			const r = res.slice(i * 4, i * 4 + 4).map((x) => (x?.ok ? x.data : null));
			const nm = res[lines.length * 4 + i];
			if (!r[2] || !(r[0] > 0)) return;
			info[l.sec] = { w: r[0] || 1, h: r[1] || 1, cost: r[2], weight: r[3] || 0, cat: L.catOfSection(l.sec), name: nm?.ok && nm.data ? nm.data : l.sec };
			if (nm?.ok && nm.data) names.push([l.sec, nm.data]);
		});
		// the names are string ids of the game: translated in one more batch
		if (names.length) {
			const tr = L.A(await game.batch(names.map(([, id]) => ['game.translate_string', id])));
			names.forEach(([sec], i) => { if (tr[i]?.ok) info[sec].name = tr[i].data; });
		}
		batch(() => { stockInfo.value = info; stockLines.value = lines.filter((l) => info[l.sec]); });
	})
	.catch((e) => console.warn('barter: stock', e));

const saveSold = () => game.storage.set(STORE('stock'), { day: day.peek(), profile: npc.peek()?.info.profile, sold: sold.peek() }).catch(() => {});
const saveMood = () => game.storage.set(STORE('mood'), { day: day.peek(), profile: npc.peek()?.info.profile, ...mood.peek() }).catch(() => {});

// ------------------------------------------------------------------------------------------------- the deal
const permText = (e) => (e?.code === 'E_PERMISSION' ? tx('Игра не дала права: ', 'The game did not allow it: ') : '') + (e?.message || e?.code || String(e));

// the ids `toNpc` go to him, `toActor` come to the player -> { a, b: the ones that moved, bad: the first error }
async function swap(toNpc, toActor) {
	if (!toNpc.length && !toActor.length) return { a: [], b: [], bad: null };
	const res = L.A(await game.batch([...toNpc.map((id) => ['actor.transfer', id, 'npc']), ...toActor.map((id) => ['actor.transfer', id, 'actor'])]));
	const moved = (ids, from) => ids.filter((_, i) => res[from + i]?.ok);
	const a = moved(toNpc, 0), b = moved(toActor, toNpc.length);
	const all = a.length === toNpc.length && b.length === toActor.length;
	return { a, b, bad: all ? null : (res.find((r) => !r?.ok)?.error || { code: 'E_FAILED', message: 'no answer' }) };
}

async function doDeal(v) {
	const R = rules.peek(), N = npc.peek();
	const gives = giveItems.peek(), gets = getItems.peek();
	const real = gets.filter((it) => !it.stock), units = gets.filter((it) => it.stock);
	busy.value = true;
	try {
		// 1) the things of both sides change hands in one batch: one question of inventory.write for the whole deal
		const { a, b, bad } = await swap(gives.map((it) => it.id), real.map((it) => it.id));
		if (bad) { await swap(b, a); throw bad; }
		// 2) the goods of the day appear (spawn: can not be undone, so the last)
		const bySec = {};
		for (const u of units) bySec[u.sec] = (bySec[u.sec] || 0) + 1;
		try {
			for (const [sec, n] of Object.entries(bySec)) {
				for (let left = n; left > 0; left -= 10) await game.alife.create_in_actor(sec, Math.min(10, left));
			}
		} catch (e) {
			await swap(b, a);
			throw e;
		}
		// done: the page shows it at once (the game's push confirms in the next frame)
		batch(() => {
			me.items.patch(real, gives.map((it) => it.id));
			his.items.patch(gives, real.map((it) => it.id));
			const s = { ...sold.peek() };
			for (const [sec, n] of Object.entries(bySec)) s[sec] = (s[sec] || 0) + n;
			sold.value = s;
			give.value = [];
			get.value = [];
			mood.value = { ...mood.peek(), lowballs: 0 };
		});
		if (units.length) saveSold();
		saveMood();
		say(v.verdict === 'generous' ? 'generous' : 'accept');
		const delta = L.goodwillOf(R, v.verdict, v);
		goodwill(delta);
		toast({ kind: 'good', title: tx('Сделка', 'Deal'), text: tx(`Отдано: ${gives.length}, получено: ${gets.length}`, `Given: ${gives.length}, received: ${gets.length}`) });
		tut('barter.deal');
	} catch (e) {
		toast({ kind: 'bad', title: tx('Сделка не состоялась', 'No deal'), text: permText(e) });
		say('refuse');
	} finally {
		busy.value = false;
	}
}

function goodwill(delta) {
	if (!delta) return;
	game.call('game_object.change_goodwill', NPC_ID, delta).then((gw) => {
		const info = { ...npc.peek().info, goodwill: gw, general: npc.peek().info.general + delta };
		npcInfoData.value = info;
		toast({ kind: delta > 0 ? 'good' : 'warn', text: tx(`${npc.peek().info.name}: отношение ${delta > 0 ? '+' : ''}${delta}`, `${npc.peek().info.name}: attitude ${delta > 0 ? '+' : ''}${delta}`) });
	}).catch((e) => console.warn('barter: goodwill', e));
}

async function offer() {
	if (busy.peek() || !rules.peek() || !npc.peek()) return;
	if (mood.peek().fed) { say('fed_up'); return; }
	const v = verdict.peek();
	proposal.value = null;
	switch (v.verdict) {
		case 'refused_item': line.value = { text: `${L.pickLine(rules.peek().cfg, 'refused_item')} ${v.item.name}: ${v.why}.${npc.peek().faction.says ? ` ${npc.peek().faction.says}` : ''}`, kind: 'bad' }; tut('barter.refused'); return;
		case 'empty': say('empty'); return;
		case 'nothing': say('nothing'); return;
		case 'accept': case 'generous': await doDeal(v); return;
		case 'counter': {
			const c = L.counter(rules.peek(), npc.peek(), giveItems.peek(), getItems.peek(), mine.peek());
			if (c) { say('counter'); proposal.value = c; tut('barter.counter'); return; }
		}
		// falls through: no counter he could make
		default: lowball();
	}
}

function lowball() {
	const m = { ...mood.peek(), lowballs: mood.peek().lowballs + 1 };
	if (m.lowballs >= (rules.peek().t.lowball_limit ?? 3)) {
		m.fed = true;
		say('fed_up');
		tut('barter.fedup');
		goodwill(L.goodwillOf(rules.peek(), 'refuse'));
	} else {
		say('refuse');
	}
	tut('barter.refused');
	mood.value = m;
	saveMood();
}

// his counter-offer accepted: the tables change, then the deal
async function acceptCounter() {
	const c = proposal.peek();
	if (!c) return;
	batch(() => {
		for (const it of c.add) put(give, it.id);
		for (const it of c.drop) take(get, it.id);
	});
	proposal.value = null;
	await offer();
}

// "what would you give for this?" - he fills his side; "what do you want for this?" - he names the player's things
function askHim() {
	if (!rules.peek() || !npc.peek() || mood.peek().fed) { if (mood.peek().fed) say('fed_up'); return; }
	const R = rules.peek(), N = npc.peek();
	if (giveItems.peek().length && !getItems.peek().length) {
		const pick = L.offerFor(R, N, giveItems.peek(), [...stockLeft.peek(), ...theirs.peek()]);
		if (!pick.length) { line.value = { text: tx('За это мне дать нечего.', 'I have nothing to give you for that.'), kind: '' }; return; }
		batch(() => { for (const it of pick) put(get, it.id); });
		line.value = { text: tx('Могу дать вот это.', 'I can give you this.'), kind: '' };
	} else if (getItems.peek().length) {
		const c = L.counter(R, N, giveItems.peek(), getItems.peek(), mine.peek(), R.t.max_items_side ?? 16);
		if (!c || (!c.add.length && !c.drop.length)) { line.value = { text: c ? tx('Да тут и так всё честно.', 'It is a fair deal already.') : tx('У тебя нет ничего, что мне бы подошло.', 'You have nothing I would want.'), kind: '' }; return; }
		proposal.value = c;
		say('counter');
	} else {
		say('nothing');
	}
}

// ------------------------------------------------------------------------------------------------- the view
kit.override('itemTooltip', (it, base) => {
	const el = base(it);
	if (it.bx) el.append(h('div', { class: 'bt-tip bt-tip--bad', text: tx(`Не возьмёт: ${it.bx}`, `Will not take it: ${it.bx}`) }));
	else if (it.bv != null) {
		el.append(h('div', { class: 'bt-tip' }, h('span', { class: 'kit-muted', text: it.bw != null ? tx('Он даст за это ', 'He gives for it ') : tx('Он просит ', 'He asks ') }),
			h('b', { text: kit.fmt.money(it.bv) }), it.bw && it.bw !== 1 ? h('span', { class: it.bw > 1 ? 'bt-up' : 'bt-down', text: ` ×${it.bw}` }) : null));
	}
	if (it.stock) el.append(h('div', { class: 'bt-tip kit-accent', text: tx('Только по бартеру, только сегодня', 'Barter only, today only') }));
	return el;
});

// a small mark on each item: the want (×1.6), a refusal (✕), the stock (★)
function mark(it, el) {
	if (it.bx) el.append(h('span', { class: 'bt-mark bt-mark--bad', text: '✕' }));
	else if (it.bw && it.bw !== 1) el.append(h('span', { class: ['bt-mark', it.bw > 1 ? 'bt-mark--up' : 'bt-mark--down'], text: `×${it.bw}` }));
	if (it.stock) el.append(h('span', { class: 'bt-mark bt-mark--stock', text: '★' }));
}

const grid = (o) => ui.itemGrid({ autoRows: true, tooltip: true, render: mark, ...o });

const gMine = grid({ id: 'mine', cols: 8, rows: 10, items: mine,
	accepts: (it, from) => from === 'mine' || from === 'give',
	onMove: ({ item, from }) => (from === 'give' ? take(give, item.id) : true),
	onUse: (it) => putByHand(give, it.id) });
const gGive = grid({ id: 'give', cols: 7, rows: 4, items: giveItems,
	accepts: (it, from) => from === 'give' || from === 'mine',
	onMove: ({ item, from }) => (from === 'mine' ? putByHand(give, item.id) : true),
	onUse: (it) => take(give, it.id) });
const gGet = grid({ id: 'get', cols: 7, rows: 4, items: getItems,
	accepts: (it, from) => from === 'get' || from === 'his' || from === 'stock',
	onMove: ({ item, from }) => (from === 'his' || from === 'stock' ? putByHand(get, item.id) : true),
	onUse: (it) => take(get, it.id) });
const gHis = grid({ id: 'his', cols: 8, rows: 8, items: theirs,
	accepts: (it, from) => from === 'his' || (from === 'get' && !it.stock),
	onMove: ({ item, from }) => (from === 'get' ? take(get, item.id) : true),
	onUse: (it) => putByHand(get, it.id) });
const gStock = grid({ id: 'stock', cols: 8, rows: 3, items: stockLeft,
	accepts: (it, from) => from === 'stock' || (from === 'get' && !!it.stock),
	onMove: ({ item, from }) => (from === 'get' ? take(get, item.id) : true),
	onUse: (it) => putByHand(get, it.id) });

const money = (s) => computed(() => kit.fmt.money(s()));

// the balance of the deal: a marker on a scale 0..2 (his ask = 1), only the marker moves (transform)
const marker = h('div', { class: 'bt-scale__marker' });
const scale = h('div', { class: 'bt-scale' },
	h('div', { class: 'bt-scale__zone bt-scale__zone--bad' }), h('div', { class: 'bt-scale__zone bt-scale__zone--warn' }),
	h('div', { class: 'bt-scale__zone bt-scale__zone--good' }), h('div', { class: 'bt-scale__zone bt-scale__zone--gold' }), marker);
effect(() => {
	const t = rules.value?.t || {};
	const z = (v) => `${Math.min(100, (v / 2) * 100)}%`;
	scale.style.setProperty('--counter', z(t.counter_ratio ?? 0.8));
	scale.style.setProperty('--accept', z(t.accept_ratio ?? 1));
	scale.style.setProperty('--generous', z(t.generous_ratio ?? 1.4));
});
effect(() => {
	const r = sums.value.ratio;
	const f = Number.isFinite(r) ? Math.max(0, Math.min(1, r / 2)) : 1;
	marker.style.transform = `translateX(${f * 100}cqw)`;
	marker.hidden = !(sums.value.give || sums.value.get);
});
const VERDICT = {
	nothing: [tx('Положите вещи на стол', 'Put items on the table'), ''], empty: [tx('Вы ничего не предлагаете', 'You offer nothing'), 'warn'], refused_item: [tx('Он это не возьмёт', 'He will not take it'), 'bad'],
	refuse: [tx('Откажет', 'He will refuse'), 'bad'], counter: [tx('Почти — поторгуется', 'Almost: he will haggle'), 'warn'], accept: [tx('Согласится', 'He will agree'), 'good'], generous: [tx('Щедро — отношение вырастет', 'Generous: his attitude will improve'), 'gold'],
};
const verdictText = computed(() => (mood.value.fed ? [tx('На сегодня он закончил', 'He is done for today'), 'bad'] : VERDICT[verdict.value.verdict] || ['', '']));

// the NPC: portrait, name, faction and role, attitude, his words
const portrait = h('img', { class: 'bt-npc__face', alt: '' });
effect(() => {
	const icon = npc.value?.info.icon;
	if (icon) portrait.src = `/tex-region/${encodeURIComponent(icon)}.png`;
	portrait.hidden = !icon;
});
portrait.addEventListener('error', () => { portrait.hidden = true; });
const att = computed(() => L.attitude(npc.value?.info.general ?? 0));
const who = h('div', { class: 'bt-npc' }, portrait,
	h('div', { class: 'bt-npc__info' },
		h('div', { class: 'bt-npc__name', text: computed(() => npc.value?.info.name || '…') }),
		h('div', { class: 'kit-muted kit-small', text: computed(() => (npc.value ? `${npc.value.info.community_name} · ${npc.value.role.name}` : '')) }),
		h('div', { class: 'kit-small' }, h('span', { class: 'kit-muted', text: tx('Отношение: ', 'Attitude: ') }),
			h('span', { class: computed(() => `bt-att bt-att--${att.value.kind}`), text: computed(() => att.value.label) }),
			h('span', { class: 'kit-dim', text: computed(() => (npc.value ? tx(`  (${npc.value.bonus >= 0 ? '+' : ''}${Math.round(npc.value.bonus * 100)}% к ценам в вашу пользу)`, `  (${npc.value.bonus >= 0 ? '+' : ''}${Math.round(npc.value.bonus * 100)}% to prices in your favor)`) : '')) }))),
	h('div', { class: computed(() => `bt-say bt-say--${line.value.kind}`), text: computed(() => `«${line.value.text}»`) }));

// his counter-offer
const counterBox = h('div', { class: 'bt-counter', hidden: computed(() => !proposal.value) },
	h('div', { class: 'bt-counter__text', text: computed(() => {
		const c = proposal.value;
		if (!c) return '';
		const parts = [];
		if (c.add.length) parts.push(tx(`добавь ${c.add.map((it) => it.name).join(', ')}`, `add ${c.add.map((it) => it.name).join(', ')}`));
		if (c.drop.length) parts.push(tx(`${c.drop.map((it) => it.name).join(', ')} я оставлю себе`, `I keep ${c.drop.map((it) => it.name).join(', ')}`));
		return tx(`Он: «${parts.join('; ')} — и по рукам».`, `He says: "${parts.join('; ')}, and we have a deal."`);
	}) }),
	ui.button({ label: tx('Согласен', 'Agreed'), variant: 'primary', size: 'sm', onClick: acceptCounter }),
	ui.button({ label: tx('Нет', 'No'), size: 'sm', onClick: () => { proposal.value = null; } }));

const sumLine = (label, s) => h('div', { class: 'bt-sum' }, h('span', { class: 'kit-muted', text: label }), h('b', { text: money(s) }));
const centre = h('div', { class: 'bt-col bt-centre' },
	anchor(who, 'barter.npc'),
	anchor(ui.panel({ title: tx('Вы отдаёте', 'You give'), class: 'bt-table', body: [gGive, sumLine(tx('Он оценит в ', 'He values it at '), () => sums.value.give)] }), 'barter.offer'),
	h('div', { class: 'bt-balance', 'data-tut': 'barter.balance' }, scale,
		h('div', { class: computed(() => `bt-verdict bt-verdict--${verdictText.value[1]}`), text: computed(() => verdictText.value[0]) })),
	anchor(ui.panel({ title: tx('Вы получаете', 'You get'), class: 'bt-table', body: [gGet, sumLine(tx('Он просит ', 'He asks '), () => sums.value.get)] }), 'barter.ask'),
	anchor(counterBox, 'barter.counter'),
	h('div', { class: 'kit-row bt-buttons' },
		anchor(ui.button({ label: tx('Предложить обмен', 'Offer the trade'), variant: 'primary', hotkey: 'Enter', disabled: computed(() => busy.value || mood.value.fed || !npc.value),
			onClick: offer }), 'barter.deal'),
		anchor(ui.button({ label: computed(() => (giveItems.value.length && !getItems.value.length ? tx('Что дашь за это?', 'What will you give for this?') : tx('Чего хочешь?', 'What do you want?'))),
			tip: tx('Пусть он сам предложит', 'Let him make an offer'), disabled: computed(() => busy.value || mood.value.fed || !npc.value), onClick: askHim }), 'barter.askhim'),
		h('div', { class: 'kit-grow' }),
		ui.button({ label: tx('Убрать всё', 'Clear the table'), variant: 'ghost', disabled: busy, onClick: () => batch(() => { give.value = []; get.value = []; }) })));

const left = h('div', { class: 'bt-col bt-side' },
	anchor(ui.panel({ title: tx('Ваши вещи', 'Your items'), class: 'bt-inv', body: gMine }), 'barter.mine'));
const right = h('div', { class: 'bt-col bt-side', 'data-tut': 'barter.theirs' },
	ui.tabs({ fill: true, items: [
		{ id: 'his', label: tx('Его вещи', 'His items'), content: () => h('div', { class: 'bt-inv' }, gHis) },
		{ id: 'stock', label: tx('Только сегодня', 'Today only'), badge: computed(() => stockLeft.value.length || ''), content: () => h('div', { class: 'bt-inv' },
			h('div', { class: 'kit-muted kit-small bt-note', text: tx('Этого у него не купить за деньги. Запас обновится завтра.', 'He does not sell these for money. New stock tomorrow.') }), gStock) },
	] }));

// what he values and refuses (from the config)
const wants = h('div', { class: 'bt-wants', 'data-tut': 'barter.wants' });
effect(() => {
	const R = rules.value, N = npc.value;
	if (!R || !N) return;
	const w = {};
	for (const [g, f] of Object.entries(N.role.wants || {})) w[g] = f;
	for (const [g, f] of Object.entries(N.faction.wants || {})) w[g] = Math.round((w[g] ?? 1) * f * 100) / 100;
	const up = Object.entries(w).filter(([, f]) => f > 1).sort((a, b) => b[1] - a[1]);
	const down = Object.entries(w).filter(([, f]) => f < 1);
	const chip = ([g, f], cls) => h('span', { class: ['bt-chip', cls], text: `${R.groups[g]?.name || g} ×${f}` });
	wants.replaceChildren(...[
		up.length ? h('span', { class: 'kit-muted', text: tx('Ценит:', 'Values:') }) : null, ...up.map((x) => chip(x, 'bt-chip--up')),
		down.length ? h('span', { class: 'kit-muted', text: tx('Не очень нужно:', 'Does not need much:') }) : null, ...down.map((x) => chip(x, 'bt-chip--down')),
		L.A(N.faction.refuses).length ? h('span', { class: 'kit-muted', text: tx('Не возьмёт:', 'Will not take:') }) : null,
		...L.A(N.faction.refuses).map((g) => h('span', { class: 'bt-chip bt-chip--bad', text: R.groups[g]?.name || g }))].filter(Boolean));
});

const win = ui.window({
	title: computed(() => tx(`Бартер${npc.value ? ` — ${npc.value.info.name}` : ''}`, `Barter${npc.value ? ` - ${npc.value.info.name}` : ''}`)), sub: tx('вещь на вещь, без денег', 'goods for goods, no money'), icon: '⇄',
	class: 'bt-win', center: true,
	tools: kit.tutorial?.button ? [kit.tutorial.button()] : [],   // "?" - the lesson of this page, when the kit has one
	body: h('div', { class: 'bt-body' }, left, centre, right),
	footer: h('div', { class: 'bt-foot' }, wants, h('div', { class: 'kit-grow' }),
		h('span', { class: 'kit-dim kit-small', text: tx('Двойной клик — на стол / со стола · перетаскивание между сетками · Enter — предложить', 'Double click: to / from the table · drag between the grids · Enter: offer') })),
	onClose: () => { if (kit.bridge.inGame) kit.bridge.send('close'); else toast(tx('В игре окно закрылось бы', 'In the game the window would close')); return false; },
});
// seen once he and the rules are known (an empty window flashed first), at most a little later
win.style.visibility = 'hidden';
const seen = () => { win.style.visibility = ''; };
setTimeout(seen, 500);
effect(() => { if (npc.value && rules.value) seen(); });
document.body.append(win);

// the NPC went away / died / turned hostile: the kit closes the window in 1 s; no deal meanwhile
const GONE = { far: tx('Он ушёл.', 'He left.'), dead: tx('Сделка сорвалась.', 'The deal fell through.'), hostile: tx('Он больше не настроен торговать.', 'He is no longer willing to trade.'), gone: tx('Меняться больше не с кем.', 'There is no one left to trade with.') };
game.on('npc_gone', (e) => { busy.value = true; line.value = { text: GONE[e?.why] || GONE.gone, kind: 'bad' }; });
