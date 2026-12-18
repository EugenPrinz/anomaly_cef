// enemy_hp: the settings panel (F10 in the game: Lua gives the view the mouse; Esc or "Готово" gives it back).
// Plain DOM with the kit's classes (kit-panel, kit-btn, kit-check kit-toggle, kit-slider): no kit.boot needed.

const MODES = [
	['hit', 'После попадания', 'полоса появляется у того, в кого вы попали, и держится N секунд'],
	['aim', 'Под прицелом', 'только у того, на кого смотрит прицел (и ещё 1,5 с)'],
	['always', 'Всегда', 'у всех в радиусе, кого видно'],
];
const WHO = [['enemy', 'Только враги'], ['all', 'Все (и нейтралы, и свои)']];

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

	const holdRow = row('Держать после попадания', slider('hold', 3, 30, 1, (v) => `${Math.round(v)} с`));
	syncs.push((s) => holdRow.classList.toggle('is-off', s.mode !== 'hit'));
	const demoArea = el('div', { class: 'ehp-demo' });
	const perf = el('div', { class: 'ehp-perf' });

	root.append(el('div', { class: 'kit-panel ehp' },
		el('div', { class: 'ehp-head' }, el('b', { text: 'Полосы здоровья врагов' }), el('span', { class: 'ehp-dim', text: 'F10 · Esc — закрыть' })),
		demoArea,
		row('Когда показывать', seg('mode', MODES)),
		holdRow,
		row('Над кем', seg('who', WHO)),
		row('Дальность', slider('dist', 10, 150, 5, (v) => `${Math.round(v)} м`)),
		row('Полос не больше', slider('max', 1, 16, 1, (v) => `${Math.round(v)}`)),
		row('Размер', slider('size', 60, 160, 5, (v) => `${Math.round(v * 100)}%`, 100)),
		el('div', { class: 'ehp-sep' }),
		el('div', { class: 'ehp-checks' },
			check('mutants', 'Над мутантами'),
			check('numbers', 'Здоровье числом, %'),
			check('name', 'Имя / вид мутанта'),
			check('group', 'Группировка / род мутанта'),
			check('rank', 'Ранг сталкера'),
			check('scaleDist', 'Меньше с расстоянием'),
			check('meter', 'Счётчик в углу (отладка)')),
		el('div', { class: 'ehp-sep' }),
		perf,
		el('div', { class: 'ehp-foot' },
			el('div', { class: 'ehp-seg' },
				el('button', { class: 'kit-btn kit-btn--sm kit-btn--ghost', text: 'По умолчанию', onclick: () => { api.reset(); sync(); } }),
				el('button', { class: 'kit-btn kit-btn--sm kit-btn--ghost', text: 'Замер 10 с', title: 'все в радиусе (до 8) 10 секунд; итог в логе: ~ enemy_hp bench', onclick: () => api.bench() })),
			el('button', { class: 'kit-btn kit-btn--primary', text: 'Готово', onclick: () => api.done() }))));

	function sync() { const s = api.settings(); for (const f of syncs) f(s); }
	addEventListener('keydown', (e) => { if (!root.hidden && e.key === 'Escape') api.done(); });
	return {
		demoArea,
		show(on) { root.hidden = !on; if (on) sync(); },
		perf(txt) { if (!root.hidden) perf.textContent = txt; },
	};
}
