// webui kit: DOM helpers. h() builds elements; props that are signals (state.js) stay bound: the element changes when
// the signal does, and only that attribute/text is touched.
import { tx } from './lang.js';
import { isSignal, effect } from './state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function setProp(el, key, value) {
	if (key === 'class' || key === 'className') {
		el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : (value ?? '');
	} else if (key === 'style') {
		if (typeof value === 'string') el.style.cssText = value;
		else for (const [k, v] of Object.entries(value || {})) {
			if (k.startsWith('--')) el.style.setProperty(k, v);
			else el.style[k] = v;
		}
	} else if (key === 'dataset') {
		Object.assign(el.dataset, value);
	} else if (key === 'text') {
		el.textContent = value ?? '';
	} else if (key === 'html') {
		el.innerHTML = value ?? '';
	} else if (key === 'value' && 'value' in el) {
		if (el.value !== String(value ?? '')) el.value = value ?? '';
	} else if (key in el && !(el instanceof SVGElement) && typeof value !== 'string' && key !== 'list') {
		el[key] = value;
	} else if (value === false || value == null) {
		el.removeAttribute(key);
	} else {
		el.setAttribute(key, value === true ? '' : value);
	}
}

// h('div', { class: 'kit-card', onclick: fn, text: sig }, child, 'text', [more]) -> Element
export function h(tag, props, ...children) {
	const el = tag === 'svg' || tag === 'path' || tag === 'circle' ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
	// a picture made again (a list redrawn) is painted with the element, not a frame later: no blink
	if (tag === 'img' && !props?.decoding) el.decoding = 'sync';
	if (props) {
		for (const [key, value] of Object.entries(props)) {
			if (value === undefined) continue;
			if (key === 'ref') { value(el); continue; }
			if (key.startsWith('on') && typeof value === 'function') {
				el.addEventListener(key.slice(2).toLowerCase(), value);
				continue;
			}
			if (isSignal(value) || (typeof value === 'function' && key !== 'value' && !key.startsWith('on'))) {
				let last;
				effect(() => {
					const v = isSignal(value) ? value.value : value();
					if (v !== last) { last = v; setProp(el, key, v); }
				});
				continue;
			}
			setProp(el, key, value);
		}
	}
	append(el, children);
	return el;
}

export function append(el, children) {
	for (const c of children.flat(Infinity)) {
		if (c == null || c === false) continue;
		if (c instanceof Node) el.appendChild(c);
		else if (isSignal(c)) el.appendChild(textOf(c));
		else el.appendChild(document.createTextNode(String(c)));
	}
	return el;
}

// a text node bound to a signal (or a function of signals)
export function textOf(src, fmt = (v) => v) {
	const node = document.createTextNode('');
	effect(() => {
		const v = String(fmt(isSignal(src) ? src.value : src()) ?? '');
		if (node.data !== v) node.data = v;
	});
	return node;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function on(target, type, fn, opts) {
	target.addEventListener(type, fn, opts);
	return () => target.removeEventListener(type, fn, opts);
}

export function clear(el) {
	while (el.firstChild) el.removeChild(el.firstChild);
	return el;
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// a fixed element next to a point, kept inside the screen
export function placeAt(el, x, y, { pad = 8, flip = true } = {}) {
	const W = window.innerWidth, H = window.innerHeight;
	const r = el.getBoundingClientRect();
	let left = x, top = y;
	if (left + r.width > W - pad) left = flip ? Math.max(pad, x - r.width - 16) : W - r.width - pad;
	if (top + r.height > H - pad) top = flip ? Math.max(pad, H - r.height - pad) : H - r.height - pad;
	el.style.left = `${Math.max(pad, left)}px`;
	el.style.top = `${Math.max(pad, top)}px`;
}

// a fixed element under (or above) another element
export function placeBy(el, anchor, { pad = 8, gap = 4, matchWidth = false } = {}) {
	const a = anchor.getBoundingClientRect();
	if (matchWidth) el.style.minWidth = `${a.width}px`;
	const r = el.getBoundingClientRect();
	const H = window.innerHeight, W = window.innerWidth;
	let top = a.bottom + gap;
	if (top + r.height > H - pad && a.top - gap - r.height > pad) top = a.top - gap - r.height;
	el.style.left = `${clamp(a.left, pad, W - r.width - pad)}px`;
	el.style.top = `${clamp(top, pad, H - r.height - pad)}px`;
}

// two letters of a name: the glyph of an item without an icon
export function glyph(name) {
	const w = String(name || '?').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ');
	return ((w[0] || '?')[0] + ((w[1] || '')[0] || '')).toUpperCase();
}

// ------------------------------------------------------------------------------------------- the markup of game texts
// The strings of the game (configs\text\*.xml, item descriptions, news) carry the markup of CUIStatic:
//   %c[ui_gray_1]  the color by its name in configs\ui\color_defs.xml     %c[255,200,50,50]  a, r, g, b
//   %c[default]    back to the color of the element                       \n (two characters) or a new line: a break
// gameText(s) -> a fragment of colored spans and <br>; gameTextPlain(s) -> the text without the markup.
export const GAME_COLORS = {
	red: '#ff0000', orange: '#ff9600', green: '#00ff00', blue: '#0000ff', white: '#ffffff', black: '#000000', gray: '#808080',
	light_gray: '#737270', tut_gray: '#646464', dark_gray: '#505050', yellow: '#ffff00', d_red: '#cc0033', d_red_1: '#e6961e',
	d_purple: '#5d0074', d_orange: '#ee991a', d_cyan: '#99ffff', d_blue: '#6464ff', d_green: '#33ff66', ui_red: '#ff0000',
	ui_green: '#00ff00', ui_blue: '#0000ff', ui_white: '#ffffff', ui_black: '#000000', ui_gray: '#808080', ui_yellow: '#ffff00',
	ui_gray_1: '#aaaaaa', ui_gray_2: '#8c8c8c', ui_gray_3: '#c8c8c8', ui_lime: '#87b774', ui_1: '#ffffff', ui_2: '#ffe8d0',
	ui_3: '#808080', ui_4: '#bdbde0', ui_5: '#877b74', ui_6: '#f0d9b6', ui_7: '#ee9b17', ui_8: '#d8ba8c', ui_9: '#9696b4',
	ui_10: '#e1e1fa', ui_mm_font: '#291b10', pda_white: '#fafafa', pda_green: '#38d173', pda_yellow: '#d1d138', pda_red: '#ee1c24',
	pda_blue: '#38a6d1', edit: '#cf9b50',
};
// a few game colors are too dark for the dark windows of the kit: drawn lighter (the hue kept)
const READABLE = { d_purple: '#b05cc8', ui_mm_font: '#b89878', black: '#9a9a9a', dark_gray: '#8a8a8a', tut_gray: '#9a9a9a', blue: '#6a8cff', ui_blue: '#6a8cff' };

const MARK = /%c\[([^\]]*)\]|\\n|\r?\n/gi;
function colorOf(spec) {
	const s = spec.trim();
	if (!s || /^default$/i.test(s)) return null;
	const n = s.split(',').map((x) => Number(x.trim()));
	if (n.length === 4 && n.every((x) => Number.isFinite(x))) {
		const [a, r, g, b] = n.map((x) => clamp(Math.round(x), 0, 255));
		// a 0 alpha in the texts means "opaque" in practice (%c[0,150,150,150]): the engine ignores it there too
		return `rgba(${r}, ${g}, ${b}, ${a === 0 ? 1 : (a / 255).toFixed(3)})`;
	}
	const k = s.toLowerCase();
	return READABLE[k] || GAME_COLORS[k] || null;
}

export function gameText(s) {
	const frag = document.createDocumentFragment();
	const text = String(s ?? '');
	let color = null;
	let at = 0;
	const parts = []; // { t: text } | { br: true } with their colors
	// a line starts without the spaces the texts put after their breaks ("\n It is ...")
	const push = (t) => {
		const prev = parts[parts.length - 1];
		if (!prev || prev.br) t = t.replace(/^[ \t]+/, '');
		if (t) parts.push({ t, color });
	};
	for (const m of text.matchAll(MARK)) {
		push(text.slice(at, m.index));
		at = m.index + m[0].length;
		if (m[1] !== undefined) color = colorOf(m[1]);
		else parts.push({ br: true });
	}
	push(text.slice(at));
	// no breaks or spaces at the ends (the texts often end with "\n \n")
	const blank = (p) => p.br || !p.t.trim();
	while (parts.length && blank(parts[parts.length - 1])) parts.pop();
	while (parts.length && blank(parts[0])) parts.shift();
	for (const p of parts) {
		if (p.br) frag.append(document.createElement('br'));
		else if (p.color) { const sp = document.createElement('span'); sp.style.color = p.color; sp.textContent = p.t; frag.append(sp); }
		else frag.append(p.t);
	}
	return frag;
}

export function gameTextPlain(s) {
	return String(s ?? '').replace(/%c\[[^\]]*\]/gi, '').replace(/\\n|\r?\n/g, '\n').replace(/[ \t]*\n[\s]*$/g, '').trim();
}

// number formats of the game (Russian grouping)
export const fmt = {
	num: (n, d = 0) => Number(n ?? 0).toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }),
	money: (n) => `${Number(n ?? 0).toLocaleString('ru-RU')} RU`,
	kg: (n, d = 1) => tx(`${Number(n ?? 0).toFixed(d)} кг`, `${Number(n ?? 0).toFixed(d)} kg`),
	pct: (v) => `${Math.round((v ?? 0) * 100)}%`,
	gameText, gameTextPlain,
};
