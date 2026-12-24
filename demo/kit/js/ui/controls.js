// webui kit: buttons and form controls. Every prop that may change can be a signal: the control follows it.
import { h, clamp } from '../dom.js';
import { isSignal, effect } from '../state.js';
import { define } from '../registry.js';
import * as layers from '../layers.js';
import { placeBy } from '../dom.js';
import { game } from '../game.js';

// a key that types (letters, digits, editing keys): it stays in the field
const typing = (e) => !e.kitPad && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter' || e.ctrlKey);

// a value or a signal -> fn(value) now and on every change
export function bind(v, fn) {
	if (isSignal(v)) return effect(() => fn(v.value));
	fn(v);
	return () => {};
}

// button({ label, icon, variant: 'primary'|'ghost'|'danger', size: 'sm', hotkey, title, tip, disabled, active, onClick })
define('button', (p = {}) => {
	const el = h('button', {
		type: 'button',
		class: ['kit-btn', p.variant && `kit-btn--${p.variant}`, p.size && `kit-btn--${p.size}`, !p.label && p.icon && 'kit-btn--icon', p.class],
		title: p.title,
		'data-tip': p.tip,
		onclick: p.onClick,
	});
	if (p.icon) el.append(h('span', { class: 'kit-btn__icon', text: p.icon }));
	if (p.label != null) {
		const t = h('span', { class: 'kit-btn__label' });
		bind(p.label, (v) => { t.textContent = v; });
		el.append(t);
	}
	if (p.hotkey) el.append(h('kbd', { text: p.hotkey }));
	bind(p.disabled, (v) => { el.disabled = !!v; });
	if (p.active !== undefined) bind(p.active, (v) => el.classList.toggle('kit-btn--active', !!v));
	return el;
});

// the ✕ of a window
define('closeButton', (p = {}) => h('button', {
	type: 'button', class: ['kit-btn', 'kit-btn--ghost', 'kit-btn--icon', 'kit-close', p.class], title: p.title ?? 'Закрыть (Esc)',
	text: '✕', onclick: p.onClick,
}));

// input({ value (signal: two-way), placeholder, type, prefix, suffix, onInput(v), onChange(v), onEnter(v), maxLength })
define('input', (p = {}) => {
	const input = h('input', {
		class: ['kit-input', p.class], type: p.type || 'text', placeholder: p.placeholder, maxLength: p.maxLength,
		autocomplete: 'off', spellcheck: false, min: p.min, max: p.max, step: p.step,
	});
	bind(p.value, (v) => { if (input.value !== String(v ?? '')) input.value = v ?? ''; });
	bind(p.disabled, (v) => { input.disabled = !!v; });
	input.addEventListener('input', () => {
		const v = p.type === 'number' ? Number(input.value) : input.value;
		if (isSignal(p.value)) p.value.value = v;
		p.onInput?.(v);
	});
	input.addEventListener('change', () => p.onChange?.(input.value));
	input.addEventListener('keydown', (e) => {
		if (e.key === 'Enter') p.onEnter?.(input.value);
		if (typing(e)) e.stopPropagation(); // the page's hotkeys do not fire while typing; arrows, Esc, Tab go on
	});
	if (!p.prefix && !p.suffix) return input;
	return h('div', { class: ['kit-input-wrap', p.prefix && 'kit-input-wrap--pre', p.suffix && 'kit-input-wrap--suf'] },
		p.prefix && h('span', { class: 'kit-input-wrap__affix kit-input-wrap__affix--pre', text: p.prefix }),
		input,
		p.suffix && h('span', { class: 'kit-input-wrap__affix kit-input-wrap__affix--suf', text: p.suffix }));
});

// textarea({ value, rows, placeholder, onInput, onEnter (Enter without Shift) })
define('textarea', (p = {}) => {
	const el = h('textarea', { class: ['kit-textarea', p.class], rows: p.rows || 3, placeholder: p.placeholder, spellcheck: false });
	bind(p.value, (v) => { if (el.value !== String(v ?? '')) el.value = v ?? ''; });
	el.addEventListener('input', () => { if (isSignal(p.value)) p.value.value = el.value; p.onInput?.(el.value); });
	el.addEventListener('keydown', (e) => {
		if (typing(e)) e.stopPropagation();
		if (e.key === 'Enter' && !e.shiftKey && p.onEnter) { e.preventDefault(); p.onEnter(el.value); }
	});
	return el;
});

// select({ options: [{ value, label, disabled }] | ['a', 'b'], value (signal: two-way), onChange(v), placeholder })
// a button and a list in the menu layer; arrows/Enter/Esc and the gamepad work in it
define('select', (p = {}) => {
	const opts = () => (isSignal(p.options) ? p.options.value : p.options || []).map((o) => (typeof o === 'object' ? o : { value: o, label: String(o) }));
	let current = isSignal(p.value) ? p.value.peek() : p.value;
	const label = h('span', { class: 'kit-select__value' });
	const el = h('button', { type: 'button', class: ['kit-select', p.class], 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
		label, h('span', { class: 'kit-select__arrow', text: '▼' }));
	const show = () => {
		const o = opts().find((x) => x.value === current);
		label.textContent = o ? o.label : (p.placeholder ?? '—');
		label.classList.toggle('kit-dim', !o);
	};
	const set = (v) => {
		if (v === current) return;
		current = v;
		show();
		if (isSignal(p.value)) p.value.value = v;
		p.onChange?.(v);
	};
	bind(p.value, (v) => { current = v; show(); });
	if (isSignal(p.options)) effect(() => { p.options.value; show(); });
	bind(p.disabled, (v) => { el.disabled = !!v; });

	let layer = null;
	const close = () => {
		if (!layer) return;
		layer.el.remove();
		layers.remove(layer);
		layer = null;
		el.setAttribute('aria-expanded', 'false');
	};
	const open = () => {
		if (layer) return close();
		const list = h('div', { class: 'kit-menu', role: 'listbox' });
		for (const o of opts()) {
			list.append(h('button', {
				type: 'button', class: 'kit-menu__item', role: 'option', disabled: !!o.disabled, 'aria-checked': String(o.value === current),
				onclick: () => { set(o.value); close(); },
			}, h('span', { class: 'kit-menu__icon', text: o.value === current ? '✓' : '' }), o.label));
		}
		layers.root().append(list);
		placeBy(list, el, { matchWidth: true });
		layer = layers.push({ el: list, anchor: el, close, trap: true, restore: el });
		el.setAttribute('aria-expanded', 'true');
		const sel = list.querySelector('[aria-checked="true"]') || list.querySelector('.kit-menu__item:not(:disabled)');
		sel?.focus();
	};
	el.addEventListener('click', open);
	el.addEventListener('keydown', (e) => {
		if (!layer && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && el.closest('[data-kit-cycle]')) {
			const list = opts().filter((o) => !o.disabled);
			const i = list.findIndex((o) => o.value === current);
			const n = list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
			if (n) set(n.value);
			e.preventDefault();
		}
	});
	el.kitValue = () => current;
	el.kitSet = set;
	return el;
});

// checkbox({ label, checked (signal: two-way), onChange(bool), disabled }) and toggle(...) - a switch
function checkLike(kind) {
	return (p = {}) => {
		const input = h('input', { type: 'checkbox' });
		bind(p.checked, (v) => { input.checked = !!v; });
		bind(p.disabled, (v) => { input.disabled = !!v; });
		input.addEventListener('change', () => {
			if (isSignal(p.checked)) p.checked.value = input.checked;
			p.onChange?.(input.checked);
		});
		const el = h('label', { class: ['kit-check', kind === 'toggle' && 'kit-toggle', p.class], title: p.title },
			input, h('span', { class: 'kit-check__box' }), p.label != null && h('span', { class: 'kit-check__label', text: p.label }));
		return el;
	};
}
define('checkbox', checkLike('checkbox'));
define('toggle', checkLike('toggle'));

// slider({ min, max, step, value (signal: two-way), format(v), onInput(v), onChange(v), showValue = true })
define('slider', (p = {}) => {
	const min = p.min ?? 0, max = p.max ?? 100;
	const input = h('input', { type: 'range', class: 'kit-range', min, max, step: p.step ?? 1 });
	const out = h('span', { class: 'kit-slider__value' });
	const fmtV = p.format || ((v) => v);
	const paint = (v) => {
		input.style.setProperty('--kit-fill', `${((v - min) / (max - min || 1)) * 100}%`);
		out.textContent = fmtV(v);
	};
	bind(p.value, (v) => { input.value = v ?? min; paint(Number(input.value)); });
	bind(p.disabled, (v) => { input.disabled = !!v; });
	input.addEventListener('input', () => {
		const v = Number(input.value);
		paint(v);
		if (isSignal(p.value)) p.value.value = v;
		p.onInput?.(v);
	});
	input.addEventListener('change', () => p.onChange?.(Number(input.value)));
	return h('div', { class: ['kit-slider', p.class] }, input, p.showValue !== false && out);
});

// progress({ value (0..1, or 0..max), max, label, showValue, format(v, max), variant: 'good'|'warn'|'bad'|'info',
//            thick, segments (n), auto (the color by the value: bad < 0.25 < warn < 0.5 < good), over (red above max) })
define('progress', (p = {}) => {
	const fill = h('div', { class: 'kit-progress__fill' });
	const track = h('div', { class: 'kit-progress__track' }, fill);
	if (p.segments) {
		track.style.setProperty('--kit-seg', `${100 / p.segments}%`);
		track.append(h('div', { class: 'kit-progress__segments' }));
	}
	const val = h('span', { class: 'kit-progress__value' });
	const el = h('div', { class: ['kit-progress', p.variant && `kit-progress--${p.variant}`, p.thick && 'kit-progress--thick', p.class] },
		p.label != null && h('span', { class: 'kit-progress__label', text: p.label }), track, p.showValue && val);
	const fmtV = p.format || ((v, max) => (max === 1 ? `${Math.round(v * 100)}%` : `${Math.round(v)}`));
	let lastMax = p.max ?? 1;
	const paint = (v) => {
		const max = isSignal(p.max) ? p.max.peek() : lastMax;
		const f = clamp((v ?? 0) / (max || 1), 0, 1);
		fill.style.transform = `scaleX(${f})`;
		if (p.showValue) val.textContent = fmtV(v ?? 0, max);
		if (p.auto) {
			el.classList.toggle('kit-progress--bad', f < 0.25);
			el.classList.toggle('kit-progress--warn', f >= 0.25 && f < 0.5);
			el.classList.toggle('kit-progress--good', f >= 0.5);
		}
		if (p.over) el.classList.toggle('kit-progress--over', (v ?? 0) > max);
	};
	if (isSignal(p.max)) effect(() => { lastMax = p.max.value; paint(isSignal(p.value) ? p.value.peek() : p.value); });
	bind(p.value, paint);
	el.kitSet = paint;
	return el;
});

// field({ label, hint, control, aside }) - a label over a control
define('field', (p = {}) => h('label', { class: ['kit-field', p.class] },
	(p.label != null || p.aside) && h('span', { class: 'kit-field__label' }, h('span', { text: p.label ?? '' }), p.aside),
	p.control,
	p.hint && h('span', { class: 'kit-field__hint', text: p.hint })));

// badge({ text, variant: 'accent'|'good'|'bad' })
define('badge', (p = {}) => {
	const el = h('span', { class: ['kit-badge', p.variant && `kit-badge--${p.variant}`, p.class] });
	bind(p.text, (v) => { el.textContent = v; });
	return el;
});

// kv({ rows: [[key, value], ...] | signal }) - key/value rows
define('kv', (p = {}) => {
	const el = h('div', { class: ['kit-kv', p.class] });
	bind(p.rows, (rows) => {
		el.replaceChildren(...(rows || []).filter(Boolean).flatMap(([k, v]) => [h('span', { text: k }), v instanceof Node ? v : h('span', { text: v })]));
	});
	return el;
});

// key({ bind: 'kUSE' }) - the key of an action as the player bound it; key({ text: 'R' }) - a fixed one
define('key', (p = {}) => {
	const el = h('kbd', { class: p.class });
	if (p.bind) bind(game.key(p.bind, p.text ?? '…'), (v) => { el.textContent = v || '—'; });
	else el.textContent = p.text ?? '';
	return el;
});

// text({ id: 'st_ui_trade', fallback }) - a string of the game (translated by Lua)
define('text', (p = {}) => {
	const el = h(p.tag || 'span', { class: p.class });
	bind(game.t(p.id, p.fallback), (v) => { el.textContent = v; });
	return el;
});

define('spinner', (p = {}) => h('span', { class: ['kit-spinner', p.class], role: 'progressbar' }));
