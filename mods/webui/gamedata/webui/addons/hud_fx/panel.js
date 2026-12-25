// hud_fx: the settings panel (the addons manager opens it: Lua gives the view the mouse; Esc or "Готово" gives it back).
// Plain DOM with the kit's classes (kit-panel, kit-check kit-toggle, kit-slider, kit-btn): no kit.boot needed.

import { tx } from '/kit/js/lang.js';
export const EFFECTS = [
	{ id: 'hit', name: tx('Урон и попадания', 'Damage and hits'), hint: tx('виньетка при низком здоровье, вспышка со стороны попадания', 'a vignette at low health, a flash from the side of the hit') },
	{ id: 'bleed', name: tx('Кровотечение', 'Bleeding'), hint: tx('капли и потёки крови по краям, засыхают и гаснут', 'drops and streaks of blood at the edges that dry and fade') },
	{ id: 'rad', name: tx('Радиация', 'Radiation'), hint: tx('зерно плёнки, вспышки как щелчки счётчика Гейгера', 'film grain, flashes like clicks of a Geiger counter') },
	{ id: 'psy', name: tx('Пси-воздействие', 'Psi influence'), hint: tx('цветные края, волны, вспышки-галлюцинации', 'colored edges, waves, hallucination flashes') },
	{ id: 'stamina', name: tx('Усталость', 'Fatigue'), hint: tx('края темнеют в такт дыханию', 'the edges darken with your breath') },
	{ id: 'emission', name: tx('Выброс', 'Emission'), hint: tx('красное зарево неба, пульс, дрожь', 'a red glow of the sky, a pulse, trembling') },
	{ id: 'rain', name: tx('Дождь на стекле', 'Rain on the visor'), hint: tx('капли на стекле шлема, стираются при снятии', 'drops on the glass of the helmet, wiped when it is taken off') },
	{ id: 'cond', name: tx('Запотевание', 'Fogging'), hint: tx('туман на стекле противогаза при дыхании', 'breath fogs the glass of the gas mask') },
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
			el('button', { class: 'kit-btn kit-btn--sm kit-btn--ghost', text: tx('Показать', 'Show'), title: tx('на 4 секунды в полную силу', 'at full strength for 4 seconds'), onclick: () => api.test(e.id) }));
		rows.set(e.id, { box, range, val, row });
		list.append(row);
	}
	const group = (items, key, label) => {
		const btns = items.map(([v, t]) => el('button', { class: 'kit-btn kit-btn--sm', text: t, onclick: () => { const s = clone(); s[key] = v; api.change(s); sync(api.settings()); } }));
		return { el: el('div', { class: 'fx-opt' }, el('span', { class: 'fx-opt__label', text: label }), el('div', { class: 'fx-seg' }, ...btns)), btns, items };
	};
	const gScale = group(SCALES, 'scale', tx('Разрешение холста', 'Canvas resolution'));
	const gFps = group(FPS, 'fps', tx('Кадров в секунду, не больше', 'Frames a second, at most'));
	const engineBox = el('input', { type: 'checkbox' });
	engineBox.addEventListener('change', () => { const s = clone(); s.engine = engineBox.checked; api.change(s); });
	const meterBox = el('input', { type: 'checkbox' });
	meterBox.addEventListener('change', () => { const s = clone(); s.meter = meterBox.checked; api.change(s); });
	const perf = el('div', { class: 'fx-perf' });
	let benchBtn;   // for developers (mods/webui_demo is there)
	const stateLine = el('div', { class: 'fx-perf fx-perf--dim' });
	root.append(el('div', { class: 'kit-panel fx-panel' },
		el('div', { class: 'fx-head' }, el('b', { text: tx('Эффекты HUD', 'HUD effects') }), el('span', { class: 'fx-dim', text: tx('Esc — закрыть', 'Esc: close') })),
		list,
		el('div', { class: 'fx-sep' }),
		gScale.el, gFps.el,
		el('label', { class: 'kit-check kit-toggle', title: tx('пси — двоение, размытие и рябь картинки игры, выброс — марево и тряска камеры (права screen.fx, camera.fx); замер их выключает', 'psi: double vision, blur and ripple of the game picture; emission: haze and camera shake (rights screen.fx, camera.fx); measuring switches them off') }, engineBox, el('span', { class: 'kit-check__box' }), el('span', { text: tx('Через движок: двоение и рябь при пси, марево и тряска при выбросе', 'Through the engine: double vision and ripple under psi, haze and shake in an emission') })),
		el('label', { class: 'kit-check kit-toggle' }, meterBox, el('span', { class: 'kit-check__box' }), el('span', { text: tx('Счётчик кадров в углу экрана', 'A frame counter in the corner of the screen') })),
		el('div', { class: 'fx-sep' }),
		perf, stateLine,
		el('div', { class: 'fx-perf fx-perf--dim', text: api.renderer ? tx(`GPU: ${api.renderer.renderer}${api.renderer.gpuTimer ? ' · таймер GPU есть' : ''}`, `GPU: ${api.renderer.renderer}${api.renderer.gpuTimer ? ' · GPU timer: yes' : ''}`) : tx('WebGL2 нет — эффекты выключены', 'No WebGL2: the effects are off') }),
		el('div', { class: 'fx-foot' },
			benchBtn = el('button', { class: 'kit-btn', text: tx('Замер (~3 мин)', 'Measure (~3 min)'), title: tx('все эффекты по очереди при разрешении 100% и 50%; итог в логе (~ hud_fx bench)', 'all effects in turn at 100% and 50% resolution; the result is in the log (~ hud_fx bench)'), onclick: () => api.bench() }),
			el('button', { class: 'kit-btn kit-btn--primary', text: tx('Готово', 'Done'), onclick: () => api.done() }))));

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
		show(on, dev = false) { root.hidden = !on; benchBtn.style.display = dev ? '' : 'none'; if (on) sync(api.settings()); },
		perf(txt, s) {
			if (root.hidden) return;
			perf.textContent = txt;
			stateLine.textContent = tx(`${s.luaSeen ? 'Lua' : 'CSS-переменные'}: hp ${s.hp} · рад ${s.rad} · пси ${s.psy} · кровь ${s.bleed} · вын ${s.st} · выброс ${s.em} · шторм ${s.storm} · дождь ${s.rain} · стекло ${s.mask} · респ ${s.respi}`, `${s.luaSeen ? 'Lua' : 'CSS variables'}: hp ${s.hp} · rad ${s.rad} · psi ${s.psy} · blood ${s.bleed} · stam ${s.st} · emission ${s.em} · storm ${s.storm} · rain ${s.rain} · visor ${s.mask} · resp ${s.respi}`);
		},
	};
}
