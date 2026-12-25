// hud_fx: HUD screen effects as WebGL2 shaders on a transparent full-screen canvas (a HUD widget of the addon, see
// addon.ltx and README.md). A test of what shaders and full-screen animation cost in webui.
//
// Data (pushes, nothing asked):
//   hud_fx.state  { hp, rad, psy, bleed, st, em (s since the emission began, -1 none), em_len, storm, rain, mask,
//                   respi }                                   scripts\webui_hud_fx.script, ~20/s, only on change
//   hud_fx.hit    { a, d (deg from the camera, false - none), k (hit type) }
//   hud_fx.panel  { on }  the settings panel (the addons manager opens it: the view gets the mouse)
//   hud_fx.bench  { on, fx, scale, fps }  hud_fx.perf_reset, hud_fx.perf_req   the bench of the Lua script
//   Without the Lua script (or in a browser) the CSS variables of webui_bridge (--health, --radiation, --psy,
//   --bleeding, --stamina, --emission on <html>) and the SDK event actor_hit (dir, type) drive the same effects.
// The page says hud_fx.ready, and hud_fx.idle {on} when no effect runs / one starts: Lua then hides the view (no
// paints at all) or shows it again. Nothing here takes input: the canvas is pointer-events: none; only the panel,
// while Lua gave the view the mouse.
import bridge from '/kit/js/bridge.js';
import { game } from '/kit/js/game.js';
import { createRenderer } from './gl.js';
import { createDrops } from './drops.js';
import { createPanel, EFFECTS } from './panel.js';
import { createEngineFx } from './engine.js';

const canvas = document.getElementById('fx');
const P = new URLSearchParams(location.search);

// ------------------------------------------------------------------------------------------------- the settings
const DEFAULTS = {
	fx: Object.fromEntries(EFFECTS.map((e) => [e.id, { on: true, k: 1 }])),
	scale: 0.75,          // the canvas resolution, x the view's pixels
	fps: 60,              // at most (the browser makes 60)
	meter: false,         // a small counter in the corner
	engine: false,        // engine effects through the SDK (engine.js): psy double vision, emission shake
};
const LS_KEY = 'hud_fx.settings';
function merge(s) {
	const out = structuredClone(DEFAULTS);
	if (!s || typeof s !== 'object') return out;
	for (const e of EFFECTS) {
		const v = s.fx && s.fx[e.id];
		if (v && typeof v === 'object') out.fx[e.id] = { on: v.on !== false, k: Math.min(2, Math.max(0, Number(v.k) || 0)) };
	}
	if ([1, 0.75, 0.5, 0.35].includes(Number(s.scale))) out.scale = Number(s.scale);
	if ([60, 30, 20].includes(Number(s.fps))) out.fps = Number(s.fps);
	out.meter = !!s.meter;
	out.engine = !!s.engine;
	return out;
}
let settings = merge(null);
let hadLocal = false;
try { const j = localStorage.getItem(LS_KEY); if (j) { settings = merge(JSON.parse(j)); hadLocal = true; } } catch { /* none */ }
let saveTimer = 0;
function saveSettings() {
	try { localStorage.setItem(LS_KEY, JSON.stringify(settings)); } catch { /* full */ }
	// a copy in the save of the game (the addon's storage): survives a wiped browser profile
	clearTimeout(saveTimer);
	saveTimer = setTimeout(() => { if (bridge.inGame) game.storage.set('settings', settings).catch((e) => console.warn('hud_fx: storage.set', e.code || e)); }, 800);
}
// the profile of the browser is shared by the saves; the game's copy only when the browser has none
if (!hadLocal && bridge.inGame) {
	game.storage.get('settings').then((s) => { if (s) { settings = merge(s); applyQuality(); panel.sync(settings); engineFx.set(settings.engine); sendRate(); } })
		.catch((e) => console.warn('hud_fx: storage.get', e.code || e));
}
const engineFx = createEngineFx();
const fxk = (id) => (settings.fx[id] && settings.fx[id].on ? settings.fx[id].k : 0);

// ------------------------------------------------------------------------------------------------- the renderer
let R = null;
try { R = createRenderer(canvas); } catch (e) { console.error(String(e && e.message || e)); }
let dpr = 1;
function applyQuality() {
	dpr = window.devicePixelRatio || 1;
	const scale = bench.on ? bench.scale : settings.scale;
	const w = Math.max(16, Math.round(innerWidth * dpr * scale));
	const h = Math.max(16, Math.round(innerHeight * dpr * scale));
	if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
	wake();
}
addEventListener('resize', applyQuality);

// ------------------------------------------------------------------------------------------------- the state
const S = { hp: 1, rad: 0, psy: 0, bleed: 0, st: 1, em: -1, em_len: 222, storm: 0, rain: 0, mask: 0, respi: 0 };
let luaSeen = false;
bridge.on('hud_fx.state', (m) => {
	luaSeen = true;
	for (const k of Object.keys(S)) if (typeof m[k] === 'number') S[k] = m[k];
	wake();
});
// the CSS variables of webui_bridge (any page has them): the fallback without the Lua script
const cssVar = (n, d) => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)); return Number.isFinite(v) ? v : d; };
new MutationObserver(() => {
	if (luaSeen) return;
	S.hp = cssVar('--health', S.hp); S.rad = cssVar('--radiation', S.rad); S.psy = cssVar('--psy', S.psy);
	S.bleed = cssVar('--bleeding', S.bleed); S.st = cssVar('--stamina', S.st);
	S.em = cssVar('--emission', 0) > 0.5 ? Math.max(S.em, 60) : -1;
	wake();
}).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
// the SDK's hit (with dir and type from the kit) when Lua does not send its own
setTimeout(() => {
	if (luaSeen || !bridge.inGame) return;
	// the kit's actor_hit carries dir (deg from the camera) and type too (null when the hit was not matched)
	try {
		game.on('actor_hit', (e) => {
			if (!e || e.type === 'radiation' || e.type === 'telepatic') return;
			onHit({ a: Number(e.amount) || 0.1, d: typeof e.dir === 'number' ? e.dir : false, k: e.type || 'hit' });
		});
	} catch (e) { console.warn('hud_fx: actor_hit', e); }
}, 3000);

// ------------------------------------------------------------------------------------------------- hits
const HIT_COL = {
	wound: [0.55, 0.02, 0.02], fire_wound: [0.55, 0.02, 0.02], wound_2: [0.55, 0.02, 0.02], strike: [0.5, 0.05, 0.03],
	explosion: [0.85, 0.45, 0.2], burn: [0.95, 0.42, 0.05], light_burn: [0.95, 0.6, 0.15], shock: [0.55, 0.75, 1.0],
	chemical_burn: [0.45, 0.85, 0.1], hit: [0.55, 0.02, 0.02],
};
const hits = [];   // { dir (rad), hasDir, w0, age, col }
const drops = createDrops();
function onHit(m, force) {
	const k = force ? 1 : fxk('hit');
	if (k <= 0) return;
	const a = Number(m.a) || 0;
	const hasDir = typeof m.d === 'number';
	if (hits.length >= 4) hits.shift();
	hits.push({ dir: hasDir ? m.d * Math.PI / 180 : 0, hasDir, w0: Math.min(1, Math.max(0.3, a * 4)) * k, age: 0, col: HIT_COL[m.k] || HIT_COL.hit });
	// a wound throws blood on that side
	if (/wound|strike/.test(m.k || 'hit') && a > 0.04 && fxk('bleed') > 0) drops.splash(hasDir ? m.d : null, Math.min(6, 1 + Math.round(a * 20)));
	wake();
}
bridge.on('hud_fx.hit', onHit);

// ------------------------------------------------------------------------------------------------- the bench / tests
// bench: the Lua bench forces one effect at full strength (or none); test: the panel shows one effect for a while
const bench = { on: false, fx: 'none', scale: 1, fps: 60 };
const test = { id: null, until: 0 };
function forced(id) {
	if (bench.on) return bench.fx === 'all' || bench.fx === id;
	return test.id === id && performance.now() < test.until;
}
const SYNTH = {   // the state an effect shows at full strength
	hit: { hp: 0.25 }, bleed: { bleed: 0.8 }, rad: { rad: 0.8 }, psy: { psy: 0.75, storm: 1 }, stamina: { st: 0.03 },
	emission: { em: 150 }, rain: { rain: 1, mask: 1 }, cond: { respi: 1, st: 0.3 },
};
function stateNow() {
	const s = { ...S };
	if (bench.on || test.id) {
		if (bench.on) Object.assign(s, { hp: 1, rad: 0, psy: 0, bleed: 0, st: 1, em: -1, storm: 0, rain: 0, mask: 0, respi: 0 });
		for (const id of Object.keys(SYNTH)) if (forced(id)) Object.assign(s, SYNTH[id]);
		if (forced('stamina') && forced('cond')) s.st = 0.03;
	}
	return s;
}
let synthHitAt = 0;
// a new bench step starts from nothing (the eased values of the last one would still show for seconds)
function calm() { for (const k of Object.keys(sm)) sm[k] = 0; psyFlash = 0; emFlash = 0; click = 0; }
bridge.on('hud_fx.bench', (m) => {
	bench.on = !!m.on;
	if (bench.on) { bench.fx = String(m.fx || 'none'); bench.scale = Number(m.scale) || 1; bench.fps = Number(m.fps) || 60; }
	hits.length = 0;
	drops.clear();
	calm();
	engineFx.set(!bench.on && settings.engine);   // the bench measures webui alone
	applyQuality();
	perf.reset();
	wake();
});

// ------------------------------------------------------------------------------------------------- the frame
const sm = { vig: 0, rad: 0, psy: 0, stam: 0, em: 0, cond: 0, rain: 0, bleed: 0 };   // shown values, eased
const ease = (key, target, dt, up = 4, down = 1.5) => {
	const r = target > sm[key] ? up : down;
	sm[key] += (target - sm[key]) * (1 - Math.exp(-dt * r));
	if (Math.abs(sm[key] - target) < 0.001) sm[key] = target;
	return sm[key];
};
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let t = 0, breathPh = 0, heartPh = 0, condPh = 0;
let click = 0, nextClick = 0, psyFlash = 0, psySeed = 0, nextPsy = 0, emFlash = 0, nextEm = 0;
const frame = { drops: { n: 0, data: drops.data }, screen: true, shake: [0, 0], hits: [] };
const poisson = (rate) => -Math.log(1 - Math.random()) / Math.max(rate, 1e-6);

// the emission's strength over its course (surge_manager: impact ~47 s, quakes from 80 s, the wave near the end)
function emCurve(sec, len) {
	if (sec < 0) return 0;
	if (sec > len + 8) return 0;
	if (sec > len) return 1 - (sec - len) / 8;
	if (sec < 47) return 0.25 * sec / 47;
	return 0.25 + 0.75 * Math.min(1, (sec - 47) / Math.max(1, len - 47 - 30));
}

function step(dt) {
	t += dt;
	const s = stateNow();
	const now = performance.now();
	// the damage vignette: low health; hits fade out
	const kHit = forced('hit') ? 1 : fxk('hit');
	ease('vig', kHit * smooth(0.65, 0.1, s.hp) * 0.9, dt);
	heartPh += dt * (1.1 + 1.2 * smooth(0.6, 0.1, s.hp));
	const hb = heartPh % 1;
	const heart = Math.exp(-hb * 9) + 0.6 * Math.exp(-Math.abs(hb - 0.28) * 14);
	if (bench.on && forced('hit') && now > synthHitAt) { synthHitAt = now + 700; onHit({ a: 0.2, d: (now / 7) % 360 - 180, k: 'fire_wound' }, true); }
	for (let i = hits.length - 1; i >= 0; i--) { hits[i].age += dt; if (hits[i].age > 1.6) hits.splice(i, 1); }
	frame.hits = hits.map((h) => ({ dir: h.dir, hasDir: h.hasDir, col: h.col, w: h.w0 * Math.exp(-h.age / 0.4) * Math.min(1, h.age * 30 + 0.3) }));
	// radiation: grain with the dose, Geiger clicks (Poisson, rate with the dose)
	const kRad = forced('rad') ? 1 : fxk('rad');
	const rad = ease('rad', kRad * Math.min(1, s.rad * 1.6), dt, 2, 0.8);
	if (rad > 0.01 && now >= nextClick) { click = 1; nextClick = now + 1000 * poisson(2 + 30 * rad); }
	click *= Math.exp(-dt / 0.05);
	// psy: the field, a psi storm on top; flashes now and then above 0.3
	const kPsy = forced('psy') ? 1 : fxk('psy');
	const psy = ease('psy', kPsy * Math.min(1, s.psy * 1.4 + (s.storm ? 0.35 : 0)), dt, 1.5, 0.7);
	if (psy > 0.3 && now >= nextPsy) {
		if (nextPsy) { psyFlash = Math.min(1, 0.5 + psy); psySeed = Math.random(); }
		nextPsy = now + 1000 * poisson(0.1 + 0.5 * (psy - 0.3));
	}
	psyFlash *= Math.exp(-dt / 0.3);
	if (!bench.on) engineFx.psy(psy, now);
	// stamina: breathing at the edges, faster when spent
	const kSt = forced('stamina') ? 1 : fxk('stamina');
	const stam = ease('stam', kSt * smooth(0.4, 0.02, s.st) * 0.8, dt, 2, 0.6);
	breathPh += dt * (0.3 + 0.5 * smooth(0.4, 0.0, s.st)) * Math.PI * 2;
	const breath = 0.5 - 0.5 * Math.cos(breathPh);
	// emission: the glow, flashes more often as it grows, a hint of shake after the impact
	const kEm = forced('emission') ? 1 : fxk('emission');
	const em = ease('em', kEm * emCurve(s.em, s.em_len) * 0.85, dt, 0.8, 0.5);
	if (em > 0.05 && now >= nextEm) {
		if (nextEm) { emFlash = Math.min(1, 0.3 + em); if (!bench.on) engineFx.emFlash(em); }
		nextEm = now + 1000 * poisson(0.08 + 0.6 * em);
	}
	emFlash *= Math.exp(-dt / 0.25);
	if (!bench.on) engineFx.distort(psy, em, now);
	const shakeA = em > 0.3 ? (em - 0.3) * 0.006 * (0.5 + emFlash) : 0;
	frame.shake[0] = shakeA * Math.sin(t * 37.1) * Math.sin(t * 3.3);
	frame.shake[1] = shakeA * Math.sin(t * 29.7 + 1.3) * Math.sin(t * 2.1);
	// condensation: a respirator on, more fog when out of breath
	const kCond = forced('cond') ? 1 : fxk('cond');
	const cond = ease('cond', kCond * (s.respi ? 0.35 + 0.5 * smooth(0.7, 0.05, s.st) : 0), dt, 0.6, 0.4);
	condPh += dt * (0.3 + 0.5 * smooth(0.6, 0.0, s.st)) * Math.PI * 2;
	const condBreath = Math.pow(Math.max(0, Math.sin(condPh)), 2);
	// the drops
	const kBleed = forced('bleed') ? 1 : fxk('bleed');
	const kRain = forced('rain') ? 1 : fxk('rain');
	drops.update(dt, { bleed: kBleed > 0 ? Math.min(1, s.bleed * 1.3) * Math.min(1.5, kBleed) : 0, rain: s.rain * kRain, visor: !!s.mask && kRain > 0 });
	frame.drops.n = drops.write(Math.min(1, kBleed), Math.min(1, kRain));

	Object.assign(frame, { t, vig: sm.vig, heart, rad, click: click * rad, psy, psyFlash: psyFlash * kPsy, psySeed, stam, breath, em, emFlash: emFlash * em, cond, condBreath });
	const any = sm.vig > 0.002 || frame.hits.length > 0 || rad > 0.002 || psy > 0.002 || frame.psyFlash > 0.002 || stam > 0.002 || em > 0.002 || cond > 0.002;
	frame.screen = any || (bench.on && bench.fx === 'clear');
	return any || frame.drops.n > 0;
}

// ------------------------------------------------------------------------------------------------- the loop
// requestAnimationFrame only while something shows; at most settings.fps; idle -> cleared once, Lua hides the view
const perf = {
	frames: 0, js: 0, since: performance.now(),
	reset() { this.frames = 0; this.js = 0; this.since = performance.now(); R && R.gpuMs(true); },
	read() {
		const secs = Math.max(0.001, (performance.now() - this.since) / 1000);
		const g = R ? R.gpuMs(false) : null;
		return { fps: this.frames / secs, js: this.frames ? this.js / this.frames : 0, gpu: g, canvas: `${canvas.width}x${canvas.height}` };
	},
};
let raf = 0, last = 0, lastDraw = 0, idle = true, idleSince = 0, cleared = true;
function setIdle(on) {
	if (on === idle) return;
	idle = on;
	bridge.send('hud_fx.idle', { on });
}
function wake() {
	if (!raf && R) { last = performance.now(); raf = requestAnimationFrame(loop); }
}
function loop(now) {
	raf = 0;
	const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
	last = now;
	const fps = bench.on ? bench.fps : settings.fps;
	const t0 = performance.now();
	const live = step(dt);
	const benchDraw = bench.on && bench.fx !== 'none' && bench.fx !== 'idle';
	if (live || benchDraw) {
		setIdle(false);
		idleSince = 0;
		if (now - lastDraw >= 1000 / fps - 3) {
			lastDraw = now;
			R.draw(frame);
			cleared = false;
			perf.frames++;
			perf.js += performance.now() - t0;
		}
		raf = requestAnimationFrame(loop);
	} else {
		if (!cleared) { R.clear(); cleared = true; }
		// a moment idle before Lua hides the view (the last cleared frame has to reach the screen)
		if (!idleSince) idleSince = now;
		if (now - idleSince > 500 && !panelOpen) setIdle(true);
		else raf = requestAnimationFrame(loop);
	}
	meterTick(now);
}

// ------------------------------------------------------------------------------------------------- the meter
const meter = document.getElementById('meter');
let meterAt = 0;
function meterTick(now) {
	if (!settings.meter && !panelOpen) { if (!meter.hidden) meter.hidden = true; return; }
	if (now - meterAt < 500) return;
	meterAt = now;
	const p = perf.read();
	const txt = `hud_fx ${p.fps.toFixed(0)} fps · js ${p.js.toFixed(2)} ms${p.gpu != null ? ` · gpu ${p.gpu.toFixed(2)} ms` : ''} · ${p.canvas} · drops ${drops.count}`;
	meter.hidden = !settings.meter;
	if (meter.textContent !== txt) meter.textContent = txt;
	panel.perf(txt, { ...S, luaSeen });
	if (!bench.on) perf.reset();   // the bench reads its own span
}

// ------------------------------------------------------------------------------------------------- the panel
let panelOpen = false;
const panel = createPanel(document.getElementById('panel'), {
	settings: () => settings,
	change(next) { const f = settings.fps; settings = merge(next); saveSettings(); applyQuality(); engineFx.set(!bench.on && settings.engine); if (settings.fps !== f) sendRate(); },
	test(id) { test.id = id; test.until = performance.now() + 4000; hits.length = 0; if (id === 'hit') onHit({ a: 0.3, d: 90, k: 'fire_wound' }, true); setTimeout(() => { if (test.until <= performance.now()) test.id = null; wake(); }, 4100); wake(); },
	bench() { bridge.send('hud_fx.bench_start'); },
	done() { bridge.send('hud_fx.panel_done'); },
	renderer: R ? R.info : null,
});
bridge.on('hud_fx.panel', (m) => {
	panelOpen = !!m.on;
	panel.show(panelOpen, !!m.dev);
	if (panelOpen) { setIdle(false); wake(); meterAt = 0; }
});
bridge.on('hud_fx.perf_reset', () => perf.reset());
bridge.on('hud_fx.perf_req', () => { const p = perf.read(); bridge.send('hud_fx.perf', { fps: +p.fps.toFixed(1), js: +p.js.toFixed(3), gpu: p.gpu, canvas: p.canvas }); });

// ------------------------------------------------------------------------------------------------- start
applyQuality();
panel.sync(settings);
engineFx.set(settings.engine);
if (R) console.log(`hud_fx: WebGL2 on ${R.info.renderer}, GPU timer ${R.info.gpuTimer ? 'yes' : 'no'}, canvas ${canvas.width}x${canvas.height}`);
// (with the idle state: Lua may have missed the hud_fx.idle that went before it heard the page)
bridge.send('hud_fx.ready', { v: 1, gl: !!R, idle });
bridge.on('hud_fx.ping', () => { bridge.send('hud_fx.ready', { v: 1, gl: !!R, idle }); sendRate(); });
// the FPS limit on the engine's side too (webui.frame_rate of the view: CEF makes no frames above it)
function sendRate() { bridge.send('hud_fx.rate', { fps: settings.fps }); }
sendRate();

// ------------------------------------------------------------------------------------------------- a plain browser
// No game: a stand-in for the Lua script. ?demo=1 cycles the effects; ?panel=1 opens the panel; ?fx=psy forces one.
if (!bridge.inGame) {
	document.documentElement.classList.add('fx-preview');
	window.hudFx = { S, frame, sm, settings: () => settings, hit: onHit, bench: (fx, scale = 1, fps = 60) => bridge.emit({ type: 'hud_fx.bench', on: !!fx, fx, scale, fps }), perf };
	if (P.get('panel')) bridge.emit({ type: 'hud_fx.panel', on: true });
	if (P.get('fx')) bridge.emit({ type: 'hud_fx.bench', on: true, fx: P.get('fx'), scale: Number(P.get('scale')) || settings.scale, fps: 60 });
	if (P.get('demo')) {
		const scenes = [
			['hit', () => { S.hp = 0.3; onHit({ a: 0.25, d: Math.random() * 360 - 180, k: 'fire_wound' }); }],
			['bleed', () => { S.bleed = 0.7; }], ['rad', () => { S.rad = 0.7; }], ['psy', () => { S.psy = 0.7; }],
			['stamina', () => { S.st = 0.02; }], ['emission', () => { S.em = 150; }], ['rain', () => { S.rain = 1; S.mask = 1; }],
			['cond', () => { S.respi = 1; S.st = 0.3; }],
		];
		let i = 0;
		const next = () => {
			Object.assign(S, { hp: 1, rad: 0, psy: 0, bleed: 0, st: 1, em: -1, storm: 0, rain: 0, mask: 0, respi: 0 });
			const [name, fn] = scenes[i++ % scenes.length];
			fn();
			document.title = `hud_fx: ${name}`;
			wake();
		};
		next();
		setInterval(next, 5000);
		setInterval(() => { if (S.hp < 0.5) onHit({ a: 0.2, d: Math.random() * 360 - 180, k: 'fire_wound' }); }, 900);
	}
}
