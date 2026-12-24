// webui kit: keyboard and gamepad focus.
//  - arrows move the focus to the nearest focusable element in that direction (spatial navigation), inside the
//    focus scope (the top modal layer, else the page); components that use arrows themselves (lists, grids, sliders,
//    text inputs) handle them first and call e.preventDefault() when they did
//  - Enter/Space press the focused element; Esc closes the top layer, else fires 'kit:escape' on the document
//  - a gamepad: the D-pad/left stick are arrows, A Enter, B Esc, X the context menu of the focused element, Y 'kit:pad-y',
//    LB/RB 'kit:tab' (detail -1/+1: the tabs switch), LT/RT 'kit:page' (-1/+1), Start 'kit:start'
//    read from navigator.getGamepads(), or sent by the game: { type: 'kit.pad', button: 'a'|'b'|'x'|'y'|'up'|... }
//  - body.kit-kbd while the keyboard/gamepad is in use (the focus ring shows), off at the first mouse move
import * as layers from './layers.js';
import * as bridge from './bridge.js';

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled):not([type=hidden]), select:not(:disabled), ' +
	'textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

let started = false;

export function focusables(root = layers.scope()) {
	return [...root.querySelectorAll(FOCUSABLE)].filter((el) => {
		if (el.closest('[inert], [hidden], .kit-nonav')) return false;
		const r = el.getBoundingClientRect();
		return r.width > 0 && r.height > 0;
	});
}

function kbd(on) {
	document.body.classList.toggle('kit-kbd', on);
}

// the nearest element from `from` in a direction: dx/dy in -1, 0, 1
export function move(dx, dy, from = document.activeElement) {
	const scopeEl = layers.scope();
	const list = focusables(scopeEl);
	if (!list.length) return false;
	if (!from || from === document.body || !scopeEl.contains(from)) {
		list[0].focus();
		return true;
	}
	const a = from.getBoundingClientRect();
	const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
	let best = null, bestScore = Infinity;
	for (const el of list) {
		if (el === from || el.contains(from)) continue;
		const b = el.getBoundingClientRect();
		const bx = b.left + b.width / 2, by = b.top + b.height / 2;
		// the edge distance along the direction, the center offset across it
		let along, across;
		if (dx) {
			along = dx > 0 ? b.left - a.right : a.left - b.right;
			if (dx > 0 ? bx <= ax : bx >= ax) continue;
			across = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) ? Math.abs(by - ay) : 0;
		} else {
			along = dy > 0 ? b.top - a.bottom : a.top - b.bottom;
			if (dy > 0 ? by <= ay : by >= ay) continue;
			across = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right)) ? Math.abs(bx - ax) : 0;
		}
		const score = Math.max(0, along) + across * 2.5;
		if (score < bestScore) { bestScore = score; best = el; }
	}
	if (!best) return false;
	best.focus();
	best.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
	return true;
}

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function isTextField(el) {
	return el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes(el.type)) || el.isContentEditable);
}

function onKeyDown(e) {
	if (e.key === 'Tab' || ARROWS[e.key] || e.key === 'Enter' || e.key === ' ') kbd(true);
	if (e.key === 'Escape') {
		if (layers.closeTop('escape')) { e.preventDefault(); e.stopPropagation(); return; }
		document.dispatchEvent(new CustomEvent('kit:escape', { cancelable: true }));
		return;
	}
	if (e.defaultPrevented) return;
	const el = document.activeElement;
	if (e.key === 'Tab') {
		// keep Tab inside a modal layer
		const scopeEl = layers.scope();
		if (scopeEl !== document.body) {
			const list = focusables(scopeEl);
			if (!list.length) return;
			const i = list.indexOf(el);
			const next = list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length];
			next.focus();
			e.preventDefault();
		}
		return;
	}
	const dir = ARROWS[e.key];
	if (dir) {
		if (e.kitPad) return; // a gamepad press: press() moves after the components had their say
		if (isTextField(el) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || el.tagName === 'TEXTAREA')) return;
		if (el && el.type === 'range' && dir[0]) return;
		if (el && el.closest?.('[data-kit-arrows]')) return; // the element moves by arrows itself
		if (move(dir[0], dir[1])) e.preventDefault();
		return;
	}
	if ((e.key === 'Enter' || e.key === ' ') && el && el !== document.body) {
		// elements that are not buttons but act like them
		if (el.matches('[data-kit-press]') || (el.getAttribute('role') === 'button' && el.tagName !== 'BUTTON')) {
			el.click();
			e.preventDefault();
		}
	}
	if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
		openContext(el);
		e.preventDefault();
	}
}

// the context menu of the focused element: a contextmenu event at its middle
export function openContext(el = document.activeElement) {
	if (!el || el === document.body) return;
	const r = (el.kitCursorRect?.() || el.getBoundingClientRect());
	el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
}

// a gamepad button (from the Gamepad API or the game)
export function press(button) {
	kbd(true);
	const key = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', a: 'Enter', b: 'Escape' }[button];
	if (key) {
		const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body;
		const dir = ARROWS[key];
		// a slider takes left/right as its value
		if (dir && dir[0] && target.type === 'range') {
			if (dir[0] > 0) target.stepUp(); else target.stepDown();
			target.dispatchEvent(new Event('input', { bubbles: true }));
			target.dispatchEvent(new Event('change', { bubbles: true }));
			return;
		}
		const ev = new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true });
		if (dir) ev.kitPad = true;
		const sent = target.dispatchEvent(ev);
		if (dir) {
			if (!ev.defaultPrevented) move(dir[0], dir[1]);
			return;
		}
		// synthetic Enter does not click buttons: do it
		if (sent && key === 'Enter' && target !== document.body && typeof target.click === 'function' && !target.matches('[data-kit-arrows]')) target.click();
		if (!target.isConnected || target === document.body) { if (!document.activeElement || document.activeElement === document.body) move(0, 1); }
		return;
	}
	if (button === 'x') return openContext();
	const map = { lb: ['kit:tab', -1], rb: ['kit:tab', 1], lt: ['kit:page', -1], rt: ['kit:page', 1], y: ['kit:pad-y', 0], start: ['kit:start', 0], back: ['kit:back', 0] };
	const ev = map[button];
	if (ev) (document.activeElement || document).dispatchEvent(new CustomEvent(ev[0], { bubbles: true, detail: ev[1] }));
}

// the Gamepad API: polled while a pad is connected
const PAD_BUTTONS = { 0: 'a', 1: 'b', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 8: 'back', 9: 'start', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const REPEAT_DELAY = 380, REPEAT_EVERY = 110;
const held = new Map(); // button -> { next }
let polling = false;

function pollPads(now) {
	const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
	if (!pads.length) { polling = false; return; }
	const down = new Set();
	for (const p of pads) {
		p.buttons.forEach((b, i) => { if (b.pressed && PAD_BUTTONS[i]) down.add(PAD_BUTTONS[i]); });
		const [x = 0, y = 0] = p.axes;
		if (x < -0.6) down.add('left'); else if (x > 0.6) down.add('right');
		if (y < -0.6) down.add('up'); else if (y > 0.6) down.add('down');
	}
	for (const b of down) {
		const h = held.get(b);
		if (!h) { held.set(b, { next: now + REPEAT_DELAY }); press(b); }
		else if (['up', 'down', 'left', 'right'].includes(b) && now >= h.next) { h.next = now + REPEAT_EVERY; press(b); }
	}
	for (const b of [...held.keys()]) if (!down.has(b)) held.delete(b);
	requestAnimationFrame(pollPads);
}

function startPads() {
	if (polling) return;
	polling = true;
	requestAnimationFrame(pollPads);
}

// the kit calls it once (kit.js); pages need not
export function init() {
	if (started) return;
	started = true;
	window.addEventListener('keydown', onKeyDown);
	window.addEventListener('mousemove', () => { if (document.body.classList.contains('kit-kbd')) kbd(false); }, { passive: true });
	window.addEventListener('mousedown', () => kbd(false), { passive: true });
	window.addEventListener('gamepadconnected', startPads);
	if (navigator.getGamepads && [...navigator.getGamepads()].some(Boolean)) startPads();
	bridge.on('kit.pad', (m) => press(String(m.button || '').toLowerCase()));
}

// focus the first focusable element in root (a window that opened)
export function focusFirst(root) {
	const el = root.querySelector('[autofocus]') || focusables(root)[0];
	if (el) el.focus({ preventScroll: true });
	return el;
}
