// enemy_hp: the settings panel (the addons manager opens it: Lua gives the view the mouse; Esc or "Готово" gives it back).
// Plain DOM with the kit's classes (kit-panel, kit-btn, kit-check kit-toggle, kit-slider): no kit.boot needed.

import { tx } from '/kit/js/lang.js';
const MODES = [
	['hit', tx('После попадания', 'After a hit'), tx('полоса появляется у того, в кого вы попали, и держится N секунд', 'a bar shows over whoever you hit and stays for N seconds')],
	['aim', tx('Под прицелом', 'Under the crosshair'), tx('только у того, на кого смотрит прицел (и ещё 1,5 с)', 'only over the one you aim at (and 1.5 s after)')],
	['always', tx('Всегда', 'Always'), tx('у всех в радиусе, кого видно', 'over everyone in range that you can see')],
];
const WHO = [['enemy', tx('Только враги', 'Enemies only')], ['all', tx('Все (и нейтралы, и свои)', 'Everyone (neutrals and friends too)')]];

function el(tag, attrs = {}, ...kids) {
	const e = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (k === 'class') e.className = v;
		else if (k === 'text') e.textContent = v;
		else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
		else e.setAttribute(k, v);
	}
	for (const c of kids) if (c != null) e.append(c);
	return e;
}

// api: { settings(), change(next), done(), bench(), reset() }
export function createPanel(root, api) {
	const set = (k, v) => api.change({ ...api.settings(), [k]: v });
	const syncs = [];

	const seg = (key, items) => {
		const btns = items.map(([v, t, hint]) => el('button', { class: 'kit-btn kit-btn--sm', text: t, title: hint || '', onclick: () => { set(key, v); sync(); } }));
		syncs.push((s) => btns.forEach((b, i) => b.classList.toggle('kit-btn--active', items[i][0] === s[key])));
		return el('div', { class: 'ehp-seg' }, ...btns);
	};
	const slider = (key, min, max, step, fmt, k = 1) => {
		const range = el('input', { type: 'range', class: 'kit-range', min: String(min), max: String(max), step: String(step) });
		const val = el('span', { class: 'kit-slider__value' });
		range.addEventListener('input', () => { const v = Number(range.value) / k; val.textContent = fmt(v); set(key, v); });
		syncs.push((s) => { range.value = String(Math.round(s[key] * k)); val.textContent = fmt(s[key]); });
		return el('div', { class: 'kit-slider' }, range, val);
	};
	const check = (key, label, hint) => {
		const box = el('input', { type: 'checkbox' });
		box.addEventListener('change', () => set(key, box.checked));
		syncs.push((s) => { box.checked = !!s[key]; });
		return el('label', { class: 'kit-check kit-toggle', title: hint || '' }, box, el('span', { class: 'kit-check__box' }), el('span', { text: label }));
	};
	const row = (label, ctl) => el('div', { class: 'ehp-row' }, el('span', { text: label }), ctl);

	const holdRow = row(tx('Держать после попадания', 'Keep after a hit'), slider('hold', 3, 30, 1, (v) => tx(`${Math.round(v)} с`, `${Math.round(v)} s`)));
	syncs.push((s) => holdRow.classList.toggle('is-off', s.mode !== 'hit'));
	const demoArea = el('div', { class: 'ehp-demo' });
	const perf = el('div', { class: 'ehp-perf' });
	let benchBtn;   // for developers (mods/webui_demo is there)

	root.append(el('div', { class: 'kit-panel ehp' },
		el('div', { class: 'ehp-head' }, el('b', { text: tx('Полосы здоровья врагов', 'Enemy health bars') }), el('span', { class: 'ehp-dim', text: tx('Esc — закрыть', 'Esc: close') })),
		demoArea,
		row(tx('Когда показывать', 'When to show'), seg('mode', MODES)),
		holdRow,
		row(tx('Над кем', 'Over whom'), seg('who', WHO)),
		row(tx('Дальность', 'Range'), slider('dist', 10, 150, 5, (v) => tx(`${Math.round(v)} м`, `${Math.round(v)} m`))),
		row(tx('Полос не больше', 'Bars at most'), slider('max', 1, 16, 1, (v) => `${Math.round(v)}`)),
		row(tx('Размер', 'Size'), slider('size', 60, 160, 5, (v) => `${Math.round(v * 100)}%`, 100)),
		el('div', { class: 'ehp-sep' }),
		el('div', { class: 'ehp-checks' },
			check('mutants', tx('Над мутантами', 'Over mutants')),
			check('numbers', tx('Здоровье числом, %', 'Health as a number, %')),
			check('name', tx('Имя / вид мутанта', 'Name / kind of mutant')),
			check('group', tx('Группировка / род мутанта', 'Faction / type of mutant')),
			check('rank', tx('Ранг сталкера', 'Rank of the stalker')),
			check('scaleDist', tx('Меньше с расстоянием', 'Smaller with distance')),
			check('meter', tx('Счётчик в углу (отладка)', 'A counter in the corner (debug)'))),
		el('div', { class: 'ehp-sep' }),
		perf,
		el('div', { class: 'ehp-foot' },
			el('div', { class: 'ehp-seg' },
				el('button', { class: 'kit-btn kit-btn--sm kit-btn--ghost', text: tx('По умолчанию', 'Defaults'), onclick: () => { api.reset(); sync(); } }),
				benchBtn = el('button', { class: 'kit-btn kit-btn--sm kit-btn--ghost', text: tx('Замер 10 с', 'Measure 10 s'), title: tx('все в радиусе (до 8) 10 секунд; итог в логе: ~ enemy_hp bench', 'everyone in range (up to 8) for 10 seconds; the result is in the log: ~ enemy_hp bench'), onclick: () => api.bench() })),
			el('button', { class: 'kit-btn kit-btn--primary', text: tx('Готово', 'Done'), onclick: () => api.done() }))));

	function sync() { const s = api.settings(); for (const f of syncs) f(s); }
	addEventListener('keydown', (e) => { if (!root.hidden && e.key === 'Escape') api.done(); });
	return {
		demoArea,
		show(on, dev = false) { root.hidden = !on; benchBtn.style.display = dev ? '' : 'none'; if (on) sync(); },
		perf(txt) { if (!root.hidden) perf.textContent = txt; },
	};
}
