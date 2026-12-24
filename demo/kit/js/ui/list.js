// webui kit: the virtual list. Only the visible rows exist (a pool of row elements moved by transform), so thousands
// of rows cost what twenty do; a row is redrawn only when its item changed (another object / another key).
//
// list({ items: array | signal(array) | collection (state.js),
//        render(item, row, index) - fills a row (default: item.label ?? item.name ?? item),
//        key(item) (default item.id ?? index), rowHeight (default --kit-row-h), overscan = 6,
//        value (signal of the selected key: two-way), onSelect(item), onActivate(item) (Enter / double click),
//        onContext(item, x, y), empty: 'text', zebra, sort(a, b) (for a collection), filter(item) (for a collection) })
// -> the element; el.kitScrollTo(index), el.kitRefresh(), el.kitItems() (the array shown)
import { h, clamp } from '../dom.js';
import { isSignal, effect, signal, untracked } from '../state.js';
import { define } from '../registry.js';
import { move } from '../focus.js';

define('list', (p = {}) => {
	const keyOf = p.key || ((it, i) => it?.id ?? i);
	const render = p.render || ((it, row) => { row.textContent = String(it?.label ?? it?.name ?? it); });
	const overscan = p.overscan ?? 6;
	const selected = isSignal(p.value) ? p.value : signal(p.value ?? null);

	const spacer = h('div', { class: 'kit-list__spacer' });
	const empty = h('div', { class: 'kit-list__empty', text: p.empty ?? 'Пусто', hidden: true });
	const el = h('div', { class: ['kit-list', p.zebra && 'kit-list--zebra', 'kit-focus-inset', p.class], tabindex: 0, role: 'listbox', 'data-kit-arrows': '' }, spacer, empty);

	let arr = [];
	let rowH = p.rowHeight || 0;
	const pool = [];
	let frame = 0;

	const sourceArray = () => {
		const src = p.items;
		if (!src) return [];
		if (Array.isArray(src)) return src;
		if (isSignal(src)) return src.value || [];
		if (src.version) { // a collection
			src.version.value;
			let a = src.values();
			if (p.filter) a = a.filter(p.filter);
			if (p.sort) a.sort(p.sort);
			return a;
		}
		return [];
	};

	function measure() {
		if (!rowH) rowH = parseFloat(getComputedStyle(el).getPropertyValue('--kit-row-h')) || 34;
	}

	function rowFor(i) {
		let row = pool[i];
		if (!row) {
			row = h('div', { class: 'kit-list__row', role: 'option' });
			row.style.height = `${rowH}px`;
			row.kitIndex = -1;
			pool[i] = row;
			spacer.append(row);
		}
		return row;
	}

	function layout() {
		frame = 0;
		if (!el.isConnected) return;
		measure();
		const n = arr.length;
		spacer.style.height = `${n * rowH}px`;
		empty.hidden = n > 0;
		const viewH = el.clientHeight || 400;
		const first = Math.max(0, Math.floor(el.scrollTop / rowH) - overscan);
		const count = Math.min(n - first, Math.ceil(viewH / rowH) + overscan * 2);
		const sel = untracked(() => selected.value);
		// keep rows on the same index where possible: a scroll by one row redraws one row
		const want = new Map();
		for (let k = 0; k < count; k++) want.set(first + k, true);
		const free = [];
		for (let k = 0; k < pool.length; k++) {
			const row = pool[k];
			if (want.has(row.kitIndex) && row.kitItem === arr[row.kitIndex]) want.delete(row.kitIndex);
			else free.push(row);
		}
		let fi = 0;
		for (const idx of want.keys()) {
			const row = free[fi++] || rowFor(pool.length);
			const it = arr[idx];
			row.kitIndex = idx;
			row.kitItem = it;
			row.kitKey = keyOf(it, idx);
			row.hidden = false;
			row.style.transform = `translateY(${idx * rowH}px)`;
			row.classList.toggle('kit-odd', idx % 2 === 1);
			row.replaceChildren();
			render(it, row, idx);
		}
		for (; fi < free.length; fi++) { free[fi].hidden = true; free[fi].kitIndex = -1; free[fi].kitItem = undefined; }
		for (const row of pool) if (!row.hidden) row.setAttribute('aria-selected', String(sel != null && row.kitKey === sel));
	}

	const schedule = () => { if (!frame) frame = requestAnimationFrame(layout); };

	effect(() => { arr = sourceArray(); schedule(); });
	effect(() => {
		const sel = selected.value;
		for (const row of pool) if (!row.hidden) row.setAttribute('aria-selected', String(sel != null && row.kitKey === sel));
	});
	el.addEventListener('scroll', schedule, { passive: true });
	new ResizeObserver(schedule).observe(el);

	const indexOfKey = (k) => arr.findIndex((it, i) => keyOf(it, i) === k);
	function scrollTo(i) {
		measure();
		const top = i * rowH, bottom = top + rowH;
		if (top < el.scrollTop) el.scrollTop = top;
		else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
	}
	function select(i, scroll = true) {
		if (!arr.length) return;
		i = clamp(i, 0, arr.length - 1);
		selected.value = keyOf(arr[i], i);
		if (scroll) scrollTo(i);
		p.onSelect?.(arr[i], i);
	}
	const rowOf = (e) => e.target.closest('.kit-list__row');

	el.addEventListener('mousedown', (e) => {
		const row = rowOf(e);
		if (row && row.kitIndex >= 0 && (e.button === 0 || e.button === 2)) select(row.kitIndex, false);
	});
	el.addEventListener('dblclick', (e) => {
		const row = rowOf(e);
		if (row && row.kitIndex >= 0) p.onActivate?.(arr[row.kitIndex], row.kitIndex);
	});
	el.addEventListener('contextmenu', (e) => {
		e.preventDefault();
		let i = -1;
		const row = rowOf(e);
		if (row) i = row.kitIndex;
		else i = indexOfKey(selected.peek()); // from the keyboard: the selected row
		if (i >= 0) p.onContext?.(arr[i], e.clientX, e.clientY, i);
	});
	el.addEventListener('keydown', (e) => {
		const cur = indexOfKey(selected.peek());
		const page = Math.max(1, Math.floor(el.clientHeight / (rowH || 34)) - 1);
		let next = null;
		switch (e.key) {
			case 'ArrowDown': if (cur >= arr.length - 1) { if (move(0, 1)) e.preventDefault(); return; } next = cur + 1; break;
			case 'ArrowUp': if (cur <= 0) { if (move(0, -1)) e.preventDefault(); return; } next = cur - 1; break;
			case 'ArrowLeft': if (move(-1, 0)) e.preventDefault(); return;
			case 'ArrowRight': if (move(1, 0)) e.preventDefault(); return;
			case 'PageDown': next = cur + page; break;
			case 'PageUp': next = cur - page; break;
			case 'Home': next = 0; break;
			case 'End': next = arr.length - 1; break;
			case 'Enter': if (cur >= 0) p.onActivate?.(arr[cur], cur); e.preventDefault(); return;
			default: return;
		}
		e.preventDefault();
		select(next);
	});
	// the gamepad triggers page the list
	el.addEventListener('kit:page', (e) => { select(indexOfKey(selected.peek()) + e.detail * Math.max(1, Math.floor(el.clientHeight / rowH) - 1)); });
	el.kitCursorRect = () => {
		const row = pool.find((r) => !r.hidden && r.kitKey === selected.peek());
		return (row || el).getBoundingClientRect();
	};

	el.kitScrollTo = scrollTo;
	el.kitSelect = select;
	el.kitRefresh = () => { for (const row of pool) row.kitItem = undefined; schedule(); };
	el.kitItems = () => arr;
	el.kitValue = selected;
	return el;
});
