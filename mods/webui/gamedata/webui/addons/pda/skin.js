// The PDA in the textures of the game, laid out like configs\ui\pda_16.xml and pda_tasks_16.xml.
// Units: the native windows place things in a virtual screen of 1024 x 768; here --ux = 1/1024 of the width and
// --u = 1/768 of the height (1080 CSS px tall: --u = 1.40625 px), so the numbers of the XML are used as they are.
// Pieces of texture (frame edges, corners) take --u for both sides (no stretch).
import kit, { h, bridge } from '/kit/js/kit.js';

// Lua's JSON gives an empty list as {}: every empty plain object of a message becomes [] (an empty map reads the same
// as [] - no keys, no values - so this is safe for the maps too)
export function fixEmpty(v, depth = 0) {
	if (!v || typeof v !== 'object' || depth > 32) return v;
	if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = fixEmpty(v[i], depth + 1); return v; }
	const keys = Object.keys(v);
	if (!keys.length && Object.getPrototypeOf(v) === Object.prototype) return [];
	for (const k of keys) v[k] = fixEmpty(v[k], depth + 1);
	return v;
}
// bridge.on for the messages of webui_pda.script, the lists fixed (-> the off function)
export const onPda = (type, fn) => bridge.on(type, (m) => fn(fixEmpty(m)));
// a list whatever came (an array, a map of Lua, nothing)
export const asList = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

// a step of the tutorials (kit/js/tutorial.js): safe when no lesson is loaded
export const tut = (name) => document.dispatchEvent(new CustomEvent('kit:tut', { detail: name }));

export const UX = (n) => `calc(${n} * var(--ux))`;
export const U = (n) => `calc(${n} * var(--u))`;
export const url = (id) => `url("${kit.tex.url(id)}")`;
export const fileUrl = (f) => kit.tex.file(f);

// left, top, width, height in the units of the XML
export function box(x, y, w, h_) {
	let s = `left:${UX(x)};top:${U(y)};`;
	if (w != null) s += `width:${UX(w)};`;
	if (h_ != null) s += `height:${U(h_)};`;
	return s;
}

// an element at a place of the XML: at(x, y, w, h, props, ...children)
export function at(x, y, w, h_, props = {}, ...kids) {
	const style = box(x, y, w, h_) + (props.style || '');
	return h('div', { ...props, class: 'pda-at ' + (props.class || ''), style }, ...kids);
}

const reg = (id) => kit.tex.region(id) || { w: 0, h: 0 };

// one region as a stretched picture
export function pic(id, props = {}) {
	return h('div', { ...props, class: 'pda-pic ' + (props.class || ''), style: `background-image:${url(id)};` + (props.style || '') });
}

// CUIFrameWindow: 9 regions _lt _t _rt _l _back _r _lb _b _rb; corners at their size, the rest stretched
export function frame9(id, props = {}, scale = 1) {
	const lt = reg(id + '_lt'), rb = reg(id + '_rb');
	const style = `grid-template-columns:${U(lt.w * scale)} 1fr ${U(rb.w * scale)};grid-template-rows:${U(lt.h * scale)} 1fr ${U(rb.h * scale)};`;
	const el = h('div', { ...props, class: 'pda-f9 ' + (props.class || ''), style: style + (props.style || '') });
	for (const p of ['lt', 't', 'rt', 'l', 'back', 'r', 'lb', 'b', 'rb']) el.append(h('i', { style: `background-image:${url(id + '_' + p)}` }));
	return el;
}

// CUIFrameLineWnd: _b, _back, _e in a row (vertical: in a column); the ends at their size
export function line(id, props = {}, vertical = false) {
	const b = reg(id + '_b'), e = reg(id + '_e');
	const el = h('div', { ...props, class: `pda-line ${vertical ? 'pda-line--v' : ''} ` + (props.class || ''), style: props.style || '' });
	const size = (r) => (vertical ? `height:${U(r.h)}` : `width:${U(r.w)}`);
	el.append(h('i', { style: `${size(b)};background-image:${url(id + '_b')}` }),
		h('i', { class: 'pda-line-mid', style: `background-image:${url(id + '_back')}` }),
		h('i', { style: `${size(e)};background-image:${url(id + '_e')}` }));
	return el;
}

// CUI3tButton: a region per state <id>_e/_h/_t/_d; .on = pressed/selected
export function btn(id, props = {}, ...kids) {
	const vars = ['e', 'h', 't', 'd'].map((s) => `--b-${s}:${url(id + '_' + s)}`).join(';');
	return h('button', { type: 'button', ...props, class: 'pda-btn ' + (props.class || ''), style: vars + ';' + (props.style || '') }, ...kids);
}

// a picture of a map spot: a region (or a rect of a texture file) tinted like the game does (vertex color x texture);
// made once per spec on a canvas -> a data URL
const tinted = new Map();
function loadImg(src) {
	return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
export function spotPicture(spec) {
	if (!spec || !spec.tex) return Promise.resolve(null);
	const key = JSON.stringify([spec.tex, spec.rect, spec.color]);
	if (tinted.has(key)) return tinted.get(key);
	const p = (async () => {
		const isFile = !!spec.rect || /[\\/]/.test(spec.tex);
		const img = await loadImg(isFile ? fileUrl(spec.tex) : kit.tex.url(spec.tex));
		const [sx, sy, sw, sh] = spec.rect || [0, 0, img.naturalWidth, img.naturalHeight];
		const c = spec.color;
		if (!spec.rect && (!c || (c[0] === 255 && c[1] === 255 && c[2] === 255 && c[3] === 255))) return img.src;
		const cv = document.createElement('canvas');
		cv.width = Math.max(1, sw); cv.height = Math.max(1, sh);
		const g = cv.getContext('2d');
		g.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
		if (c && !(c[0] === 255 && c[1] === 255 && c[2] === 255 && c[3] === 255)) {
			const d = g.getImageData(0, 0, cv.width, cv.height);
			const a = d.data, r = c[0] / 255, gg = c[1] / 255, b = c[2] / 255, al = (c[3] ?? 255) / 255;
			for (let i = 0; i < a.length; i += 4) { a[i] *= r; a[i + 1] *= gg; a[i + 2] *= b; a[i + 3] *= al; }
			g.putImageData(d, 0, 0);
		}
		return cv.toDataURL();
	})().catch(() => null);
	tinted.set(key, p);
	return p;
}
