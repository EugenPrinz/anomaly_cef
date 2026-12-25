// item_view: the window with any thing of the player. The model is drawn by the game under this page (webui_item_view.script), the page is
// transparent there. stage.js - the camera and the lines, camera.js - its math, mock.js - the game in a plain browser.
import kit, { h, bridge, clear, ui } from '/kit/js/kit.js';
import { t, setLang } from './lang.js';
import { Stage } from './stage.js';

const P = 'item_view.';
const send = (kind, data) => bridge.send(P + kind, data);
// Lua's JSON gives an empty list as {}
const list = (v) => (Array.isArray(v) ? v : []);
// mock data may have its rows short: [id, value, bar]
const rowsOf = (v) => list(v).map((r) => (Array.isArray(r) ? { id: r[0], value: r[1], bar: r[2] } : r));
const icon = (sec) => kit.tex.icon(sec);

const S = {
	items: [], cur: null, item: null, stage: null, model: null,
	kind: 'all', query: '',   // the filter of the list
	open: null,          // the place whose list is open
	pinned: null,        // the upgrade that stays in the box below the tree
	tab: 'upgrades', view: 'both', busy: false, light: 1,
	dev: false, counter: false, engine: null, area: null, bench: null, rows: null,
};
const stage = new Stage();
let E = {};              // the elements of the page

// ------------------------------------------------------------------------------------------------------- the frame
const PLACES = [
	// up: the box over the model, else under it; at: where it stands with no model to follow
	{ id: 'sc', up: true, at: 0.65 },
	{ id: 'sl', up: true, at: 0.2 },
	{ id: 'gl', up: false, at: 0.3 },
	{ id: 'mag', up: false, at: 0.7 },
];

function build() {
	clear(document.body);
	E = {
		name: h('h1', { class: 'iv-name' }),
		sub: h('div', { class: 'iv-sub' }),
		stats: h('div', { class: 'iv-stats' }),
		ammo: h('div', { class: 'iv-ammo' }),
		right: h('div', { class: 'iv-right-body' }),
		strip: h('div', { class: 'iv-strip', role: 'listbox', onwheel: (e) => { if (e.deltaY) { e.preventDefault(); E.strip.scrollLeft += e.deltaY; } } }),
		chips: h('div', { class: 'iv-chips', role: 'group' }),
		flat: h('div', { class: 'iv-flat', hidden: true }),
		note: h('div', { class: 'iv-note', hidden: true }),
		hint: h('div', { class: 'iv-hint', text: t('hint') }),
		counter: h('div', { class: 'iv-counter', hidden: true }),
		pop: h('div', { class: 'iv-pop kit-panel', hidden: true }),
		places: new Map(),
		tabs: {},
	};
	const tab = (id) => (E.tabs[id] = h('button', { type: 'button', class: 'iv-tab', role: 'tab', text: t(id), onclick: () => { S.tab = id; paintRight(); } }));
	E.spin = ui.button({ label: t('spin'), size: 'sm', onClick: () => { stage.setSpin(!stage.spin); E.spin.classList.toggle('is-on', stage.spin); } });
	const left = h('aside', { class: 'iv-side iv-left kit-panel' }, E.name, E.sub, E.stats, E.ammo);
	const right = h('aside', { class: 'iv-side iv-right kit-panel' }, h('div', { class: 'iv-tabs', role: 'tablist' }, tab('about'), tab('upgrades'), S.dev && tab('test')), E.right);
	E.tools = h('div', { class: 'iv-tools' },
		ui.button({ label: t('reset'), size: 'sm', onClick: () => { stage.setSpin(false); E.spin.classList.remove('is-on'); stage.reset(); } }),
		E.spin,
		h('label', { class: 'iv-light' }, h('span', { text: t('light') }),
			ui.slider({ min: 40, max: 200, step: 5, value: S.light * 100, format: (v) => `${v}%`, onInput: (v) => { S.light = v / 100; send('light', { k: S.light }); } })),
		ui.button({ label: t('close'), size: 'sm', hotkey: 'Esc', onClick: () => send('close') }));
	const places = h('div', { class: 'iv-places' });
	for (const p of PLACES) {
		const el = h('button', { type: 'button', class: `iv-place iv-place--${p.id}`, onclick: () => togglePlace(p.id),
			onmouseenter: () => stage.highlight(p.id), onmouseleave: () => stage.highlight(S.open) });
		E.places.set(p.id, el);
		places.append(el);
	}
	S.kind = 'all'; S.query = '';
	E.search = ui.input({ placeholder: t('search'), maxLength: 40, class: 'iv-search', onInput: (v) => { S.query = plain(v); paintStrip(); } });
	const bar = h('div', { class: 'iv-find' }, E.chips, E.search);
	E.page = h('div', { class: 'iv-page' }, h('div', { class: 'iv-shade' }), E.flat, stage.lines, places, left, right, E.tools, E.note, E.hint, bar, E.strip, E.pop);
	document.body.append(stage.el, E.page, E.counter);
	layout();
}

// the free part of the screen, where the thing is
function layout() {
	const W = innerWidth, H = innerHeight;
	stage.setFree({ x: 372, y: 96, w: Math.max(300, W - 372 - 452), h: H - 96 - 236 });
}
addEventListener('resize', () => { layout(); stage.measure(true); });

// ------------------------------------------------------------------------------------------------------- the numbers
const DIGITS = { accuracy: 3, recoil: 3, weight: 2 };
// a row of the game has its own unit, name and icon; those of this window are in lang.js
const show = (r, v = r.value) => `${Number(v).toFixed(DIGITS[r.id] ?? 0)}${r.unit ?? t(`u_${r.id}`)}`;
const label = (r) => r.name ?? t(r.id);
const isBetter = (n, was) => (n.bar != null && was?.bar != null ? n.bar > was.bar : n.id === 'weight' ? n.value < (was?.value ?? 0) : n.value > (was?.value ?? 0));
const isWorse = (n, was) => (n.bar != null && was?.bar != null ? n.bar < was.bar : n.value !== (was?.value ?? 0) && !isBetter(n, was));
const ICONS = { accuracy: 'ui_wp_prop_tochnost', recoil: 'ui_wp_prop_otdacha', rpm: 'ui_wp_prop_skorostrelnost', damage: 'ui_wp_prop_damage',
	ergonomics: 'ui_wp_prop_ergonomics', speed: 'ui_wp_prop_nastilnost', mag: 'ui_wp_propery_07', weight: 'ui_wp_prop_weight', condition: 'ui_wp_prop_nadezhnost', uses: 'ui_am_prop_time_period' };
const statEls = new Map();

function paintStats() {
	clear(E.stats);
	statEls.clear();
	for (const r of rowsOf(S.item?.stats)) {
		const el = {
			row: h('div', { class: ['iv-stat', r.bad && 'is-bad'] }), value: h('b', { class: 'iv-stat-value', text: r.text ?? (r.of ? `${r.value} / ${r.of}` : show(r)) }), delta: h('span', { class: 'iv-stat-delta' }),
			bar: h('i', { class: 'iv-bar-now', style: { transform: `scaleX(${r.bar ?? 0})` } }), diff: h('i', { class: 'iv-bar-diff', hidden: true }), data: r,
		};
		el.row.append(h('img', { class: 'iv-stat-icon', src: kit.tex.url(r.icon ?? ICONS[r.id]), alt: '' }), h('span', { class: 'iv-stat-name', text: label(r) }),
			el.delta, el.value, r.bar != null ? h('div', { class: 'iv-bar' }, el.bar, el.diff) : '');
		statEls.set(r.id, el);
		E.stats.append(el.row);
	}
}

// what a part would change, over the numbers now (null: nothing)
function preview(after) {
	const next = new Map(rowsOf(after).map((r) => [r.id, r]));
	for (const [id, el] of statEls) {
		const n = next.get(id);
		const d = n ? n.value - el.data.value : 0;
		const on = !!n && Math.abs(d) > 10 ** -(DIGITS[id] ?? 0) / 2;
		el.diff.hidden = !on;
		el.delta.textContent = on ? `${d > 0 ? '+' : '−'}${show(el.data, Math.abs(d))}` : '';
		el.row.classList.toggle('is-better', on && isBetter(n, el.data));
		el.row.classList.toggle('is-worse', on && isWorse(n, el.data));
		if (on && n.bar != null) {
			const a = Math.min(n.bar, el.data.bar), w = Math.abs(n.bar - el.data.bar);
			el.diff.style.transform = `translateX(${a * 100}%) scaleX(${w})`;
		}
	}
}

const changes = (after) => {
	const now = new Map(rowsOf(S.item?.stats).map((r) => [r.id, r]));
	return rowsOf(after).map((r) => ({ ...r, d: r.value - (now.get(r.id)?.value ?? 0), better: isBetter(r, now.get(r.id)) }))
		.filter((r) => Math.abs(r.d) > 10 ** -(DIGITS[r.id] ?? 0) / 2);
};

function paintAmmo() {
	clear(E.ammo);
	const m = S.item?.mag;
	if (!m) return;
	E.ammo.append(h('div', { class: 'iv-cap', text: t('ammo') }));
	for (const a of list(m.ammo)) {
		E.ammo.append(h('div', { class: ['iv-round', !a.have && 'is-none'] }, h('img', { src: icon(a.sec), alt: '' }),
			h('span', { class: 'iv-round-name' }, a.name, a.now && h('em', { text: ` ${t('loaded_type')}` })), h('b', { text: a.have })));
	}
}

// ------------------------------------------------------------------------------------------------------- the places of addons
const place = (id) => list(S.item?.slots).find((s) => s.id === id);

function paintPlaces() {
	const shown = [];
	for (const p of PLACES) {
		const el = E.places.get(p.id);
		clear(el);
		const m = S.item?.mag, s = p.id === 'mag' ? m && {} : place(p.id);
		el.hidden = !s;
		if (!s) continue;
		const have = list(s.options).filter((o) => o.have).length;
		const text = p.id === 'mag' ? `${m.count} / ${m.size}` : s.fixed ? t('fixed') : s.on ? s.on.name : t('empty');
		const now = p.id === 'mag' ? list(m.ammo).find((a) => a.now)?.sec : s.on?.sec;
		el.classList.toggle('is-empty', p.id === 'mag' ? !m.count : !s.on && !s.fixed);
		el.append(h('span', { class: 'iv-place-icon' }, now && h('img', { src: icon(now), alt: '' })),
			h('span', { class: 'iv-place-text' }, h('small', { text: p.id === 'mag' ? t('magazine') : t(p.id) }), h('span', { text })));
		if (have && !s.on) el.append(h('span', { class: 'iv-badge', text: `+${have}`, title: t('have') }));
		shown.push({ id: p.id, box: el, up: p.up, at: p.at });
	}
	stage.setCallouts(shown);
	if (S.open && !shown.some((x) => x.id === S.open)) S.open = null;
	paintPop();
}

function togglePlace(id) { S.open = S.open === id ? null : id; preview(null); paintPop(); }

const act = (kind, data) => { if (S.busy) return; S.busy = true; document.body.classList.add('is-busy'); send(kind, data); };

function paintPop() {
	const id = S.open;
	for (const [k, el] of E.places) el.classList.toggle('is-open', k === id);
	stage.highlight(id);
	E.pop.hidden = !id;
	clear(E.pop);
	if (!id) return;
	E.pop.append(h('div', { class: 'iv-cap', text: id === 'mag' ? t('magazine') : t(id) }));
	const line = (o, button) => h('div', { class: ['iv-opt', !o.have && !o.on && 'is-none'], onmouseenter: () => preview(o.after), onmouseleave: () => preview(null) },
		h('img', { src: icon(o.sec), alt: '' }), h('div', { class: 'iv-opt-text' }, h('span', { text: o.name }), h('small', { text: o.sub })), button);
	if (id === 'mag') {
		const m = S.item.mag;
		E.pop.append(h('p', { class: 'iv-text', text: m.count ? `${t('in_mag')}: ${m.count} / ${m.size}` : t('empty_mag') }),
			ui.button({ label: t('unload'), size: 'sm', disabled: !m.count, onClick: () => act('unload') }));
	} else {
		const s = place(id);
		if (s.fixed) E.pop.append(h('p', { class: 'iv-text', text: t('fixed_hint') }));
		if (s.on) E.pop.append(line({ ...s.on, on: true, sub: t('s_installed') }, ui.button({ label: t('take_off'), size: 'sm', onClick: () => act('detach', { slot: id }) })));
		for (const o of list(s.options)) {
			E.pop.append(line({ ...o, sub: o.have ? `${t('have')}: ${o.have}` : t('none') },
				o.have ? ui.button({ label: t('put_on'), size: 'sm', disabled: !!s.on, title: s.on ? t('take_first') : undefined, onClick: () => act('attach', { slot: id, id: o.id }) }) : null));
		}
		if (!s.on && !s.fixed && !list(s.options).length) E.pop.append(h('p', { class: 'iv-text', text: t('nothing_fits') }));
		if (id === 'sc' && !s.fixed) E.pop.append(h('p', { class: 'iv-text iv-dim', text: t('swap_hint') }));
	}
	placePop();
}

// next to its place, inside the free part
function placePop() {
	const id = S.open;
	if (!id || E.pop.hidden) return;
	const r = E.places.get(id).getBoundingClientRect(), w = E.pop.offsetWidth, hh = E.pop.offsetHeight;
	const below = r.top < innerHeight / 2;
	E.pop.style.left = `${Math.round(Math.min(Math.max(380, r.left), innerWidth - 452 - w))}px`;
	E.pop.style.top = `${Math.round(below ? r.bottom + 8 : r.top - hh - 8)}px`;
}

// ------------------------------------------------------------------------------------------------------- upgrades
const TIERS = ['I', 'II', 'III'];

// the tab that is seen: upgrades only where the game has them
const tabNow = () => (S.tab === 'upgrades' && !list(S.item?.upgrades).length ? 'about' : S.tab);

function paintRight() {
	const now = tabNow();
	E.tabs.upgrades.hidden = !list(S.item?.upgrades).length;
	for (const [id, el] of Object.entries(E.tabs)) { el.classList.toggle('is-on', id === now); el.setAttribute('aria-selected', String(id === now)); }
	clear(E.right);
	E.card = null;
	if (now === 'test') paintTest(); else if (now === 'upgrades') paintTree(); else paintAbout();
	if (S.tab === 'test' && !S.counter) setCounter(true);
}

function paintAbout() {
	const g = S.item;
	if (!g) return;
	const e = S.items.find((x) => x.id === S.cur) ?? {};
	E.right.append(g.desc ? h('div', { class: 'iv-text' }, kit.gameText(g.desc)) : h('p', { class: 'iv-text iv-dim', text: t('no_desc') }));
	const rows = [g.cost != null && [t('cost_base'), kit.fmt.money(g.cost)], e.n > 1 && [t(g.kind === 'ammo' ? 'rounds' : 'count'), e.n], [t('where'), whereOf(e)]].filter(Boolean);
	E.right.append(h('div', { class: 'iv-info iv-facts' }, rows.map(([a, b]) => h('div', { class: 'iv-kv' }, h('span', { text: a }), h('b', { text: b })))));
}

function paintTree() {
	const g = S.item, ups = list(g?.upgrades);
	if (!g) return;
	E.right.append(g.mechanic
		? h('p', { class: 'iv-banner is-ok' }, h('span', { text: `${t('mechanic')}: ${g.mechanic}` }), h('b', { text: kit.fmt.money(g.money) }))
		: h('p', { class: 'iv-banner', text: t('view_only') }));
	const tree = h('div', { class: 'iv-tree' }, TIERS.map((x) => h('div', { class: 'iv-tier', text: x })));
	for (const row of [...new Set(ups.map((u) => u.row))].sort((a, b) => a - b)) {
		for (const tier of [1, 2, 3]) {
			const pair = h('div', { class: 'iv-pair' });
			for (const u of ups.filter((x) => x.row === row && x.tier === tier)) {
				pair.append(h('button', { type: 'button', class: ['iv-up', `is-${u.state}`, S.pinned === u.sec && 'is-pinned'], 'data-sec': u.sec, 'aria-label': u.name,
					onmouseenter: () => { preview(u.after); paintCard(u); }, onmouseleave: () => { preview(null); paintCard(); },
					onclick: () => { S.pinned = S.pinned === u.sec ? null : u.sec; for (const b of tree.querySelectorAll('.iv-up')) b.classList.toggle('is-pinned', b.dataset.sec === S.pinned); paintCard(u); } },
					h('img', { src: kit.tex.url(u.icon), alt: '', draggable: 'false' })));
			}
			tree.append(pair);
		}
	}
	E.card = h('div', { class: 'iv-card' });
	E.right.append(tree, E.card);
	paintCard();
}

function paintCard(u = list(S.item?.upgrades).find((x) => x.sec === S.pinned)) {
	const el = E.card;
	if (!el) return;
	clear(el);
	if (!u) { el.append(h('p', { class: 'iv-text iv-dim', text: t('pick_upgrade') })); return; }
	el.append(h('h3', { text: u.name }), h('div', { class: `iv-state is-${u.state}`, text: t(`s_${u.state}`) }), h('p', { class: 'iv-text' }, kit.gameText(u.desc)));
	if (u.after) {
		const c = changes(u.after);
		el.append(c.length ? h('div', { class: 'iv-changes' }, c.map((r) => h('span', { class: r.better ? 'is-better' : 'is-worse', text: `${label(r)} ${r.d > 0 ? '+' : '−'}${show(r, Math.abs(r.d))}` })))
			: h('p', { class: 'iv-text iv-dim', text: t('no_change') }));
	}
	if (u.why) el.append(h('p', { class: 'iv-text iv-why' }, kit.gameText(u.why)));
	if (u.state !== 'installed') {
		if (u.price != null) el.append(h('div', { class: 'iv-kv' }, h('span', { text: t('price') }), h('b', { text: kit.fmt.money(u.price) })));
		if (u.tool) el.append(h('div', { class: 'iv-kv' }, h('span', { text: t('tool') }), h('b', { text: `${u.tool} — ${t(u.tool_have ? 'tool_yes' : 'tool_no')}` })));
	}
	if (u.state === 'ready') {
		el.append(ui.button({ label: t('install'), variant: 'primary', onClick: async () => {
			const text = t('install_q', u.name, Number(u.price).toLocaleString('ru-RU')) + (S.item.gun ? ` ${t('unload_note')}` : '') + (S.item.lend ? ` ${t('lend')}` : '');
			if (await kit.confirm(text, { title: t('upgrades'), ok: t('install') })) act('upgrade', { section: u.sec });
		} }));
	}
}

// ------------------------------------------------------------------------------------------------------- the test
const VIEWS = ['both', 'only_model', 'only_page'];

function setView(v) {
	S.view = v;
	document.body.classList.toggle('iv-only-model', v === 'only_model');
	send('model', { on: v !== 'only_page' });
	paintCounter();
}

function setCounter(on) {
	S.counter = on;
	E.counter.hidden = !on;
	send('stats', { on });
	if (!on && S.view !== 'both') setView('both');
	paintCounter();
}

const segments = () => h('div', { class: 'iv-seg' }, VIEWS.map((v) => h('button', { type: 'button', class: S.view === v ? 'is-on' : '', text: t(v), onclick: () => setView(v) })));

function paintCounter() {
	if (!S.counter) return;
	if (!E.cnt) {
		E.cnt = { text: h('span', { class: 'iv-cnt-text' }), area: h('span', { class: 'iv-cnt-area' }), seg: h('span') };
		E.counter.append(E.cnt.text, E.cnt.area, E.cnt.seg, h('button', { type: 'button', class: 'iv-x', 'aria-label': t('close'), text: '✕', onclick: () => { setCounter(false); S.tab = 'upgrades'; paintRight(); } }));
	}
	const e = S.engine;
	E.cnt.text.textContent = e ? `${e.fps} ${t('fps')} · ${Number(e.ms).toFixed(2)} ${t('ms')} · ${t('worst')} ${Number(e.max).toFixed(1)}` : '…';
	E.cnt.seg.replaceChildren(segments());
	paintArea();
}

function paintArea() {
	if (!E.cnt) return;
	const a = S.area, k = S.stage?.screen ? S.stage.screen.h / innerHeight : devicePixelRatio;
	E.cnt.area.textContent = a && S.stage?.size && S.view !== 'only_page' ? `${t('model')} ${Math.round(a.w * k)} × ${Math.round(a.h * k)} px, ${Math.round(100 * a.w * a.h / (innerWidth * innerHeight))}% ${t('of_screen')}` : '';
}

stage.onboxes = placePop;

let areaTimer = 0;
stage.onmove = (a) => {
	S.area = a;
	// the text of the counter is painted 5 times a second, not with every frame it measures
	if (S.counter && !areaTimer) areaTimer = setTimeout(() => { areaTimer = 0; paintArea(); }, 200);
};

function paintTest() {
	const st = S.stage || {}, e = S.engine;
	const way = (id) => h('button', { type: 'button', class: ['iv-way', st.backend === id && 'is-on'], onclick: () => { if (st.backend !== id) send('backend', { name: id }); } },
		h('b', { text: t(id) }), h('small', { text: t(`way_${id}`) }));
	E.info = h('div', { class: 'iv-info' });
	E.right.append(h('div', { class: 'iv-cap', text: t('way') }), h('div', { class: 'iv-ways' }, list(st.backends).map(way)), E.info);
	paintInfo(e);
	E.right.append(ui.button({ label: S.bench ? `${t('comparing')}…` : t('compare'), variant: 'primary', disabled: !!S.bench || !st.size, onClick: () => send('bench') }),
		h('p', { class: 'iv-text iv-dim', text: t('compare_hint') }));
	if (S.rows) {
		const base = S.rows.find((r) => r.phase === 'none')?.ms;
		const name = { none: 'nothing', page: 'only_page', model: 'only_model', both: 'both' };
		const num = (v, d = 2) => (v == null ? '—' : Number(v).toFixed(d));
		E.right.append(h('table', { class: 'iv-table' },
			h('thead', null, h('tr', null, h('th'), h('th', { text: t('fps') }), h('th', { text: `${t('avg')}, ${t('ms')}` }), h('th', { text: t('p95') }), h('th', { text: t('cost') }))),
			h('tbody', null, S.rows.map((r) => h('tr', null, h('th', { text: t(name[r.phase]) }), h('td', { text: num(r.fps, 0) }), h('td', { text: num(r.ms) }), h('td', { text: num(r.p95) }),
				h('td', { text: r.phase === 'none' || base == null || r.ms == null ? '—' : `${r.ms - base >= 0 ? '+' : '−'}${Math.abs(r.ms - base).toFixed(2)}` }))))));
	}
}

function paintInfo(e) {
	if (!E.info || S.tab !== 'test') return;
	const st = S.stage || {};
	const rows = [
		[t('screen'), st.screen ? `${st.screen.w} × ${st.screen.h}` : '—'],
		[t('page_paint'), e?.paint_ms != null ? `${Number(e.paint_ms).toFixed(2)} ${t('ms')} ${t('per_frame')} (${e.paint ?? ''})` : '—'],
	];
	E.info.replaceChildren(...rows.map(([a, b]) => h('div', { class: 'iv-kv' }, h('span', { text: a }), h('b', { text: b }))));
}

// ------------------------------------------------------------------------------------------------------- the things
const ORDER = ['weapon', 'armor', 'artefact', 'grenade', 'ammo', 'addon', 'food', 'device', 'part', 'other'];
const plain = (v) => String(v).trim().toLowerCase().replaceAll('ё', 'е');
const whereOf = (e) => (e.belt ? t('belt') : e.slot ? (e.kind === 'weapon' ? `${t('slot')} ${e.slot}` : t('worn')) : t('backpack'));

function paintChips() {
	const count = new Map();
	for (const e of S.items) count.set(e.kind, (count.get(e.kind) ?? 0) + 1);
	if (S.kind !== 'all' && !count.has(S.kind)) S.kind = 'all';
	const chip = (id, n) => h('button', { type: 'button', class: ['iv-chip', S.kind === id && 'is-on'], 'aria-pressed': String(S.kind === id),
		onclick: () => { S.kind = S.kind === id ? 'all' : id; paintChips(); paintStrip(); E.strip.scrollLeft = 0; } }, t(`k_${id}`), h('small', { text: n }));
	E.chips.replaceChildren(chip('all', S.items.length), ...ORDER.filter((k) => count.has(k)).map((k) => chip(k, count.get(k))));
}

function paintStrip() {
	const at = E.strip.scrollLeft;
	const seen = S.items.filter((e) => (S.kind === 'all' || e.kind === S.kind) && (!S.query || plain(e.name).includes(S.query)));
	E.strip.replaceChildren(...seen.map((e) => h('button', { type: 'button', class: 'iv-gun', role: 'option', 'data-id': e.id, title: e.name,
		onclick: () => { if (e.id !== S.cur && !S.busy) send('select', { id: e.id }); } },
		h('img', { src: icon(e.sec), alt: '', draggable: 'false', loading: 'lazy' }), h('span', { class: 'iv-gun-name', text: e.name }),
		h('small', { text: [whereOf(e), e.max ? `${e.uses} / ${e.max}` : e.cond != null && `${Math.round(e.cond)}%`].filter(Boolean).join(' · ') }),
		e.n > 1 && h('b', { class: 'iv-count', text: `×${e.n}` }))));
	if (!seen.length && S.items.length) E.strip.append(h('p', { class: 'iv-text iv-dim', text: t('not_found') }));
	E.strip.scrollLeft = at;
	paintCur();
}

function paintCur(show) {
	for (const el of E.strip.querySelectorAll('.iv-gun')) {
		const on = Number(el.dataset.id) === S.cur;
		el.classList.toggle('is-on', on);
		el.setAttribute('aria-selected', String(on));
		if (on && show) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}
}

function paintItem() {
	const g = S.item;
	document.body.classList.toggle('is-none', !S.items.length);
	E.name.textContent = g?.name ?? '';
	E.sub.textContent = g ? t(`k1_${g.kind}`) : '';
	paintStats();
	paintAmmo();
	paintPlaces();
	paintRight();
	paintNote();
}

function paintNote() {
	const st = S.stage, m = S.model;
	const flat = !!S.items.length && !!(st?.failed || m?.failed);
	const text = !S.items.length ? t('no_items') : flat ? t(st?.failed && st.way === false ? 'no_way' : 'no_model') : st?.size && m && !m.ready ? t('loading') : st?.all_bones && S.item?.gun ? t('all_bones') : '';
	E.note.textContent = text;
	E.note.hidden = !text;
	E.note.classList.toggle('is-small', flat || (!!st?.all_bones && !!m?.ready));
	// no model: the icon of the thing, large
	E.flat.hidden = !flat;
	E.page.classList.toggle('is-flat', flat);
	if (flat) {
		const sec = st?.sec ?? S.item?.sec;
		if (E.flat.dataset.sec !== sec) { E.flat.dataset.sec = sec; E.flat.replaceChildren(h('img', { src: icon(sec), alt: '', draggable: 'false' })); }
	}
}

// ------------------------------------------------------------------------------------------------------- from Lua
const on = (kind, fn) => bridge.on(P + kind, fn);
on('shown', (m) => {
	S.busy = false; S.open = null; S.bench = null; S.view = 'both'; S.counter = false; S.engine = null; S.items = []; S.item = null; S.stage = null; S.model = null;
	stage.setSpin(false);
	document.body.classList.remove('is-busy', 'iv-only-model', 'iv-bench', 'iv-blank');
	setLang(kit.params?.lang || new URLSearchParams(location.search).get('lang') || m.lang);
	S.tab = 'upgrades'; S.dev = !!m.dev;
	build();
	stage.set(null);
	paintItem();
});
on('hidden', () => stage.sleep());
const setCur = (id) => { const moved = S.cur !== (id ?? null); S.cur = id ?? null; paintCur(moved); };
on('items', (m) => { S.items = list(m.list); if (!S.items.length) S.item = null; paintChips(); paintStrip(); setCur(m.cur); if (!S.item) paintItem(); });
on('cur', (m) => setCur(m.cur));
on('item', (m) => { if (S.item?.id !== m.id) { S.pinned = null; S.open = null; } S.item = m; paintItem(); });
on('stage', (m) => {
	S.stage = m; S.model = m.size ? { ready: false } : null;
	stage.set(m, m.same);
	paintNote();
	if (S.tab === 'test') paintRight();
});
on('model', (m) => { S.model = m; paintNote(); });
on('engine', (m) => { S.engine = m; paintCounter(); paintInfo(m); });
on('result', (m) => {
	S.busy = false;
	document.body.classList.remove('is-busy');
	if (m.op === 'bench') return kit.toast(t(`r_${m.why}`));
	if (m.ok) { S.open = null; preview(null); paintPop(); }
	kit.toast({ text: m.ok ? t(`ok_${m.op}`) : t(`r_${m.why || 'refused'}`), kind: m.ok ? 'good' : 'bad' });
});
on('bench', (m) => {
	S.bench = m; S.open = null;
	document.body.classList.add('iv-bench');
	document.body.classList.toggle('iv-blank', m.phase === 'none' || m.phase === 'model');
	stage.setSpin(m.phase === 'page' || m.phase === 'both');
	E.note.hidden = false;
	E.note.textContent = `${t('comparing')}: ${m.i} / ${m.n}`;
	paintPop();
});
on('bench_done', (m) => {
	S.bench = null; S.rows = list(m.rows);
	document.body.classList.remove('iv-bench', 'iv-blank');
	stage.setSpin(false);
	S.tab = 'test';
	paintRight(); paintNote();
});

// a click past the list closes it
document.addEventListener('pointerdown', (e) => { if (S.open && !e.target.closest('.iv-pop, .iv-place')) { S.open = null; preview(null); paintPop(); } });

await kit.boot({ page: 'item.view', mock: bridge.inGame ? false : (await import('./mock.js')).mock });
build();
send('ready');
