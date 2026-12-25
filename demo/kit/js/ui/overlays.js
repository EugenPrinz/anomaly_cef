// webui kit: the tooltip, the context menu, dialogs and toasts. All of them live in the layers (layers.js) over the
// page, are small and opaque (they cover the 3D models under the page, so the game must not draw a model there: the
// item grid stops reporting a model's window while a layer covers it - see icons3d.js).
import { tx } from '../lang.js';
import { h, placeAt, placeBy, fmt, gameText } from '../dom.js';
import { define, create } from '../registry.js';
import * as layers from '../layers.js';
import { focusFirst } from '../focus.js';
import { signal } from '../state.js';

// ---------------------------------------------------------------------------------------------------------- tooltip
let tipEl = null;
let tipTimer = 0;
let tipFor = null;

// tooltip.show(content (string | element), x, y) or tooltip.show(content, anchorElement)
function showTip(content, x, y) {
	clearTimeout(tipTimer);
	if (!tipEl) tipEl = h('div', { class: 'kit-tip', role: 'tooltip' });
	if (!tipEl.isConnected) layers.root().append(tipEl);
	if (typeof content === 'string') tipEl.textContent = content;
	else tipEl.replaceChildren(content);
	tipEl.hidden = false;
	if (x instanceof Element) placeBy(tipEl, x, { gap: 6 });
	else placeAt(tipEl, x + 18, y + 20);
}
function hideTip() {
	clearTimeout(tipTimer);
	tipFor = null;
	if (tipEl) tipEl.hidden = true;
}
function moveTip(x, y) { if (tipEl && !tipEl.hidden) placeAt(tipEl, x + 18, y + 20); }

// tooltips for the elements under root that match selector: fn(target) -> content | null. Mouse and keyboard focus.
function attachTip(root, selector, fn, { delay = 200, follow = true } = {}) {
	const at = (target, x, y) => {
		if (target === tipFor) { if (follow && x != null) moveTip(x, y); return; }
		hideTip();
		tipFor = target;
		tipTimer = setTimeout(() => {
			if (tipFor !== target || !target.isConnected) return;
			const c = fn(target);
			if (c == null || c === '') return;
			showTip(c, x == null ? target : x, y);
		}, delay);
	};
	const offs = [];
	const add = (t, f, o) => { root.addEventListener(t, f, o); offs.push(() => root.removeEventListener(t, f, o)); };
	add('mousemove', (e) => {
		const t = e.target.closest(selector);
		if (t && root.contains(t) && !layers.top()) at(t, e.clientX, e.clientY);
		else if (tipFor && (!t || !root.contains(t))) hideTip();
	});
	add('mouseleave', hideTip);
	add('mousedown', hideTip);
	add('focusin', (e) => {
		const t = e.target.closest?.(selector);
		if (t && document.body.classList.contains('kit-kbd')) at(t);
	});
	add('focusout', hideTip);
	add('scroll', hideTip, true);
	return () => offs.forEach((f) => f());
}

export const tooltip = { show: showTip, hide: hideTip, move: moveTip, attach: attachTip };

// [data-tip="text"] anywhere: a plain tooltip
export function initTips() {
	attachTip(document.body, '[data-tip]', (t) => t.dataset.tip, { delay: 350 });
}

// the tooltip of an item (the grid and the lists use it; an addon may override('itemTooltip', ...))
const CAT = { weapon: tx('Оружие', 'Weapon'), ammo: tx('Патроны', 'Ammo'), outfit: tx('Снаряжение', 'Gear'), artefact: tx('Артефакт', 'Artefact'), consumable: tx('Расходник', 'Consumable'), device: tx('Устройство', 'Device'), quest: tx('Квестовый', 'Quest item'), misc: tx('Разное', 'Misc') };
export const categoryName = (c) => CAT[c] || '';
define('itemTooltip', (it = {}) => {
	const rows = [
		it.w && [tx('Размер', 'Size'), `${it.w}×${it.h}`],
		it.weight != null && [tx('Вес', 'Weight'), fmt.kg(it.weight, 2)],
		it.cost != null && [tx('Цена', 'Price'), fmt.money(it.cost)],
		it.count != null && [it.cat === 'ammo' ? tx('Патронов', 'Rounds') : tx('Количество', 'Count'), it.count],
		it.uses != null && [tx('Использований', 'Uses'), it.uses],
		it.mag && [tx('Магазин', 'Magazine'), `${it.mag.n} / ${it.mag.max}`],
		it.cond != null && [tx('Состояние', 'Condition'), `${Math.round(it.cond * 100)}%`],
		it.upgrades?.length && [tx('Улучшений', 'Upgrades'), it.upgrades.length],
	].filter(Boolean);
	const el = h('div', { class: `kit-tip-item kit-cat-${it.cat || 'misc'}` },
		h('div', { class: 'kit-tip__title', text: it.name ?? it.sec ?? '?' }),
		h('div', { class: 'kit-tip__sub', text: categoryName(it.cat) }),
		create('kv', { rows }));
	if (it.cond != null) el.append(h('div', { style: 'margin-top:8px' }, create('progress', { value: it.cond, auto: true })));
	// the description as the game wrote it: %c[color] and \n of the game texts (dom.js gameText)
	if (it.desc) el.append(h('div', { class: 'kit-muted kit-tip__desc' }, gameText(it.desc)));
	return el;
});

// ------------------------------------------------------------------------------------------------------ context menu
// contextMenu({ items: [{ id, label, icon, hotkey, disabled, danger, checked, onSelect() } | '-'], x, y | anchor, title })
// -> Promise<id | null>. Arrows, Enter, Esc, the gamepad A/B work; the first enabled item takes the focus.
export function contextMenu({ items = [], x = 0, y = 0, anchor = null, title = null } = {}) {
	hideTip();
	return new Promise((resolve) => {
		const el = h('div', { class: 'kit-menu', role: 'menu' });
		if (title) el.append(h('div', { class: 'kit-menu__title', text: title }));
		let layer = null;
		const done = (id) => {
			if (!layer) return;
			el.remove();
			layers.remove(layer);
			layer = null;
			resolve(id);
		};
		for (const it of items) {
			if (!it) continue;
			if (it === '-') { el.append(h('div', { class: 'kit-menu__sep' })); continue; }
			el.append(h('button', {
				type: 'button', role: 'menuitem',
				class: ['kit-menu__item', it.danger && 'kit-menu__item--danger'],
				disabled: !!it.disabled,
				'aria-checked': it.checked != null ? String(!!it.checked) : undefined,
				onclick: () => { done(it.id ?? it.label); it.onSelect?.(); },
			},
			h('span', { class: 'kit-menu__icon', text: it.checked ? '✓' : it.icon ?? '' }),
			h('span', { text: it.label }),
			it.hotkey && h('kbd', { text: it.hotkey })));
		}
		el.addEventListener('mousedown', (e) => e.stopPropagation());
		el.addEventListener('contextmenu', (e) => e.preventDefault());
		layers.root().append(el);
		if (anchor) placeBy(el, anchor); else placeAt(el, x + 2, y + 2);
		layer = layers.push({ el, anchor, close: () => done(null), trap: true });
		const first = el.querySelector('.kit-menu__item:not(:disabled)');
		if (first) first.focus({ preventScroll: true });
	});
}

// the context menus of the elements under root that match selector: fn(target, event) -> { title, items } | null.
// The right button (contextmenu, or its mouseup: an off-screen browser may give no contextmenu event), the menu key,
// Shift+F10 and the gamepad X open it.
let menuOpenedAt = 0;
contextMenu.bind = (root, selector, fn) => {
	const open = (e) => {
		const t = e.target.closest(selector);
		if (!t || !root.contains(t)) return;
		e.preventDefault();
		if (performance.now() - menuOpenedAt < 150) return;
		const spec = fn(t, e);
		if (!spec) return;
		menuOpenedAt = performance.now();
		contextMenu({ ...spec, x: e.clientX, y: e.clientY });
	};
	root.addEventListener('contextmenu', open);
	root.addEventListener('mouseup', (e) => { if (e.button === 2 && !layers.top()) open(e); });
};

// ------------------------------------------------------------------------------------------------------------ dialogs
// modal({ title, body: string | element, buttons: [{ label, value, variant, hotkey }], danger, closable = true, width })
// -> Promise<value> (Esc / outside: null). The focus stays inside; the first primary button takes it.
export function modal({ title = '', body = '', buttons = [{ label: 'OK', value: true, variant: 'primary' }], danger = false, closable = true, width = null, onOpen = null } = {}) {
	hideTip();
	return new Promise((resolve) => {
		const scrim = h('div', { class: 'kit-scrim' });
		const foot = h('div', { class: 'kit-dialog__foot' });
		const box = h('div', { class: ['kit-dialog', danger && 'kit-dialog--danger'], role: 'dialog', 'aria-modal': 'true' },
			h('div', { class: 'kit-dialog__in' },
				title && h('div', { class: 'kit-dialog__head', text: title }),
				h('div', { class: 'kit-dialog__body' }, typeof body === 'string' ? h('div', { text: body }) : body),
				foot));
		if (width) box.style.width = typeof width === 'number' ? `${width}px` : width;
		let layer = null;
		const done = (v) => {
			if (!layer) return;
			scrim.remove();
			box.remove();
			layers.remove(layer);
			layer = null;
			resolve(v);
		};
		for (const b of buttons) foot.append(create('button', { label: b.label, variant: b.variant, hotkey: b.hotkey, onClick: () => done(typeof b.value === 'function' ? b.value() : b.value) }));
		if (closable) scrim.addEventListener('mousedown', () => done(null));
		layers.root().append(scrim, box);
		layer = layers.push({ el: box, modal: true, close: () => { if (closable) done(null); } });
		box.kitDone = done;
		onOpen?.(box, done);
		const primary = foot.querySelector('.kit-btn--primary, .kit-btn--danger');
		if (!box.querySelector('[autofocus]') && primary) primary.focus(); else focusFirst(box);
	});
}

// confirm('Выбросить?', { title, ok, cancel, danger }) -> Promise<bool>
export function confirm(text, { title = tx('Подтверждение', 'Confirm'), ok = tx('Да', 'Yes'), cancel = tx('Отмена', 'Cancel'), danger = false } = {}) {
	return modal({ title, body: text, danger, buttons: [{ label: cancel, value: false }, { label: ok, value: true, variant: danger ? 'danger' : 'primary' }] })
		.then((v) => v === true);
}

// prompt('Название', { value, placeholder }) -> Promise<string | null>
export function prompt(text, { title = '', value = '', placeholder = '', ok = 'OK', cancel = tx('Отмена', 'Cancel') } = {}) {
	const v = signal(value);
	let input;
	const body = h('div', { class: 'kit-col' }, h('div', { text }), input = create('input', { value: v, placeholder }));
	return modal({
		title, body, buttons: [{ label: cancel, value: null }, { label: ok, value: () => v.peek(), variant: 'primary' }],
		onOpen: (box, done) => {
			const field = input.tagName === 'INPUT' ? input : input.querySelector('input');
			field.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(v.peek()); });
			setTimeout(() => { field.focus(); field.select(); }, 0);
		},
	});
}

// amount({ title, text, max, value, min = 1 }) -> Promise<number | null>: how many of a stack (move, drop, sell)
export function amount({ title = tx('Количество', 'Count'), text = '', max = 1, min = 1, value = max } = {}) {
	const v = signal(value);
	const body = h('div', { class: 'kit-col' }, text && h('div', { class: 'kit-muted', text }),
		create('slider', { min, max, value: v, format: (n) => `${n} / ${max}` }));
	return modal({
		title, body, buttons: [{ label: tx('Отмена', 'Cancel'), value: null }, { label: tx('Все', 'All'), value: () => max }, { label: 'OK', value: () => v.peek(), variant: 'primary' }],
		onOpen: (box) => setTimeout(() => box.querySelector('input[type=range]')?.focus(), 0),
	});
}

// ------------------------------------------------------------------------------------------------------------- toasts
let toastBox = null;
const MAX_TOASTS = 5;

// toast('Текст') / toast({ title, text, kind: 'info'|'good'|'warn'|'bad', icon, timeout = 4000 }) -> dismiss()
export function toast(opt) {
	const o = typeof opt === 'string' ? { text: opt } : opt || {};
	if (!toastBox || !toastBox.isConnected) {
		toastBox = h('div', { class: 'kit-toasts', 'aria-live': 'polite' });
		layers.root().append(toastBox);
	}
	const icons = { good: '✓', warn: '!', bad: '✕', info: 'i' };
	const el = create('toastItem', { ...o, icon: o.icon ?? icons[o.kind] ?? '•' });
	toastBox.append(el);
	while (toastBox.children.length > MAX_TOASTS) toastBox.firstChild.remove();
	let gone = false;
	const dismiss = () => {
		if (gone) return;
		gone = true;
		el.classList.add('kit-out');
		setTimeout(() => el.remove(), 200);
	};
	el.addEventListener('click', dismiss);
	if (o.timeout !== 0) setTimeout(dismiss, o.timeout ?? 4000);
	return dismiss;
}
define('toastItem', (o) => h('div', { class: ['kit-toast', o.kind && `kit-toast--${o.kind}`] },
	h('div', { class: 'kit-toast__icon', text: o.icon }),
	h('div', null, o.title && h('div', { class: 'kit-toast__title', text: o.title }), o.text && h('div', { class: 'kit-toast__text', text: o.text }))));
toast.position = (where) => { if (toastBox) toastBox.classList.toggle('kit-toasts--top', where === 'top'); };
