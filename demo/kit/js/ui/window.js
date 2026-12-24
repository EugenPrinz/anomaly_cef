// webui kit: windows and tabs.
import { h, append } from '../dom.js';
import { isSignal, effect, signal } from '../state.js';
import { define } from '../registry.js';
import * as layers from '../layers.js';
import { focusFirst } from '../focus.js';
import { bind } from './controls.js';

const openWindows = []; // the windows Esc closes, the last opened first

// Esc with no layer open: the last window that wants it closes
document.addEventListener('kit:escape', (e) => {
	for (let i = openWindows.length - 1; i >= 0; i--) {
		const w = openWindows[i];
		if (!w.isConnected) { openWindows.splice(i, 1); continue; }
		e.preventDefault();
		w.kitClose('escape');
		return;
	}
});

// window({ title, sub, icon, tools: [elements in the header], body: element(s), footer: element(s), flush (no padding),
//          closable = true, onClose(reason) (false keeps it open), esc = true, width, height, x, y, center,
//          draggable, animate, static (in the flow, not absolute), class, id })
// -> the element; el.kitBody, el.kitClose(reason), el.kitTitle (a signal)
define('window', (p = {}) => {
	const title = isSignal(p.title) ? p.title : signal(p.title ?? '');
	const head = h('header', { class: ['kit-window__head', p.draggable && 'kit-draggable'] },
		p.icon && h('span', { class: 'kit-window__icon', text: p.icon }),
		h('div', { class: 'kit-window__title', text: title }),
		p.sub != null && h('div', { class: 'kit-window__sub', text: p.sub }),
		h('div', { class: 'kit-window__tools' }, p.tools || [],
			p.closable !== false && h('button', {
				type: 'button', class: 'kit-btn kit-btn--ghost kit-btn--icon kit-close', title: 'Закрыть (Esc)', text: '✕',
				onclick: () => el.kitClose('button'),
			})));
	const body = h('div', { class: ['kit-window__body', p.flush && 'kit-window__body--flush'] });
	append(body, [p.body ?? []]);
	const el = h('section', {
		class: ['kit-window', p.static && 'kit-window--static', p.center && 'kit-window--center', p.animate && 'kit-window--animate', p.class],
		id: p.id, role: 'dialog', 'aria-label': title,
	}, p.header === false ? null : head, body, p.footer && h('footer', { class: 'kit-window__foot' }, p.footer));
	const st = el.style;
	if (p.width) st.width = typeof p.width === 'number' ? `${p.width}px` : p.width;
	if (p.height) st.height = typeof p.height === 'number' ? `${p.height}px` : p.height;
	if (p.x != null) st.left = typeof p.x === 'number' ? `${p.x}px` : p.x;
	if (p.y != null) st.top = typeof p.y === 'number' ? `${p.y}px` : p.y;

	el.kitBody = body;
	el.kitTitle = title;
	el.kitClose = (reason = 'api') => {
		if (p.onClose && p.onClose(reason) === false) return;
		el.dispatchEvent(new CustomEvent('kit:close', { detail: reason }));
		const i = openWindows.indexOf(el);
		if (i >= 0) openWindows.splice(i, 1);
		if (p.keep !== true) el.remove();
	};
	el.kitFocus = () => focusFirst(body) || focusFirst(el);
	if (p.esc !== false && p.closable !== false) openWindows.push(el);

	if (p.draggable) {
		head.addEventListener('mousedown', (e) => {
			if (e.button !== 0 || e.target.closest('button, input, select')) return;
			const r = el.getBoundingClientRect();
			const dx = e.clientX - r.left, dy = e.clientY - r.top;
			el.classList.remove('kit-window--center');
			const move = (ev) => {
				st.left = `${Math.max(0, Math.min(window.innerWidth - 60, ev.clientX - dx))}px`;
				st.top = `${Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - dy))}px`;
			};
			const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
			window.addEventListener('mousemove', move);
			window.addEventListener('mouseup', up);
			move(e);
			e.preventDefault();
		});
	}
	return el;
});

// panel({ title, body, class }) - a box with no header controls (side panels)
define('panel', (p = {}) => h('div', { class: ['kit-panel', p.class] },
	p.title != null && h('div', { class: 'kit-section-title', text: p.title }), p.body ?? []));

define('card', (p = {}) => h('div', { class: ['kit-card', p.class] },
	p.title != null && h('div', { class: 'kit-section-title', text: p.title }), p.body ?? []));

// tabs({ items: [{ id, label, icon, badge (signal|value), content: element | () => element (made on the first show) }],
//        value (signal: two-way), onChange(id), fill, pad = true (LB/RB of the gamepad switch it), hint,
//        eager = true (the other pages are made in idle time after the first paint, hidden: a switch then only shows a
//        ready page, and what they load - inventories, lists - is there already; false: each on its first show) })
// -> the element; el.kitSelect(id), el.kitValue (a signal)
define('tabs', (p = {}) => {
	const items = p.items || [];
	const value = isSignal(p.value) ? p.value : signal(p.value ?? items[0]?.id);
	const bar = h('div', { class: 'kit-tabs__bar', role: 'tablist' });
	const pages = h('div', { class: 'kit-tabs__pages' });
	const made = new Map();
	const buttons = new Map();
	for (const it of items) {
		const b = h('button', {
			type: 'button', class: 'kit-tab', role: 'tab', 'aria-selected': 'false',
			onclick: () => { value.value = it.id; },
		}, it.icon && h('span', { text: it.icon }), h('span', { text: it.label }));
		if (it.badge !== undefined) {
			const badge = h('span', { class: 'kit-tab__badge' });
			bind(it.badge, (v) => { badge.textContent = v ?? ''; badge.hidden = v == null || v === '' || v === 0; });
			b.append(badge);
		}
		buttons.set(it.id, b);
		bar.append(b);
	}
	if (p.pad !== false) bar.append(h('span', { class: 'kit-tabs__hint', text: p.hint ?? '' }));
	const el = h('div', { class: ['kit-tabs', p.fill && 'kit-tabs--fill', p.class], 'data-kit-pad': p.pad !== false ? '' : undefined }, bar, pages);
	let shown = null;
	const make = (it) => {
		if (made.has(it.id)) return made.get(it.id);
		const c = typeof it.content === 'function' ? it.content() : it.content;
		const page = h('div', { class: ['kit-tabs__page', p.pageClass], role: 'tabpanel', hidden: it.id !== value.peek() }, c ?? []);
		made.set(it.id, page);
		pages.append(page);
		return page;
	};
	// the other pages, one per idle moment (or frame), after the first paint
	if (p.eager !== false) {
		const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 500 }) : (fn) => setTimeout(fn, 50);
		const next = () => {
			const it = items.find((x) => !made.has(x.id));
			if (!it) return;
			try { make(it); } catch (e) { console.error('webui kit: tab', it.id, e); made.set(it.id, h('div')); }
			idle(next);
		};
		requestAnimationFrame(() => requestAnimationFrame(() => idle(next)));
	}
	effect(() => {
		const id = value.value;
		if (id === shown) return;
		for (const [k, b] of buttons) b.setAttribute('aria-selected', String(k === id));
		const it = items.find((x) => x.id === id);
		if (!it) return;
		make(it);
		for (const [k, pg] of made) pg.hidden = k !== id; // hidden pages do not paint
		shown = id;
		p.onChange?.(id);
	});
	el.kitValue = value;
	el.kitSelect = (id) => { value.value = id; };
	// LB/RB: the first gamepad tabs in the focus scope
	document.addEventListener('kit:tab', (e) => {
		if (!el.isConnected || p.pad === false) return;
		const scopeEl = layers.scope();
		if (!scopeEl.contains(el) || scopeEl.querySelector('.kit-tabs[data-kit-pad]') !== el) return;
		const i = items.findIndex((x) => x.id === value.peek());
		const n = items[(i + e.detail + items.length) % items.length];
		if (n) value.value = n.id;
	});
	return el;
});
