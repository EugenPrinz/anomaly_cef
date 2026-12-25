// item_view in a plain browser: the state of a few things as webui_item_view.script made it from the configs of the
// game (tests/item_view_test.lua writes it), a pretend backpack and a stand-in for the 3D model: boxes on a canvas,
// drawn with the camera the page sends - so the lines are seen to follow the parts. Not used in the game.
// ?mech=0 no mechanic, ?items=0 an empty backpack, ?many=1 a full one, ?way=hud|fit the other ways,
// ?lang=en; the letter has no model here
import { rows as axes } from './camera.js';

const q = new URLSearchParams(location.search);
const data = await (await fetch(new URL('./mock_data.json', import.meta.url))).json();
const TAN = { studio: Math.tan(Math.PI / 18), fit: Math.tan(Math.PI / 18), hud: Math.tan(83 * Math.PI / 360) };
const things = q.get('items') === '0' ? [] : data.items;
const states = new Map(data.states.map((s) => [s.id, s]));
if (q.get('many')) for (let i = 0; i < 8; i++) for (const e of data.items.slice(0, 17)) { const id = 1000 + things.length; things.push({ ...e, id, slot: undefined, belt: undefined }); states.set(id, { ...states.get(e.id), id }); }
things.sort((a, b) => (q.get('many') ? data.items.findIndex((x) => x.kind === a.kind) - data.items.findIndex((x) => x.kind === b.kind) : 0));
let way = q.get('way') || 'studio', cur = things[0]?.id, cam = null, model = true, timer = 0, spin = null, busy = false;
if (q.get('mech') === '0') for (const s of states.values()) { delete s.mechanic; for (const u of Array.isArray(s.upgrades) ? s.upgrades : []) { delete u.price; delete u.why; if (u.state === 'ready' || u.state === 'refused') u.state = 'view'; } }

const sizes = { wpn_ak74: { x: 0.08, y: 0.27, z: 0.95 }, wpn_lr300: { x: 0.08, y: 0.26, z: 0.84 }, wpn_fort: { x: 0.035, y: 0.14, z: 0.2 }, novice_outfit: { x: 0.5, y: 0.22, z: 0.42 }, helm_resp: { x: 0.24, y: 0.27, z: 0.3 }, bread: { x: 0.24, y: 0.1, z: 0.11 },
	wpn_knife: { x: 0.02, y: 0.05, z: 0.3 }, prt_w_barrel_1: { x: 0.03, y: 0.03, z: 0.5 }, letter_memoirs_1_of_2: null };
const sizeOf = (s) => (s.sec in sizes ? sizes[s.sec] : { x: 0.09, y: 0.1, z: 0.09 });
const on = (id) => states.get(cur).slots?.find?.((s) => s.id === id)?.on;
const anchors = (s) => ({ sc: { x: 0, y: s.y * 0.33, z: -s.z * 0.02 }, sl: { x: 0, y: s.y * 0.17, z: s.z * 0.47 }, gl: { x: 0, y: -0.02, z: s.z * 0.2 }, mag: { x: 0, y: -s.y * 0.3, z: s.z * 0.02 } });

// ---- the stand-in model
const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
document.documentElement.insertBefore(canvas, document.body) // under the page, over the backdrop of the kit;
function boxes() {
	const s = sizeOf(states.get(cur)), X = s.x, Y = s.y, Z = s.z;
	if (!states.get(cur).gun) return [[0, 0, 0, X, Y * 0.8, Z, '#6d7461'], [0, Y * 0.45, 0, X * 0.7, Y * 0.1, Z * 0.7, '#8a7a4c'], [X * 0.1, 0, Z * 0.49, X * 0.5, Y * 0.4, Z * 0.02, '#a34f36']];
	const b = [[0, Y * 0.17, Z * 0.3, X * 0.25, Y * 0.08, Z * 0.36, '#5b6066'], [0, Y * 0.12, Z * 0.02, X * 0.5, Y * 0.3, Z * 0.3, '#6a6f75'], [0, Y * 0.1, Z * 0.24, X * 0.6, Y * 0.2, Z * 0.18, '#7d5c3b'],
		[0, -Y * 0.27, Z * 0.02, X * 0.35, Y * 0.46, Z * 0.09, '#4a4e53'], [0, -Y * 0.2, -Z * 0.14, X * 0.35, Y * 0.34, Z * 0.06, '#7d5c3b'], [0, 0, -Z * 0.33, X * 0.45, Y * 0.32, Z * 0.34, '#7d5c3b']];
	if (on('sl')) b.push([0, Y * 0.17, Z * 0.55, X * 0.5, Y * 0.14, Z * 0.18, '#33373b']);
	if (on('sc')) b.push([0, Y * 0.42, -Z * 0.02, X * 0.5, Y * 0.2, Z * 0.2, '#2f3337']);
	return b;
}
function draw() {
	const W = innerWidth, H = innerHeight, g = canvas.getContext('2d');
	if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
	g.clearRect(0, 0, W, H);
	if (!cam || !model || !cur || !sizeOf(states.get(cur))) return;
	const R = axes(cam.yaw, cam.pitch), k = H / 2 / TAN[way], faces = [];
	const pt = (x, y, z) => [cam.px + R[0][0] * x + R[1][0] * y + R[2][0] * z, cam.py + R[0][1] * x + R[1][1] * y + R[2][1] * z, Math.max(cam.dist + R[0][2] * x + R[1][2] * y + R[2][2] * z, 0.01)];
	for (const [cx, cy, cz, sx, sy, sz, color] of boxes()) {
		for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
			const n = R[a].map((v) => v * s);
			const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const o = [0, 0, 0]; o[a] = s; o[(a + 1) % 3] = u; o[(a + 2) % 3] = v; return pt(cx + o[0] * sx / 2, cy + o[1] * sy / 2, cz + o[2] * sz / 2); });
			const m = c.reduce((p, v) => [p[0] + v[0] / 4, p[1] + v[1] / 4, p[2] + v[2] / 4], [0, 0, 0]);
			if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] >= 0) continue;
			faces.push({ z: m[2], c, color, l: 0.35 + 0.65 * Math.max(0, -n[0] * 0.4 + n[1] * 0.6 - n[2] * 0.6) });
		}
	}
	for (const f of faces.sort((a, b) => b.z - a.z)) {
		g.beginPath();
		f.c.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](W / 2 + p[0] * k / p[2], H / 2 - p[1] * k / p[2]));
		g.closePath();
		const v = [1, 3, 5].map((i) => Math.round(parseInt(f.color.slice(i, i + 2), 16) * f.l));
		g.fillStyle = g.strokeStyle = `rgb(${v})`;
		g.fill(); g.stroke();
	}
}

// ---- the pretend game
export function mock(m, emit) {
	if (!m.type.startsWith('item_view.')) return;
	const kind = m.type.slice(10);
	const say = (k, d) => emit({ type: `item_view.${k}`, ...d });
	const items = () => say('items', { list: things, cur });
	const show = (moved) => {
		const s = states.get(cur);
		if (moved) say('cur', { cur }); else items();
		if (!s) return say('stage', { backend: way, backends: ['studio', 'fit', 'hud'] });
		const size = sizeOf(s);
		if (!size) { say('stage', { backend: way, backends: ['studio', 'fit', 'hud'], failed: true, way: true, sec: s.sec }); draw(); return say('item', s); }
		say('stage', { backend: way, backends: ['studio', 'fit', 'hud'], tan: TAN[way], fill: 0.88, size, gun: s.gun, anchors: s.gun && anchors(size), all_bones: way === 'fit' || undefined, screen: { w: 2560, h: 1440 } });
		setTimeout(() => say('model', { ready: true }), 250);
		say('item', s);
	};
	const done = (op, ok, why, change) => { busy = true; setTimeout(() => { busy = false; if (ok) { change?.(); items(); say('item', states.get(cur)); draw(); } say('result', { op, ok, why }); }, 350); };
	const swap = (s, info, opt) => { const after = opt.after; opt.after = s.stats; s.stats = after; info.on = opt === info.on ? undefined : info.on; };
	const s = states.get(cur);
	if (kind === 'ready') { say('shown', { lang: q.get('lang') || 'ru' }); show(); }
	else if (kind === 'cam') { if (!spin) { cam = m; draw(); } }
	else if (kind === 'select') { cur = m.id; show(true); }
	else if (kind === 'attach' || kind === 'detach') {
		if (busy) return say('result', { op: kind, ok: false, why: 'busy' });
		const info = s.slots.find((x) => x.id === m.slot);
		const opt = kind === 'attach' ? info.options.find((o) => o.id === m.id) : info.on;
		done(kind, !!opt, 'gone', () => {
			swap(s, info, opt);
			if (kind === 'attach') { info.on = opt; info.options = info.options.filter((o) => o !== opt); opt.have = 0; }
			else { info.on = undefined; info.options.push({ ...opt, have: 1, id: opt.id ?? 900 }); }
		});
	} else if (kind === 'unload') done('unload', s.mag.count > 0, 'empty', () => { s.mag.count = 0; });
	else if (kind === 'upgrade') { const u = s.upgrades.find((x) => x.sec === m.section); done('upgrade', !!u, 'refused', () => { u.state = 'installed'; s.stats = u.after; delete u.after; s.money -= u.price; }); }
	else if (kind === 'backend') { way = m.name; show(); }
	else if (kind === 'model') { model = m.on; draw(); }
	else if (kind === 'stats') {
		clearInterval(timer);
		if (m.on) timer = setInterval(() => say('engine', { fps: 141, ms: 7.09, max: 9.4 + Math.random(), paint: 'gpu', paint_ms: 0.42 }), 500);
	} else if (kind === 'bench') {
		const ph = ['none', 'page', 'model', 'both'];
		const was = cam;
		const go = (i) => {
			clearInterval(spin); spin = null;
			if (i > 3) {
				model = true; draw();
				return say('bench_done', { backend: way, w: 2560, h: 1440, rows: [{ phase: 'none', fps: 171.2, ms: 5.84, p95: 6.4, max: 7.1 }, { phase: 'page', fps: 160.1, ms: 6.25, p95: 7.9, max: 9.2, paints: 201 }, { phase: 'model', fps: 158.4, ms: 6.31, p95: 6.9, max: 7.7 }, { phase: 'both', fps: 147.9, ms: 6.76, p95: 8.4, max: 10.1, paints: 236 }] });
			}
			model = i >= 2; draw();
			say('bench', { phase: ph[i], i: i + 1, n: 4, ms: 1000 });
			if (i === 2 && was) { const t0 = performance.now(); spin = setInterval(() => { cam = { ...was, yaw: was.yaw + (performance.now() - t0) * 0.045 }; draw(); }, 16); }
			setTimeout(go, 1000, i + 1);
		};
		go(0);
	} else if (kind === 'close') { say('hidden'); cam = null; draw(); }
}
