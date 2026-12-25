// hud_web: the compass strip. The heading of the camera and the position of the player come from Lua every game frame
// they change ('hud_web.cam': h in degrees, 0 = north = +Z of the level, clockwise; x, z in metres), the markers once a
// second ('hud_web.marks': [{ k, x, z, kind, label }]). The page draws in requestAnimationFrame only when a new heading
// came: the strip moves by transform (the compositor), the markers too.
import { tx } from '/kit/js/lang.js';
import { h } from '/kit/js/kit.js';

const SPAN = 180;          // degrees across the strip (±90 from the heading)
const WIDTH = 640;         // px
const PPD = WIDTH / SPAN;  // px per degree
const NAMES = { 0: tx('С', 'N'), 45: tx('СВ', 'NE'), 90: tx('В', 'E'), 135: tx('ЮВ', 'SE'), 180: tx('Ю', 'S'), 225: tx('ЮЗ', 'SW'), 270: tx('З', 'W'), 315: tx('СЗ', 'NW') };

const norm = (a) => ((a % 360) + 360) % 360;
const rel = (a) => ((a % 360) + 540) % 360 - 180; // -180..180

export function createCompass() {
	// the tape: -180..540 degrees, so any heading has a full window of it
	const tape = h('div', { class: 'cmp-tape', style: { width: `${720 * PPD}px` } });
	for (let d = -180; d <= 540; d += 5) {
		const a = norm(d);
		const major = a % 15 === 0;
		const name = NAMES[a];
		tape.append(h('i', { class: ['cmp-tick', major && 'cmp-tick--major', name && 'cmp-tick--name'], style: { left: `${(d + 180) * PPD}px` } }));
		if (name) tape.append(h('b', { class: ['cmp-label', a % 90 === 0 && 'cmp-label--card'], style: { left: `${(d + 180) * PPD}px` }, text: name }));
		else if (a % 15 === 0) tape.append(h('b', { class: 'cmp-label cmp-label--deg', style: { left: `${(d + 180) * PPD}px` }, text: String(a) }));
	}
	const marks = h('div', { class: 'cmp-marks' });
	const deg = h('div', { class: 'cmp-deg', text: '0°' });
	const el = h('div', { class: 'cmp', style: { width: `${WIDTH}px` } },
		h('div', { class: 'cmp-window' }, tape, marks),
		h('div', { class: 'cmp-pointer' }),
		deg);

	let cam = { h: 0, x: 0, z: 0 };
	let list = [];                 // [{ k, x, z, kind, label, el, dist }]
	const byKey = new Map();
	let dirty = true;
	let raf = 0;
	let lastDeg = -1;

	function markEl(m) {
		return h('div', { class: `cmp-mark cmp-mark--${m.kind || 'poi'}` },
			h('i', { class: 'cmp-mark__icon' }),
			h('span', { class: 'cmp-mark__dist' }),
			m.label ? h('span', { class: 'cmp-mark__label', text: m.label }) : null);
	}

	function draw() {
		raf = 0;
		if (!dirty) return;
		dirty = false;
		tape.style.transform = `translate3d(${WIDTH / 2 - (cam.h + 180) * PPD}px,0,0)`;
		const d = Math.round(norm(cam.h)) % 360;
		if (d !== lastDeg) { lastDeg = d; deg.textContent = `${d}°`; }
		for (const m of list) {
			const bearing = (Math.atan2(m.x - cam.x, m.z - cam.z) * 180) / Math.PI;
			let r = rel(bearing - cam.h);
			const out = Math.abs(r) > SPAN / 2 - 4;
			if (out) r = Math.sign(r) * (SPAN / 2 - 4);
			m.el.style.transform = `translate3d(${WIDTH / 2 + r * PPD}px,0,0)`;
			m.el.classList.toggle('is-out', out);
			m.el.classList.toggle('is-left', out && r < 0);
			const dist = Math.round(Math.hypot(m.x - cam.x, m.z - cam.z));
			if (dist !== m.dist) {
				m.dist = dist;
				m.el.querySelector('.cmp-mark__dist').textContent = dist >= 1000 ? tx(`${(dist / 1000).toFixed(1)} км`, `${(dist / 1000).toFixed(1)} km`) : tx(`${dist} м`, `${dist} m`);
			}
		}
	}
	const kick = () => { dirty = true; if (!raf) raf = requestAnimationFrame(draw); };

	function setCam(c) {
		if (!Number.isFinite(c.h)) return;
		cam = { h: c.h, x: Number(c.x) || 0, z: Number(c.z) || 0 };
		kick();
	}

	function setMarks(arr) {
		const seen = new Set();
		const next = [];
		for (const m of Array.isArray(arr) ? arr : []) {
			if (!m || !m.k || !Number.isFinite(m.x) || !Number.isFinite(m.z)) continue;
			seen.add(m.k);
			let e = byKey.get(m.k);
			if (!e || e.kind !== m.kind || e.label !== m.label) {
				e?.el.remove();
				e = { ...m, el: markEl(m), dist: null };
				byKey.set(m.k, e);
				marks.append(e.el);
			}
			e.x = m.x; e.z = m.z;
			next.push(e);
		}
		for (const [k, e] of byKey) if (!seen.has(k)) { e.el.remove(); byKey.delete(k); }
		// the active task over the rest
		next.sort((a, b) => (a.kind === 'task') - (b.kind === 'task'));
		next.forEach((e) => marks.append(e.el));
		list = next;
		kick();
	}

	return { el, setCam, setMarks };
}
