// hud_fx: the drops on the screen - blood at the edges (fresh, running down as streaks, drying darker and fading) and
// rain on the visor (sitting, sliding down with a trail, drying when the rain stops, wiped when the visor goes).
// Coordinates: uv with y up (0 bottom .. 1 top), sizes in screen heights. Written into a Float32Array for gl.js.
import { MAX_DROPS } from './gl.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const BLOOD_MAX = 170;
const RAIN_MAX = 200;

export function createDrops() {
	const blood = [];
	const rain = [];
	const data = new Float32Array(MAX_DROPS * 8);
	let bloodAcc = 0, rainAcc = 0;
	let wipe = -1;                              // the wipe line across the visor (x, 0..1), -1 none

	// a point near an edge: toward the angle (0 = top, 90 = right) when given, else anywhere around
	function edgePoint(deg) {
		const a = deg == null ? Math.random() * Math.PI * 2 : (deg + rnd(-35, 35)) * Math.PI / 180;
		const k = rnd(0.72, 1.05);
		let x = 0.5 + Math.sin(a) * 0.5 * k, y = 0.5 + Math.cos(a) * 0.5 * k;
		// push out to the frame: the middle of the screen stays clear
		const m = Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5)) * 2;
		if (m < 0.8) { const s = rnd(0.8, 1.0) / Math.max(m, 0.01); x = 0.5 + (x - 0.5) * s; y = 0.5 + (y - 0.5) * s; }
		return [Math.min(0.99, Math.max(0.01, x)), Math.min(0.99, Math.max(0.01, y))];
	}

	function addBlood(deg, big) {
		if (blood.length >= BLOOD_MAX) blood.shift();
		const [x, y] = edgePoint(deg);
		const w = rnd(0.008, big ? 0.04 : 0.026);
		const streak = Math.random() < 0.4;
		blood.push({ x, top: y + w, w, len: 0, v: streak ? rnd(0.02, 0.07) : 0, age: 0, life: rnd(15, 24), seed: Math.random() });
	}
	function addRain() {
		if (rain.length >= RAIN_MAX) rain.shift();
		const w = rnd(0.003, 0.011);
		rain.push({ x: Math.random(), y: rnd(0.02, 1.0), w, len: 0, v: 0, slideAt: rnd(1.5, 9) * (w > 0.007 ? 0.5 : 1),
			age: 0, dry: 0, seed: Math.random() });
	}

	// s: { bleed 0..1 (x the setting), rain 0..1 exposure on the visor (x the setting), visor: on }
	function update(dt, s) {
		// blood: a drop now and then while bleeding, more with more blood
		if (s.bleed > 0.01) {
			bloodAcc += dt * (0.4 + 6 * s.bleed * s.bleed);
			while (bloodAcc >= 1) { bloodAcc -= 1; addBlood(null, false); }
		} else bloodAcc = 0;
		for (let i = blood.length - 1; i >= 0; i--) {
			const b = blood[i];
			b.age += dt;
			if (b.v > 0) { b.len += b.v * dt; b.v *= Math.exp(-dt / 2.5); }
			if (b.age > b.life) blood.splice(i, 1);
		}
		// rain on the visor
		if (s.visor && s.rain > 0.02) {
			rainAcc += dt * 40 * s.rain;
			while (rainAcc >= 1) { rainAcc -= 1; addRain(); }
		} else rainAcc = 0;
		if (!s.visor && rain.length && wipe < 0) wipe = 0;  // the visor went: wipe what is on it
		if (wipe >= 0) {
			wipe += dt * 2.5;
			for (let i = rain.length - 1; i >= 0; i--) if (rain[i].x < wipe) rain.splice(i, 1);
			if (wipe > 1.05 || !rain.length) wipe = -1;
		}
		const drying = !(s.visor && s.rain > 0.02);
		for (let i = rain.length - 1; i >= 0; i--) {
			const d = rain[i];
			d.age += dt;
			if (drying) d.dry += dt / rnd(6, 14); else d.dry = Math.max(0, d.dry - dt * 0.5);
			if (d.age > d.slideAt && d.v === 0) d.v = rnd(0.04, 0.16);
			if (d.v > 0) { d.y -= d.v * dt; d.len = Math.min(0.08, d.len + d.v * dt); d.x += Math.sin(d.age * 3 + d.seed * 9) * 0.002 * dt; }
			if (d.dry >= 1 || d.y < -0.05) rain.splice(i, 1);
		}
	}

	// into the instance buffer: rect (cx, cy, half w, half h), params (type, alpha, dry, seed); -> the count
	function write(bloodAlpha, rainAlpha) {
		let n = 0;
		const put = (cx, cy, hw, hh, type, a, dry, seed) => {
			if (n >= MAX_DROPS) return;
			data.set([cx, cy, hw, hh, type, a, dry, seed], n * 8);
			n++;
		};
		if (bloodAlpha > 0.003) for (const b of blood) {
			const dry = Math.min(1, Math.max(0, (b.age - 3) / 8));
			const fade = Math.min(1, Math.max(0, (b.life - b.age) / 4)) * Math.min(1, b.age * 8);
			if (b.len > b.w * 0.6) {
				const bottom = b.top - 2 * b.w - b.len;
				put(b.x, (b.top + bottom) / 2, b.w * 0.75, (b.top - bottom) / 2, 1, fade * bloodAlpha, dry, b.seed);
			} else put(b.x, b.top - b.w, b.w, b.w, 0, fade * bloodAlpha, dry, b.seed);
		}
		if (rainAlpha > 0.003) for (const d of rain) {
			const a = (1 - d.dry) * Math.min(1, d.age * 6) * rainAlpha;
			if (d.len > d.w) put(d.x, d.y - d.w + (d.len + 2 * d.w) / 2, d.w, (d.len + 2 * d.w) / 2, 3, a, 0, d.seed);
			else put(d.x, d.y, d.w, d.w, 2, a, 0, d.seed);
		}
		return n;
	}

	return {
		data, update, write, splash(deg, n) { for (let i = 0; i < n; i++) addBlood(deg, true); },
		get count() { return blood.length + rain.length; },
		clear() { blood.length = 0; rain.length = 0; wipe = -1; },
	};
}
