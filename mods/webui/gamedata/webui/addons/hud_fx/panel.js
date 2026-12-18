// hud_fx: the settings panel (F6 in the game: Lua gives the view the mouse; Esc or "Готово" gives it back).
// Plain DOM with the kit's classes (kit-panel, kit-check kit-toggle, kit-slider, kit-btn): no kit.boot needed.

export const EFFECTS = [
	{ id: 'hit', name: 'Урон и попадания', hint: 'виньетка при низком здоровье, вспышка со стороны попадания' },
	{ id: 'bleed', name: 'Кровотечение', hint: 'капли и потёки крови по краям, засыхают и гаснут' },
	{ id: 'rad', name: 'Радиация', hint: 'зерно плёнки, вспышки как щелчки счётчика Гейгера' },
	{ id: 'psy', name: 'Пси-воздействие', hint: 'цветные края, волны, вспышки-галлюцинации' },
	{ id: 'stamina', name: 'Усталость', hint: 'края темнеют в такт дыханию' },
	{ id: 'emission', name: 'Выброс', hint: 'красное зарево неба, пульс, дрожь' },
	{ id: 'rain', name: 'Дождь на стекле', hint: 'капли на стекле шлема, стираются при снятии' },
	{ id: 'cond', name: 'Запотевание', hint: 'туман на стекле противогаза при дыхании' },
];
const SCALES = [[1, '100%'], [0.75, '75%'], [0.5, '50%'], [0.35, '35%']];
const FPS = [[60, '60'], [30, '30'], [20, '20']];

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

// api: { settings(), change(next), test(id), bench(), done(), renderer }
export function createPanel(root, api) {
	const rows = new Map();
	const clone = () => structuredClone(api.settings());
	const list = el('div', { class: 'fx-list' });
	for (const e of EFFECTS) {
		const box = el('input', { type: 'checkbox' });
		const range = el('input', { type: 'range', class: 'kit-range', min: '0', max: '200', step: '5' });
		const val = el('span', { class: 'kit-slider__value' });
		box.addEventListener('change', () => { const s = clone(); s.fx[e.id].on = box.checked; api.change(s); sync(api.settings()); });
		range.addEventListener('input', () => { const s = clone(); s.fx[e.id].k = Number(range.value) / 100; val.textContent = `${range.value}%`; api.change(s); });
		const row = el('div', { class: 'fx-row' },
			el('label', { class: 'kit-check kit-toggle fx-name', title: e.hint }, box, el('span', { class: 'kit-check__box' }), el('span', { text: e.name })),
			el('div', { class: 'kit-slider fx-k' }, range, val),
			el('button', { class: 'kit-btn kit-btn--sm kit-btn--ghost', text: 'Показать', title: 'на 4 секунды в полную силу', onclick: () => api.test(e.id) }));
		rows.set(e.id, { box, range, val, row });
		list.append(row);
	}
	const group = (items, key, label) => {
		const btns = items.map(([v, t]) => el('button', { class: 'kit-btn kit-btn--sm', text: t, onclick: () => { const s = clone(); s[key] = v; api.change(s); sync(api.settings()); } }));
		return { el: el('div', { class: 'fx-opt' }, el('span', { class: 'fx-opt__label', text: label }), el('div', { class: 'fx-seg' }, ...btns)), btns, items };
	};
	const gScale = group(SCALES, 'scale', 'Разрешение холста');
	const gFps = group(FPS, 'fps', 'Кадров в секунду, не больше');
	const engineBox = el('input', { type: 'checkbox' });
	engineBox.addEventListener('change', () => { const s = clone(); s.engine = engineBox.checked; api.change(s); });
	const meterBox = el('input', { type: 'checkbox' });
	meterBox.addEventListener('change', () => { const s = clone(); s.meter = meterBox.checked; api.change(s); });
	const perf = el('div', { class: 'fx-perf' });
	const stateLine = el('div', { class: 'fx-perf fx-perf--dim' });
	root.append(el('div', { class: 'kit-panel fx-panel' },
		el('div', { class: 'fx-head' }, el('b', { text: 'Эффекты HUD' }), el('span', { class: 'fx-dim', text: 'тест шейдеров WebGL2 · F6' })),
		list,
		el('div', { class: 'fx-sep' }),
		gScale.el, gFps.el,
		el('label', { class: 'kit-check kit-toggle', title: 'пси — двоение, размытие и рябь картинки игры, выброс — марево и тряска камеры (права screen.fx, camera.fx); замер их выключает' }, engineBox, el('span', { class: 'kit-check__box' }), el('span', { text: 'Через движок: двоение и рябь при пси, марево и тряска при выбросе' })),
		el('label', { class: 'kit-check kit-toggle' }, meterBox, el('span', { class: 'kit-check__box' }), el('span', { text: 'Счётчик кадров в углу экрана' })),
		el('div', { class: 'fx-sep' }),
		perf, stateLine,
		el('div', { class: 'fx-perf fx-perf--dim', text: api.renderer ? `GPU: ${api.renderer.renderer}${api.renderer.gpuTimer ? ' · таймер GPU есть' : ''}` : 'WebGL2 нет — эффекты выключены' }),
		el('div', { class: 'fx-foot' },
			el('button', { class: 'kit-btn', text: 'Замер (~3 мин)', title: 'все эффекты по очереди при разрешении 100% и 50%; итог в логе (~ hud_fx bench)', onclick: () => api.bench() }),
			el('button', { class: 'kit-btn kit-btn--primary', text: 'Готово', onclick: () => api.done() }))));

	function sync(s) {
		for (const e of EFFECTS) {
			const r = rows.get(e.id);
			const v = s.fx[e.id];
			r.box.checked = v.on;
			r.range.value = String(Math.round(v.k * 100));
			r.range.disabled = !v.on;
			r.val.textContent = `${Math.round(v.k * 100)}%`;
			r.row.classList.toggle('is-off', !v.on);
		}
		for (const g of [gScale, gFps]) g.btns.forEach((b, i) => b.classList.toggle('kit-btn--active', g.items[i][0] === s[g === gScale ? 'scale' : 'fps']));
		meterBox.checked = !!s.meter;
		engineBox.checked = !!s.engine;
	}
	addEventListener('keydown', (e) => { if (!root.hidden && e.key === 'Escape') api.done(); });
	return {
		sync,
		show(on) { root.hidden = !on; if (on) sync(api.settings()); },
		perf(txt, s) {
			if (root.hidden) return;
			perf.textContent = txt;
			stateLine.textContent = `${s.luaSeen ? 'Lua' : 'CSS-переменные'}: hp ${s.hp} · рад ${s.rad} · пси ${s.psy} · кровь ${s.bleed} · вын ${s.st} · выброс ${s.em} · шторм ${s.storm} · дождь ${s.rain} · стекло ${s.mask} · респ ${s.respi}`;
		},
	};
}
