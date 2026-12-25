// item_compare: compare items by their stats - an [extend] addon of the window that shows the player's items
// (`inventory`: the grid_inventory addon or the core's demo grid; `barter.main`). No Lua of its own: only reads of the
// game SDK (item.stats, item.params, game_object.item_info, the kit's live inventory of the actor).
//
//  - hover an item: a compact card next to the tooltip - this item against what is in its slot (weapon slot,
//    outfit, helmet, backpack, detector) or against the belt (artefacts); Shift - every stat
//  - context menu "Сравнить": up to 4 items in a list; the window shows them side by side (stats by category, the best
//    value marked, a radar for weapons and outfits, the 3D model of each)
// setup(kit, page, env): env.bare - the page is not built on the kit (the demo grid): no 3D, own DOM hooks.
import { tx } from '/kit/js/lang.js';
import * as S from './stats.js';
import { createView, tut } from './view.js';

const LIST_KEY = 'item_compare.list';
const OPT_KEY = 'item_compare.opts';

export function setup(kit, page, env = {}) {
	const game = kit.game;
	const h = kit.h;
	const bare = !!env.bare;
	const inv = game.inventory('actor');
	const opts = Object.assign({ hover: 'always' }, readJSON(OPT_KEY, {}));
	const known = new Map(); // id -> item of another inventory (item_info)

	// ------------------------------------------------------------------------------------------- items by id
	function itemOf(id) {
		id = String(id);
		return inv.items.get(id) || known.get(id) || null;
	}
	async function fetchItem(id) {
		const it = itemOf(id);
		if (it) return it;
		try {
			const x = await game.call('game_object.item_info', Number(id));
			if (x && x.id != null) { known.set(String(x.id), x); return x; }
		} catch { /* not readable from this page */ }
		return null;
	}
	const own = () => inv.items.values();
	const inSlot = (n) => own().find((x) => Number(x.slot) === n) || null;
	const onBelt = () => own().filter((x) => x.belt && x.cat === 'artefact');

	// ------------------------------------------------------------------------------- what an item compares with
	// -> { mode: 'slot', other, slot } | { mode: 'belt', belt: [items], cap } | { mode: 'self' } | { mode: 'none', slot }
	async function counterpart(it, d) {
		if (it.slot || it.belt) return { mode: 'self' };
		if (it.cat === 'artefact') {
			const outfit = inSlot(7);
			let cap = null;
			if (outfit) {
				try {
					const od = await S.load(game, outfit);
					const r = (od.stats?.rows || []).find((x) => x.key === 'artefact_count');
					if (r && r.value != null) cap = Math.round(r.value);
				} catch { /* unknown */ }
			}
			return { mode: 'belt', belt: onBelt(), cap };
		}
		let slot = d.stats?.slot || null;
		if (!slot && it.cat === 'device' && /detector/.test(it.sec)) slot = 9;
		if (!slot) return { mode: 'none', slot: null };
		let other = inSlot(slot), alt = false;
		// pistols go to slot 2, rifles to 3 (native), but either may sit in the other: then compare with that one
		if (!other && it.cat === 'weapon' && (slot === 2 || slot === 3)) { other = inSlot(slot === 2 ? 3 : 2); alt = !!other; }
		return other ? { mode: 'slot', other, slot: alt ? (slot === 2 ? 3 : 2) : slot, alt } : { mode: 'none', slot };
	}

	// the rows of a hover card: [{ label, text, delta: { text, sign } | null, native }]
	async function compareRows(it, full) {
		const d = await S.load(game, it);
		const cp = await counterpart(it, d);
		const mine = S.metrics(d);
		if (cp.mode === 'slot') {
			const od = await S.load(game, cp.other);
			const theirs = new Map(S.metrics(od).map((m) => [m.key, m]));
			const rows = [];
			for (const m of mine) {
				const o = theirs.get(m.key);
				const dl = S.delta(m, o);
				if (!full && (!dl || dl.sign === 0 || m.better === 0)) continue;
				rows.push({ label: m.label, text: m.text, other: o ? o.text : '—', delta: dl, native: !!m.row });
			}
			return { d, cp, title: cp.other.short || cp.other.name, rows };
		}
		if (cp.mode === 'belt') return beltRows(d, cp, full);
		return { d, cp, rows: full ? mine.map((m) => ({ label: m.label, text: m.text, delta: null, native: !!m.row })) : [] };
	}

	// an artefact against the belt: the sums of the native rows now and with it (in a free container, or instead of the
	// belt artefact most like it when the belt is full)
	async function beltRows(d, cp, full) {
		const belt = await Promise.all(cp.belt.map((b) => S.load(game, b).catch(() => null)));
		const ok = belt.filter(Boolean);
		const rowsOf = (x) => new Map((x.stats?.rows || []).filter((r) => r.value != null && r.key !== 'condition').map((r) => [r.key, r]));
		const mineR = rowsOf(d);
		const free = cp.cap == null || cp.belt.length < cp.cap;
		let out = null;
		if (!free && ok.length) {
			let best = -1;
			for (const b of ok) {
				const br = rowsOf(b);
				const shared = [...mineR.keys()].filter((k) => br.has(k)).length;
				if (shared > best) { best = shared; out = b; }
			}
		}
		const keys = new Map();
		for (const x of [d, ...ok]) for (const [k, r] of rowsOf(x)) if (!keys.has(k)) keys.set(k, r);
		const rows = [];
		for (const [k, r] of keys) {
			const before = ok.reduce((s, b) => s + (rowsOf(b).get(k)?.value || 0), 0);
			const after = before - (out ? rowsOf(out).get(k)?.value || 0 : 0) + (mineR.get(k)?.value || 0);
			const vb = S.nativeValue(r, before), va = S.nativeValue(r, after);
			const diff = va - vb;
			const better = r.sign_inverse ? -1 : 1;
			const dl = S.sameish(diff, 0) ? { text: '=', sign: 0 } : S.delta({ v: va, bar: r.track ? va : null, row: r, better }, { v: vb });
			if (!full && dl.sign === 0) continue;
			rows.push({ label: r.name || k, text: S.nativeText(r, after), other: S.nativeText(r, before), delta: dl, native: true });
		}
		return { d, cp, out: out ? out.it : null, free, rows };
	}

	// ---------------------------------------------------------------------------------------------- the list
	const list = [];
	for (const id of readJSON(LIST_KEY, [])) list.push({ id: String(id) });
	const saveList = () => { try { localStorage.setItem(LIST_KEY, JSON.stringify(list.map((x) => x.id))); } catch { /* none */ } };
	const listeners = new Set();
	const changed = () => { saveList(); listeners.forEach((f) => f()); };
	const inList = (id) => list.some((x) => x.id === String(id));
	function toggle(it) {
		const id = String(it.id);
		const i = list.findIndex((x) => x.id === id);
		if (i >= 0) list.splice(i, 1);
		else {
			if (list.length >= S.MAX_LIST) list.shift();
			list.push({ id });
			if (!itemOf(id)) known.set(id, it);
		}
		changed();
		if (i < 0) tut('compare.add');
		if (i < 0 && !bare) kit.toast?.({ text: tx(`«${it.short || it.name}» — в сравнении (${list.length}/${S.MAX_LIST})`, `"${it.short || it.name}" added to the comparison (${list.length}/${S.MAX_LIST})`), timeout: 1800 });
	}

	const api = {
		kit, game, h, bare, page, opts, itemOf, fetchItem, compareRows, list, inList, toggle,
		onList(f) { listeners.add(f); return () => listeners.delete(f); },
		clear() { list.length = 0; changed(); },
		remove(id) { const i = list.findIndex((x) => x.id === String(id)); if (i >= 0) { list.splice(i, 1); changed(); } },
		async loadList() {
			const out = [];
			for (const x of [...list]) {
				const it = await fetchItem(x.id);
				if (!it) { api.remove(x.id); continue; }
				try { out.push(await S.load(game, it)); } catch (e) { out.push({ it, stats: null, params: {}, error: e }); }
			}
			return out;
		},
		saveOpts() { try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch { /* none */ } },
	};
	const view = createView(api);

	// a changed item (condition, upgrades) - its data again
	inv.items.version && kit.effect?.(() => { void inv.items.version.value; for (const k of inv.items.changed || []) S.forget(k); });

	// ------------------------------------------------------------------------------------------ the page hooks
	let hookedAt = 0;
	const menuItems = (it) => [
		{ id: 'item_compare.toggle', label: inList(it.id) ? tx('Убрать из сравнения', 'Remove from the comparison') : tx('Сравнить', 'Compare'), icon: '⚖', onSelect: () => toggle(it) },
		list.length > 0 && { id: 'item_compare.open', label: tx(`Окно сравнения (${list.length})`, `Comparison window (${list.length})`), onSelect: () => view.open() },
	].filter(Boolean);
	if (!bare) {
		kit.hooks.add(`${page.id}.itemMenu`, (items, ctx) => {
			if (!ctx || !ctx.item || ctx.item.quest) return;
			hookedAt = performance.now();
			items.push('-', ...menuItems(ctx.item));
		});
		// a footer button of the inventory (grid_inventory has the slot); other pages: the floating one
		if (page.id === 'inventory') kit.widget({ id: 'item_compare.footer', slot: 'inventory.footer', order: 50, create: () => view.badge(true) });
	}
	// menus of pages without the itemMenu hook (kit menus, the demo grid's own): the last right-clicked item gets the
	// buttons added to the menu that opens
	let ctxId = null, ctxAt = 0;
	let menuSeen = 0;
	document.addEventListener('contextmenu', (e) => {
		const id = view.idAt(e.target);
		ctxId = id;
		ctxAt = performance.now();
		// a kit page whose grid has no menu at all (barter): a small menu of our own
		if (!id || bare) return;
		const at = ctxAt, x = e.clientX, y = e.clientY;
		setTimeout(async () => {
			if (menuSeen > at || hookedAt > at || kit.layers.top()) return;
			const it = await fetchItem(id);
			if (!it || it.quest) return;
			kit.contextMenu({ items: menuItems(it), x, y, title: it.short || it.name });
			// (appended now; the observer below runs later, as a microtask: it skips the marked menu)
			const own = [...document.querySelectorAll('.kit-menu')].pop();
			if (own) own.dataset.icmp = 'own';
		}, 150);
	}, true);
	new MutationObserver((recs) => {
		for (const r of recs) {
			if (r.type === 'attributes' && r.target.id === 'menu' && !r.target.hidden) injectDemo(r.target);
			for (const n of r.addedNodes || []) if (n.nodeType === 1 && n.classList.contains('kit-menu')) injectKit(n);
		}
	}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });

	function injectKit(menu) {
		if (menu.dataset.icmp) return;
		menuSeen = performance.now();
		if (!ctxId || performance.now() - ctxAt > 1500 || performance.now() - hookedAt < 1500) return;
		const it = itemOf(ctxId);
		if (!it || it.quest) return;
		menu.append(h('div', { class: 'kit-menu__sep' }));
		for (const m of menuItems(it)) {
			menu.append(h('button', { type: 'button', role: 'menuitem', class: 'kit-menu__item',
				onclick: () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); m.onSelect(); } },
			h('span', { class: 'kit-menu__icon', text: m.icon || '' }), h('span', { text: m.label })));
		}
	}
	function injectDemo(menu) {
		menu.querySelectorAll('.icmp-demo-btn').forEach((b) => b.remove());
		const id = String(menu.dataset.uid || '').split('_')[0];
		const it = id && itemOf(id);
		if (!it) return;
		for (const m of menuItems(it)) {
			menu.append(h('button', { class: 'icmp-demo-btn', type: 'button', 'data-act': m.id, text: `${m.icon || ''} ${m.label}`.trim(),
				onclick: (e) => { e.stopPropagation(); menu.hidden = true; m.onSelect(); } }));
		}
	}
	if (bare) document.body.append(view.badge(false));
	else if (page.id !== 'inventory') document.body.append(view.badge(false));

	// the window hides: no card, no compare window
	const hide = () => { view.hideCard(); view.close(); };
	document.addEventListener('kit:visible', (e) => { if (!e.detail) hide(); });
	kit.bridge?.on?.('hidden', hide);
	return api;
}

function readJSON(k, def) {
	try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? def; } catch { return def; }
}
