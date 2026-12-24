// webui kit: the game's own textures as the look of the kit (no new art).
//
// The engine serves:
//   /tex-regions.json            the named regions of the UI atlases (configs\ui\textures_descr\*.xml):
//                                { regions: { id: { file, x, y, w, h } } } (a flat { id: {...} } works too)
//   /tex/<file>.png              a game texture as PNG (file as in the descr: ui/ui_common)
//   /tex-region/<id>.png         one region cut out
//   /icon/<section>.png          the inventory icon of an item section
//
// tex.init() reads the regions and builds the SKIN: each part of the kit (window, button, tab, ...) gets CSS
// variables --kit-skin-<part>[-<state>] (an image), --kit-skin-<part>-slice / -w (its border-image slices) and the
// class html.kit-tex-<part>; css/skin.css styles the components with them. A part whose regions are missing keeps the
// flat look of tokens.css, so a page renders with or without the engine's textures (a plain browser: flat).
// Frames of 9 regions (_lt _t _rt _l _back _r _lb _b _rb) and of 3 (_b _back _e) are drawn once into one image on a
// canvas: border-image then stretches the edges and tiles the middle like the native CUIFrameWindow.
//
//   tex.ready                     Promise<boolean>: the regions came
//   tex.fromCache()               put the skin of the last load on the page now (localStorage) -> applied
//   tex.region(id)                { file, x, y, w, h } | null
//   tex.url(id)                   '/tex-region/<id>.png'      tex.file(file) -> '/tex/<file>.png'
//   tex.icon(section)             '/icon/<section>.png'
//   tex.css(id)                   a style object: the region as a background (stretched)
//   tex.skin({ part: spec|null }) change the skin before tex.init() (a theme, an addon): spec as SKIN below
//   <div data-tex="ui_inGame2_message_box"></div>   any element: the region as its background (after init)
import * as bridge from './bridge.js';

// the parts of the kit and the native regions they wear (found in configs\ui\*.xml of the native windows):
//   frame: 9 regions; frame3: 3 regions in a row; image: one region; states: 'ehtd' -> image with {s} = e|h|t|d
//   (enabled, highlighted, touched, disabled - the X-Ray button states); slice: border-image slices t r b l (px of
//   the region); scale: the drawn border width relative to the slices; width: the drawn widths (px) instead
export const SKIN = {
	window: { frame: 'ui_inGame2_demo_player_info_window' },     // demo/info windows of the game
	panel: { frame: 'ui_icons_PDA_dialog_frame' },               // PDA dialog boxes
	list: { frame: 'ui_inGame2_listbox' },                       // list boxes (options, servers)
	slot: { frame: 'ui_cb_listbox' },                            // combo list: the empty equipment slots
	tooltip: { frame: 'ui_icons_PDA_tooltips', scale: 0.5 },     // PDA tooltips
	menu: { frame: 'ui_icons_PDA_tooltips', scale: 0.5 },
	dialog: { image: 'ui_inGame2_message_box', slice: [26, 26, 26, 26] },  // message_box.xml
	input: { frame3: 'ui_inGame2_edit_box_1' },                  // message_box.xml edit boxes
	btn: { image: 'ui_button_ordinary_{s}', states: 'ehtd', slice: [0, 8, 0, 8] },          // message_box.xml buttons
	'btn-primary': { image: 'ui_inGame2_Mp_bigbuttone_{s}', states: 'ehtd', slice: [0, 22, 0, 22], scale: 0.75 },
	// options tabs; the bottom 12 px of the selected one are the clips that join it to the native panel below: cut off
	// (slice them away, draw them 0 px high), else they hang under the label as stray marks
	tab: { image: 'ui_button_tablist_{s}', states: 'ehtd', slice: [0, 12, 12, 12], width: [0, 12, 0, 12] },
	check: { image: 'ui_checker_{s}', states: 'ehtd' },          // options check boxes
	knob: { image: 'ui_cb_button_{s}', states: 'eh' },           // combo box button
	'scroll-thumb': { image: 'ui_scroll_box_back' },             // scroll_bar.xml
	'scroll-track': { image: 'ui_scroll_back_back' },
	bar: { image: 'ui_inGame2_inventory_status_bar' },           // inventory condition bars (a mask: segments)
	'bar-thick': { image: 'ui_inGame2_inventory_progress_bar' },
	'cell-hover': { image: 'ui_button_inv_h' },                  // inventory cell highlight (ui_grid)
	'cell-active': { image: 'ui_button_inv_t' },
	count: { image: 'ui_item_count_back' },                      // utils.xml: the back of a stack count
};

let regions = new Map();   // the ids in lower case: the engine matches them case-insensitively too
const rget = (id) => regions.get(String(id).toLowerCase());
const rhas = (id) => regions.has(String(id).toLowerCase());
let readyResolve;
const skin = { ...SKIN };
export const tex = {
	ready: new Promise((r) => { readyResolve = r; }),
	available: false,
	icons: bridge.inGame, // the engine serves icons; a browser only when the regions came (a preview server)
	region: (id) => rget(id) || null,
	url: (id) => `/tex-region/${encodeURIComponent(id)}.png`,
	file: (f) => `/tex/${String(f).replace(/\\/g, '/').replace(/\.(dds|png)$/i, '')}.png`,
	icon: (sec) => `/icon/${encodeURIComponent(sec)}.png`,
	css(id) {
		return rhas(id) ? { backgroundImage: `url("${tex.url(id)}")`, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' } : {};
	},
	skin(parts) { Object.assign(skin, parts); },
	// the skin of the last load, at once (true: applied); boot calls it before init()
	fromCache,
	parts: () => ({ ...skin }),
	init,
};

function loadImage(url) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error(`no ${url}`));
		img.src = url;
	});
}

// 9 (or 3) regions -> one image: corners at their size, edges and middle at the size of the middle region
async function compose(base, names) {
	const parts = {};
	for (const n of names) {
		if (!rhas(`${base}_${n}`)) return null;
		parts[n] = rget(`${base}_${n}`);
	}
	const imgs = {};
	await Promise.all(names.map(async (n) => { imgs[n] = await loadImage(tex.url(`${base}_${n}`)); }));
	const c = document.createElement('canvas');
	const ctx = c.getContext('2d');
	if (names.length === 3) {
		const L = parts.b.w, M = parts.back.w, R = parts.e.w, H = parts.back.h;
		c.width = L + M + R; c.height = H;
		ctx.drawImage(imgs.b, 0, 0, L, H); ctx.drawImage(imgs.back, L, 0, M, H); ctx.drawImage(imgs.e, L + M, 0, R, H);
		return { url: c.toDataURL('image/png'), slice: [0, R, 0, L] };
	}
	const L = parts.lt.w, T = parts.lt.h, R = parts.rt.w, B = parts.lb.h, M = parts.back.w, N = parts.back.h;
	c.width = L + M + R; c.height = T + N + B;
	const put = (n, x, y, w, h) => ctx.drawImage(imgs[n], x, y, w, h);
	put('lt', 0, 0, L, T); put('t', L, 0, M, T); put('rt', L + M, 0, R, T);
	put('l', 0, T, L, N); put('back', L, T, M, N); put('r', L + M, T, R, N);
	put('lb', 0, T + N, L, B); put('b', L, T + N, M, B); put('rb', L + M, T + N, R, B);
	// a data URL (not a blob URL): it goes into the cache of the skin and works on the next load too
	return { url: c.toDataURL('image/png'), slice: [T, R, B, L] };
}

// ------------------------------------------------------------------------ the cache of the skin (an instant first paint)
// The skin of the last load (its CSS variables and classes) is kept in localStorage and put on <html> at once on the
// next load: the page paints in the native look in its first frame, without waiting for the regions and the atlases;
// init() then builds it again from the engine and refreshes the cache (a mod that changed an atlas shows on the next
// opening). Without storage (a private profile) the page waits as before.
const CACHE = 'kit.skin.v2';
let fromCacheOk = false;
const built = { vars: {}, classes: [] };
function fromCache() {
	if (fromCacheOk) return true;
	let c = null;
	try { c = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { c = null; }
	if (!c || !c.vars || !Array.isArray(c.classes) || JSON.stringify(c.skin) !== JSON.stringify(skinKey())) return false;
	const html = document.documentElement;
	for (const [k, val] of Object.entries(c.vars)) html.style.setProperty(k, val);
	html.classList.add(...c.classes, 'kit-tex');
	tex.icons = true;
	fromCacheOk = true;
	return true;
}
// what the cache was built for: the parts and their regions (a theme or an addon that changes the skin invalidates it)
const skinKey = () => Object.entries(skin).map(([k, v]) => [k, v && (v.frame || v.frame3 || v.image), v && (v.slice || v.width) ? [v.slice, v.width] : null]);
function saveCache() {
	try { localStorage.setItem(CACHE, JSON.stringify({ skin: skinKey(), vars: built.vars, classes: built.classes })); } catch { /* full or none */ }
}

async function applyPart(part, spec, root) {
	const v = (k, val) => { root.style.setProperty(`--kit-skin-${part}${k}`, val); built.vars[`--kit-skin-${part}${k}`] = val; };
	const sliceVars = (slice, scale = 1) => {
		v('-slice', slice.join(' '));
		v('-w', (spec.width || slice.map((x) => x * scale)).map((x) => `${Math.round(x)}px`).join(' '));
	};
	if (spec.frame || spec.frame3) {
		const r = await compose(spec.frame || spec.frame3, spec.frame ? ['lt', 't', 'rt', 'l', 'back', 'r', 'lb', 'b', 'rb'] : ['b', 'back', 'e']);
		if (!r) return false;
		v('', `url("${r.url}")`);
		sliceVars(r.slice, spec.scale);
		return true;
	}
	if (spec.image) {
		const states = spec.states ? spec.states.split('') : [null];
		let ok = false;
		for (const s of states) {
			const id = s ? spec.image.replace('{s}', s) : spec.image;
			if (!rhas(id)) continue;
			// loaded now: a dialog or a hovered button shows at once, not a frame later
			try { await loadImage(tex.url(id)); } catch { continue; }
			v(s ? `-${s}` : '', `url("${tex.url(id)}")`);
			if (s === 'e' || !s) {
				const r = rget(id);
				v('-size', `${r.w}px ${r.h}px`);
			}
			ok = true;
		}
		if (ok && spec.slice) sliceVars(spec.slice, spec.scale);
		return ok;
	}
	return false;
}

// [data-tex] elements: the region as their background
function applyDataTex(root = document) {
	for (const el of root.querySelectorAll('[data-tex]')) Object.assign(el.style, tex.css(el.dataset.tex));
}

let started = null;
async function init({ timeout = 3000 } = {}) {
	if (started) return started;
	started = (async () => {
		let data = null;
		try {
			const ctl = new AbortController();
			const t = setTimeout(() => ctl.abort(), timeout);
			const r = await fetch(new URL('../../tex-regions.json', import.meta.url), { signal: ctl.signal });
			clearTimeout(t);
			if (r.ok) data = await r.json();
		} catch { /* no engine textures: the flat look */ }
		const map = data && (data.regions || data);
		if (!map || typeof map !== 'object') { readyResolve(fromCacheOk); return fromCacheOk; }
		regions = new Map(Object.entries(map).filter(([, x]) => x && typeof x === 'object' && x.w > 0 && x.h > 0).map(([k, x]) => [k.toLowerCase(), x]));
		tex.available = regions.size > 0;
		tex.icons = tex.icons || tex.available;
		const html = document.documentElement;
		await Promise.all(Object.entries(skin).map(async ([part, spec]) => {
			if (!spec) return;
			try {
				if (await applyPart(part, spec, html)) { html.classList.add(`kit-tex-${part}`); built.classes.push(`kit-tex-${part}`); }
				else html.classList.remove(`kit-tex-${part}`);
			} catch (e) { console.warn(`webui kit: skin ${part}:`, e.message); }
		}));
		html.classList.toggle('kit-tex', tex.available);
		if (tex.available) saveCache();
		applyDataTex();
		readyResolve(tex.available);
		return tex.available;
	})();
	return started;
}

export default tex;
