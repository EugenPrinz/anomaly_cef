// webui kit: the page side of the addon API - themes, widget slots, hooks and the loader of addon modules.
//
// An addon module (gamedata/webui/addons/<addon>/main.js; Lua lists it to the pages, see kit/README.md):
//   export default {
//     id: 'my_addon',
//     pages: ['inventory'],            // the page ids it is for ('*' - all)
//     css: ['style.css'],              // relative to the module (optional)
//     setup(kit, page) {               // page: { id, params, url, addon }; kit.game here is game.as(<addon>):
//                                      // its calls carry via, Lua checks the permissions of the page AND the addon
//       kit.override('itemTooltip', (item, base) => { const el = base(item); el.append('…'); return el; });
//       kit.widget({ id: 'my_addon.clock', slot: 'hud.right', order: 10, create: () => kit.h('div', { text: '12:00' }) });
//       kit.hooks.add('inventory.itemMenu', (items, ctx) => items.push({ id: 'x', label: 'Моё', onSelect() {} }));
//       kit.theme.set({ '--kit-accent': '#4fb3b0' });
//     },
//   };
import { h } from './dom.js';
import { asList } from './state.js';
import * as bridge from './bridge.js';

// ------------------------------------------------------------------------------------------------------------- themes
const BASE = new URL('..', import.meta.url).href; // .../kit/
let themeLink = null;
const themeVars = {};

export const theme = {
	current: 'default',
	// a theme of the kit (kit/themes/<name>.css), 'default' for none, or a full URL / path of an addon's theme
	use(name) {
		themeLink?.remove();
		themeLink = null;
		theme.current = name || 'default';
		if (!name || name === 'default') return;
		const href = /[/.]/.test(name) ? new URL(name, document.baseURI).href : `${BASE}themes/${name}.css`;
		themeLink = h('link', { rel: 'stylesheet', href, 'data-kit-theme': name });
		document.head.append(themeLink);
	},
	// variables over every theme: set({ '--kit-accent': '#f00' }); null removes one
	set(vars) {
		for (const [k, v] of Object.entries(vars || {})) {
			if (v == null) { document.documentElement.style.removeProperty(k); delete themeVars[k]; }
			else { document.documentElement.style.setProperty(k, v); themeVars[k] = v; }
		}
	},
	get: (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
	vars: () => ({ ...themeVars }),
	list: ['default', 'pda', 'contrast', 'compact'],
};

// Lua may set the theme of every page: { type: 'kit.theme', name, vars }
bridge.on('kit.theme', (m) => { if (m.name !== undefined) theme.use(m.name); if (m.vars) theme.set(m.vars); });

// -------------------------------------------------------------------------------------------------------------- slots
// A page puts named places for widgets: slot('hud.right') -> an element. Addons add widgets to a slot by name before
// or after the page made it; a widget is made when its slot exists, ordered by `order`.
const slotEls = new Map();   // name -> element
const widgets = new Map();   // id -> { id, slot, order, create, el, destroy }

function mountInto(name) {
	const el = slotEls.get(name);
	if (!el) return;
	const list = [...widgets.values()].filter((w) => w.slot === name).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
	for (const w of list) {
		if (!w.el) {
			try { w.el = w.create(); } catch (e) { console.error(`webui kit: widget ${w.id}`, e); continue; }
			if (w.el) w.el.dataset.widget = w.id;
		}
	}
	const els = list.map((w) => w.el).filter(Boolean);
	// keep the order without rebuilding what is there
	els.forEach((wel, i) => { if (el.children[i] !== wel) el.insertBefore(wel, el.children[i] || null); });
}

// slot(name, { box }) -> the element of a slot (display: contents, or a flex column with box)
export function slot(name, { box = false, tag = 'div' } = {}) {
	const el = h(tag, { class: ['kit-slot', box && 'kit-slot--box'], 'data-slot': name });
	slotEls.set(name, el);
	mountInto(name);
	return el;
}

// widget({ id, slot, order, create() -> element, destroy(el) }) -> remove()
export function widget(w) {
	if (!w || !w.id || !w.slot || typeof w.create !== 'function') throw new Error('webui kit: widget needs id, slot, create');
	removeWidget(w.id);
	widgets.set(w.id, { ...w, el: null });
	mountInto(w.slot);
	return () => removeWidget(w.id);
}

export function removeWidget(id) {
	const w = widgets.get(id);
	if (!w) return;
	widgets.delete(id);
	if (w.el) { try { w.destroy?.(w.el); } catch (e) { console.error(e); } w.el.remove(); }
}

export const slots = {
	slot, widget, remove: removeWidget,
	names: () => [...slotEls.keys()],
	widgets: () => [...widgets.values()].map(({ id, slot: s, order }) => ({ id, slot: s, order })),
};

// -------------------------------------------------------------------------------------------------------------- hooks
// Named extension points of a page: hooks.add(name, fn) / hooks.run(name, value, ctx) - every fn may change value (a
// list of menu items, a row of stats, ...) or return a new one. hooks.emit(name, ctx) - just tell (no value).
const hookFns = new Map();
export const hooks = {
	add(name, fn, order = 0) {
		if (!hookFns.has(name)) hookFns.set(name, []);
		const l = hookFns.get(name);
		l.push({ fn, order });
		l.sort((a, b) => a.order - b.order);
		return () => { const i = l.findIndex((x) => x.fn === fn); if (i >= 0) l.splice(i, 1); };
	},
	run(name, value, ctx) {
		for (const { fn } of hookFns.get(name) || []) {
			try { const r = fn(value, ctx); if (r !== undefined) value = r; } catch (e) { console.error(`webui kit: hook ${name}`, e); }
		}
		return value;
	},
	emit(name, ctx) { hooks.run(name, undefined, ctx); },
	has: (name) => (hookFns.get(name) || []).length > 0,
};

// ------------------------------------------------------------------------------------------------------------- loader
const loaded = new Map(); // url -> module info

// load the addons of a page. The list comes from Lua ({ type: 'kit.req', op: 'addons', args: { page } } -> [{ id,
// module, css, theme }]), or from ?addons=a.js,b.js in the address (a plain browser only), or is given as `list`.
export async function loadAddons(kit, page, list = null) {
	// ?addons= is for a plain browser only: in the game a page could link a game page with ?addons=<its module> and run
	// it there with the rights of the game page. In the game the list comes from Lua (the registry) only.
	if (!list && !bridge.inGame) {
		const q = new URLSearchParams(location.search).get('addons');
		if (q) list = q.split(',').filter(Boolean).map((m) => ({ module: m }));
	}
	if (!list) {
		// Lua answers in a frame or two; a page with no answer must not wait long before its first paint
		try { list = await bridge.request('addons', { page: page.id }, { timeout: 400 }); } catch { list = []; }
	}
	const out = [];
	// (Lua sends an empty list as {}: asList; no pages listed - every page)
	const fits = (pages) => { const l = asList(pages); return !l.length || l.includes('*') || l.includes(page.id); };
	for (const a of asList(list)) {
		if (!a || !a.module) continue;
		// the manifest decides before any code of the module runs: [addon] pages (absent - every page)
		if (!fits(a.pages)) continue;
		// paths are under gamedata\webui\ (the root of https://webui.local/, and of the preview server)
		const path = /^[a-z]+:/i.test(a.module) || a.module.startsWith('/') ? a.module : `/${a.module}`;
		const href = new URL(path, location.href).href;
		if (loaded.has(href)) continue;
		try {
			for (const css of asList(a.css)) document.head.append(h('link', { rel: 'stylesheet', href: new URL(css, href).href }));
			const mod = await import(href);
			const def = mod.default || mod;
			// the module may only narrow the pages down
			if (def.pages && !fits(def.pages)) continue;
			for (const css of asList(def.css)) document.head.append(h('link', { rel: 'stylesheet', href: new URL(css, href).href }));
			if (a.theme || def.theme) theme.use(new URL(a.theme || def.theme, href).href);
			// the addon id is its folder (the registry); a module from ?addons= names itself
			const id = a.id || def.id || href;
			// its own kit.game: the calls carry via = id, Lua grants the page's permissions AND the addon's
			const game = kit.game?.as ? kit.game.as(id) : kit.game;
			const akit = new Proxy(kit, { get: (t, k) => (k === 'game' ? game : t[k]) });
			await def.setup?.(akit, { ...page, addon: id });
			loaded.set(href, { id, href });
			out.push(id);
		} catch (e) {
			console.error(`webui kit: addon ${a.id || a.module}`, e);
		}
	}
	return out;
}
export const loadedAddons = () => [...loaded.values()];
