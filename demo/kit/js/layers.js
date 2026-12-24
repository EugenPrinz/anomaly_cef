// webui kit: the layers over a page - menus, dialogs, pickers. A stack: Esc (or the gamepad B) closes the top one, a
// click outside closes a "dismissable" one, a modal one keeps the keyboard/gamepad focus inside (the focus scope).
import { h } from './dom.js';

const stack = [];
let rootEl = null;

export function root() {
	if (!rootEl || !rootEl.isConnected) {
		rootEl = h('div', { class: 'kit-layers' });
		document.body.appendChild(rootEl);
	}
	return rootEl;
}

// layer: { el, close(reason), modal?, dismiss? (click outside closes), anchor? (clicks on it do not count as outside),
//          restore? (the element to focus back) }
export function push(layer) {
	layer.restore ??= document.activeElement;
	stack.push(layer);
	return layer;
}

export function remove(layer) {
	const i = stack.indexOf(layer);
	if (i < 0) return;
	stack.splice(i, 1);
	const r = layer.restore;
	if (r && r.isConnected && typeof r.focus === 'function') r.focus({ preventScroll: true });
}

export const top = () => stack[stack.length - 1] || null;
export const count = () => stack.length;

// Esc: the top layer closes; false when there is none (then the page/window handles Esc)
export function closeTop(reason = 'escape') {
	const l = top();
	if (!l) return false;
	l.close(reason);
	return true;
}

// the element the keyboard/gamepad focus stays in: the top modal layer, else the top layer, else the document
export function scope() {
	for (let i = stack.length - 1; i >= 0; i--) {
		if (stack[i].modal || stack[i].trap) return stack[i].el;
	}
	const t = top();
	return t ? t.el : document.body;
}

if (typeof document !== 'undefined') {
	document.addEventListener('mousedown', (e) => {
		for (let i = stack.length - 1; i >= 0; i--) {
			const l = stack[i];
			if (l.el.contains(e.target) || (l.anchor && l.anchor.contains(e.target))) return;
			if (l.modal) return;
			if (l.dismiss !== false) l.close('outside');
		}
	}, true);
	window.addEventListener('blur', () => {
		for (const l of [...stack]) if (!l.modal && l.dismiss !== false) l.close('blur');
	});
}
