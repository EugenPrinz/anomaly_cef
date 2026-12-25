// webui kit: the entry. A page (the CSP of the game allows no inline scripts: the code is a file of its own):
//   <link rel="stylesheet" href="../../kit/kit.css">
//   <script type="module" src="shop.js"></script>
// shop.js:
//   import kit from '../../kit/js/kit.js';
//   const page = await kit.boot({ page: 'mymod.shop', mock: (msg, emit) => { ... } });
//   document.body.append(kit.ui.window({ title: 'Торговец', center: true, width: 900, height: 600, body: ... }));
// Everything is also a named export: import { ui, signal, h, toast } from '../../kit/js/kit.js'.
import { tx, lang } from './lang.js';
import * as bridgeMod from './bridge.js';
import * as state from './state.js';
import * as dom from './dom.js';
import * as registry from './registry.js';
import * as layers from './layers.js';
import * as focus from './focus.js';
import { icons3d } from './icons3d.js';
import './scroll.js';
import { theme, slots, slot, widget, hooks, loadAddons, loadedAddons } from './addons.js';
import './ui/controls.js';
import './ui/window.js';
import './ui/list.js';
import { tooltip, initTips, contextMenu, modal, confirm, prompt, amount, toast, categoryName } from './ui/overlays.js';
import { gridApi } from './ui/grid.js';
import { game } from './game.js';
import { tex } from './textures.js';
import { tutorial } from './tutorial.js';

export const VERSION = '1.0';
export const bridge = bridgeMod.bridge;
export const { signal, effect, computed, batch, store, collection, untracked, isSignal, flushSync, asList } = state;
export const { h, append, textOf, $, $$, on, clear, esc, clamp, placeAt, placeBy, glyph, fmt, gameText, gameTextPlain } = dom;
export const { ui, define, override, extend, create } = registry;
export { tutorial };
export { game, tex, layers, focus, icons3d, theme, slots, slot, widget, hooks, tooltip, contextMenu, modal, confirm, prompt, amount, toast, categoryName, gridApi };

let booted = null;

// boot({ page: 'id', theme, skin (false: flat; { part: spec }: other regions), mock(msg, emit) | false, addons = true,
//        params }) -> Promise<page>
//  - the focus (keyboard/gamepad), [data-tip] tooltips
//  - a plain browser: html.kit-preview (a backdrop) and a mock answers the messages (by default kit/js/mock.js)
//  - ?theme=pda in the address, or `theme`, picks a theme
//  - the addons of this page load (their setup runs before boot resolves), then { type: 'kit.ready', page } goes to Lua
export async function boot(opts = {}) {
	if (booted) return booted;
	const params = Object.fromEntries(new URLSearchParams(location.search));
	const page = { id: opts.page || 'page', params: { ...params, ...(opts.params || {}) }, url: location.href, inGame: bridge.inGame };
	booted = page;
	focus.init();
	initTips();
	if (!bridge.inGame) {
		document.documentElement.classList.add('kit-preview');
		if (opts.mock) bridge.mock(opts.mock);
		else if (opts.mock !== false) {
			// the pretend game (kit/js/mock.js): sample actor and inventories
			const m = await import('./mock.js');
			bridge.mock(m.mock);
			m.setToast((o) => toast(o));
			// a stand-in for the game's own question of a dangerous permission (in the game it is core/consent.html in its
			// own view: never the page's)
			m.setAsk(({ perm, fn, addon }) => modal({ title: tx('Браузер: вопрос игры', 'The browser: a question of the game'), width: 460,
				body: tx(`«${addon}» хочет право ${perm} (${fn}). В игре этот вопрос задаёт сама игра, а не страница.`, `"${addon}" asks for the right ${perm} (${fn}). In the game the game itself asks this, not the page.`),
				buttons: [{ label: tx('Запретить', 'Deny'), value: 'deny' }, { label: tx('Только сейчас', 'Only now'), value: 'once' }, { label: tx('Разрешить всегда', 'Always allow'), value: 'always', variant: 'primary' }] })
				.then((v) => v || 'deny'));
			m.start(bridge.emit);
		}
	}
	if (params.theme || opts.theme) theme.use(params.theme || opts.theme);
	// the game's own textures (the native look); a short wait so the page does not flash flat first
	if (opts.skin !== false && params.skin !== 'flat') {
		if (opts.skin && typeof opts.skin === 'object') tex.skin(opts.skin);
		// the skin of the last load at once (no wait at all); the first load ever waits a little for the engine
		const cached = tex.fromCache();
		const built = tex.init();
		if (!cached) await Promise.race([built, new Promise((r) => setTimeout(r, opts.skinWait ?? 800))]);
	}
	if (params.debug) bridge.debug(true);
	page.addons = opts.addons === false ? [] : await loadAddons(kit, page, opts.addonList || null);
	// [extend] scripts of addons (classic, deferred: they ran before the kit) queue fn(kit, page) or { addon, setup(kit,
	// page) } (then kit.game is game.as(addon): the calls carry via); later ones run at once
	const run = (x) => {
		try {
			if (typeof x === 'function') return x(kit, page);
			if (x && typeof x.setup === 'function') {
				const g = x.addon ? game.as(String(x.addon)) : game;
				x.setup(new Proxy(kit, { get: (t, k) => (k === 'game' ? g : t[k]) }), { ...page, addon: x.addon });
			}
		} catch (e) { console.error('webui kit: webuiExtend', e); }
	};
	const queue = Array.isArray(window.webuiExtend) ? window.webuiExtend : [];
	queue.forEach(run);
	queue.length = 0;
	queue.push = (...fns) => { fns.forEach(run); return 0; };
	window.webuiExtend = queue;
	// Lua may keep the view loaded while it is closed ({ type: 'kit.visible', on }): the 3D windows pause, the page hears
	// a 'kit:visible' event (detail: true / false) - a window may reset its state there
	bridge.on('kit.visible', (m) => {
		icons3d.suspend(!m.on);
		if (!m.on) tooltip.hide();
		document.documentElement.classList.toggle('kit-hidden', !m.on);
		document.dispatchEvent(new CustomEvent('kit:visible', { detail: !!m.on }));
	});
	// the lessons of this page (kit/js/tutorial.js; the page opts out with ?tutorial=off) - not awaited
	tutorial.attach(kit, page);
	bridge.send({ type: 'kit.ready', page: page.id, addons: page.addons });
	return page;
}

const kit = {
	VERSION, boot, bridge, game, tex, ui, latency: bridgeMod.latency, define, override, extend, create,
	signal, effect, computed, batch, store, collection, untracked, isSignal, flushSync, asList,
	h, append, textOf, $, $$, on, clear, esc, clamp, placeAt, placeBy, glyph, fmt, gameText, gameTextPlain,
	layers, focus, icons3d, theme, slots, slot, widget, hooks, loadedAddons,
	tooltip, contextMenu, modal, confirm, prompt, amount, toast, categoryName, grids: gridApi, GameError: bridgeMod.GameError,
	tutorial, tx, lang,
	get page() { return booted; },
};
window.kit = kit; // for DevTools and classic scripts
export default kit;
