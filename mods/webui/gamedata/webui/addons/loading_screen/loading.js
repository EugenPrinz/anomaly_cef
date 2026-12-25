// [ext:webui] loading_screen: the core of the page. The engine opens this page hidden before any load, shows it at
// the start of a load and sends load.* messages from the load stages (README.md has the format). The core:
//   - keeps the state of the load and the progress estimate (learnt from the past loads, never backwards);
//   - picks the theme (settings / ?theme=) and feeds it: begin, stage, level, art, tip, phase, frame, outro;
//   - runs the WebGL effect layer (fx.js) and measures the page's frame rate while a load runs;
//   - plays the outro (the theme's own) and tells the engine when it is done (load.done).
// Opened in a plain browser (no window.webui) or with ?demo it plays a made-up load in a loop.

import { TIPS, TEXT, STAGE_IDS_17, STAGE_NAMES } from './tips.js';
import { LEVELS } from './levels.js';
import { FX } from './fx.js';
import { readSettings } from './store.js';
import zone from './themes/zone.js';
import pda from './themes/pda.js';
import terminal from './themes/terminal.js';
import map from './themes/map.js';

const THEMES = { zone, pda, terminal, map };
const $ = (id) => document.getElementById(id);
const body = document.body;
const app = $('app');
const fpsBox = $('fps');

const params = new URLSearchParams(location.search);
const bridge = window.webui && typeof window.webui.on === 'function' ? window.webui : null;
const DEMO = !bridge || params.has('demo');
const STORE = 'webui.loading_screen.v1';
const LAST_LEVEL = 'webui.loading_screen.last_level';

let settings = readSettings();
let L = null;          // the load being shown, null between loads
// the engine gives the browser the language of the game (kit/js/lang.js); load.begin says it once more
let lang = /^(ru|uk)/i.test(params.get('lang') || navigator.language || '') ? 'rus' : 'eng';
let theme = null, themeId = '';
const fx = new FX($('fx'));

// ---------------------------------------------------------------- the learnt profile of a load

// P[i]: the share of the load time at which stage i started (P[0] = 0), P[N + 1] - the precache frames started; the
// load ends at 1 (the press-any-key moment, or load.end without it). total - the load time, ms.
function defaultProfile(n) {
	const at = [];
	for (let i = 0; i <= n + 1; i++) at.push(0.9 * i / (n + 1));
	return { at, total: 25000, n: 0 };
}

function readStore() {
	try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { return {}; }
}

function loadProfile(n) {
	const p = readStore()[`s${n}`];
	if (p && Array.isArray(p.at) && p.at.length === n + 2 && p.total > 0) return p;
	return defaultProfile(n);
}

// the times of this load blended into the profile (a recent load weighs 40%); the demo never teaches it
function learn(load, endMs) {
	if (DEMO || !(endMs > 500)) return;
	const n = load.stages, old = load.profile, at = [0];
	for (let i = 1; i <= n + 1; i++) {
		const ms = i <= n ? load.marks[i] : load.preAt;
		const f = ms > 0 ? Math.min(ms / endMs, 1) : null;
		const prev = old.at[i];
		const v = f == null ? prev : old.n ? prev * 0.6 + f * 0.4 : f;
		at.push(Math.max(v, at[i - 1]));
	}
	const total = old.n ? old.total * 0.6 + endMs * 0.4 : endMs;
	const store = readStore();
	store[`s${n}`] = { at: at.map((v) => +v.toFixed(4)), total: Math.round(total), n: Math.min(old.n + 1, 50) };
	try { localStorage.setItem(STORE, JSON.stringify(store)); } catch { /* no storage: the default next time */ }
}

function target(t) {
	if (L.phase === 'wait' || L.phase === 'done') return 1;
	const n = L.stages, P = L.profile.at, T = L.profile.total;
	let lo, hi, since;
	if (L.phase === 'precache') {
		lo = P[n + 1]; hi = 1; since = t - L.preAt - L.t0;
		if (L.preTotal > 0) lo += (hi - lo) * 0.9 * Math.min(Math.max(1 - L.preLeft / L.preTotal, 0), 1);
	} else {
		const s = Math.min(L.stage, n);
		lo = P[s]; hi = P[s + 1]; since = t - L.stageAt;
	}
	// toward the start of the next stage, slower and slower: it never gets there before the engine says so
	const d = Math.max(250, (hi - lo) * T);
	return lo + (hi - lo) * 0.92 * (1 - Math.exp(-since / d));
}

// ---------------------------------------------------------------- texts and the context the themes get

const T = () => TEXT[lang] || TEXT.eng;
const pick = (o) => (o ? o[lang] || o.eng || '' : '');

// the game's markup: %c[color] dropped, a literal \n is a line break
function gameText(s) {
	return String(s ?? '').replace(/%c\[[^\]]*\]/g, '').replace(/\\n/g, '\n').trim();
}

function stageTitle(s) {
	if (s === 'pre') return T().precache;
	if (s === 'ready') return T().ready;
	if (s < 1) return T().start;
	const t = (L.titleOf && L.titleOf[s]) || (L.titles && L.titles[s - 1]);
	if (t) return gameText(t);
	if (L.stages === 17) {
		const name = pick(STAGE_NAMES)[STAGE_IDS_17[s - 1]];
		if (name) return name;
	}
	return T().stage(s, L.stages);
}

function levelInfo() {
	const id = String(L.level || '').toLowerCase();
	const known = LEVELS[id];
	const prevId = L.prev && L.prev !== id ? L.prev : '';
	const prev = LEVELS[prevId];
	return {
		id, known: !!known,
		title: gameText(L.levelTitle) || pick(known && known.name) || id,
		line: pick(known && known.line),
		rect: known ? known.rect : null,
		kind: L.kind === 'new' ? T().new : L.from === 'level' && !L.save ? T().transition : L.save ? T().save : T().load,
		save: L.save ? gameText(L.save) : '',
		prev: prevId, prevTitle: pick(prev && prev.name), prevRect: prev ? prev.rect : null,
	};
}

const ctx = {
	get lang() { return lang; },
	get load() { return L; },
	T, gameText, stageTitle, levelInfo, fx, params,
	// a DOM template of our own (no data in it) under a root; the data goes in with textContent
	build(root, html) { root.innerHTML = html; return (s) => root.querySelector(s); },
	since: () => (L ? performance.now() - L.t0 : 0),
};

// ---------------------------------------------------------------- the theme

function chooseTheme() {
	let id = params.get('theme') || settings.theme;
	if (id === 'random') {
		const ids = Object.keys(THEMES).filter((k) => k !== themeId);
		id = ids[Math.floor(Math.random() * ids.length)];
	}
	return THEMES[id] ? id : 'zone';
}

function call(fn, ...a) {
	try { if (theme && theme[fn]) return theme[fn](...a); }
	catch (e) { console.log(`loading_screen: ${themeId}.${fn}: ${e.message}`); }
	return undefined;
}

function useTheme(id, fresh = false) {
	if (theme && themeId === id && !fresh) return;
	call('unmount');
	body.appendChild(fx.canvas); // out of the old theme's DOM before it goes
	app.textContent = '';
	const root = document.createElement('div');
	root.className = `theme t-${id}`;
	app.appendChild(root);
	theme = THEMES[id];
	themeId = id;
	body.dataset.theme = id;
	fx.setMode('none');
	call('mount', root, ctx);
}

// ---------------------------------------------------------------- the level picture (shared by the themes)

let artUrl = '';
function setArt(url) {
	if (!url || url === artUrl) return;
	artUrl = url;
	const img = new Image();
	img.onload = () => {
		if (artUrl !== url) return;
		const done = () => { if (artUrl === url) call('art', url); };
		img.decode ? img.decode().then(done, done) : done();
	};
	img.onerror = () => { if (artUrl === url) artUrl = ''; };
	img.src = url;
}

function artFor(m) {
	if (m.logo) return `/tex/${String(m.logo).replace(/\\/g, '/').replace(/\.(dds|png)$/i, '').toLowerCase()}.png`;
	if (m.level) return `/tex/intro/intro_${String(m.level).toLowerCase()}_1.png`;
	return '';
}

// ---------------------------------------------------------------- tips

function shuffle(a) {
	for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
	return a;
}

function tipList() {
	const own = settings.own_tips === false ? [] :
		shuffle((TIPS[lang] || TIPS.eng).map((text) => ({ head: T().addon_tip, text, game: false })));
	return L.gameTip ? [L.gameTip, ...own] : own;
}

function nextTip(first) {
	const list = L.tips;
	if (!list.length) return;
	L.tipIndex = first ? 0 : (L.tipIndex + 1) % list.length;
	L.tipAt = performance.now();
	call('tip', list[L.tipIndex], first);
}

// ---------------------------------------------------------------- the frame rate of the page during a load

function fpsTick(t) {
	const f = L.fps;
	if (f.last) {
		const dt = t - f.last;
		f.worst = Math.max(f.worst, dt);
		if (dt > 50) f.long++;
	}
	f.last = t;
	f.frames++;
	f.secFrames++;
	if (!f.secAt) f.secAt = t;
	if (t - f.secAt >= 1000) {
		const fps = f.secFrames * 1000 / (t - f.secAt);
		f.perSec.push(fps);
		f.secAt = t; f.secFrames = 0;
		if (body.classList.contains('debug')) {
			fpsBox.textContent = `${themeId}  page ${fps.toFixed(0)} fps   min ${Math.min(...f.perSec).toFixed(0)}   ` +
				`worst ${f.worst.toFixed(0)} ms   ${((t - L.t0) / 1000).toFixed(1)} s`;
		}
	}
}

function report(endMs, ok) {
	const f = L.fps, secs = f.perSec;
	const avg = secs.length ? secs.reduce((a, b) => a + b, 0) / secs.length : 0;
	const stages = [];
	for (let i = 1; i <= L.stages; i++) if (L.marks[i] != null) stages.push(`${i}:${Math.round(L.marks[i])}`);
	const stats = {
		type: 'load.stats', ok, theme: themeId, ms: Math.round(endMs), frames: f.frames, fps_avg: +avg.toFixed(1),
		fps_min: secs.length ? +Math.min(...secs).toFixed(1) : 0, worst_ms: Math.round(f.worst), long_frames: f.long,
		stages: L.stages, precache_ms: L.preAt ? Math.round(L.preAt) : 0, learnt: L.profile.n, webgl: fx.ok && fx.enabled,
	};
	console.log(`loading_screen: load ${stats.ms} ms (ok ${ok}, theme ${themeId}, webgl ${stats.webgl}), page ` +
		`${stats.fps_avg} fps avg, ${stats.fps_min} min, worst frame ${stats.worst_ms} ms, frames over 50 ms ` +
		`${stats.long_frames}; stage starts ms ${stages.join(' ')}; precache at ${stats.precache_ms} ms; ` +
		`profile from ${stats.learnt} loads`);
	if (bridge && !DEMO) bridge.send(stats);
}

// ---------------------------------------------------------------- the messages of the engine

let outroTimer = 0;
function begin(m) {
	clearTimeout(outroTimer);
	clearTimeout(primeTimer);
	gone = false;
	settings = readSettings();
	fx.setEnabled(settings.fx !== false && !params.has('nofx'));
	lang = m.lang === 'rus' || m.lang === 'ukr' ? 'rus' : m.lang ? 'eng' : lang;
	document.documentElement.lang = lang === 'rus' ? 'ru' : 'en';
	const t = performance.now();
	const n = Math.max(1, m.stages | 0 || 17);
	let prev = '';
	try { prev = localStorage.getItem(LAST_LEVEL) || ''; } catch { /* none */ }
	if (m.prev) prev = m.prev;
	L = {
		t0: t, stages: n, stage: 0, stageAt: t, phase: 'stages', from: m.from || 'menu', kind: m.kind || 'load',
		save: m.kind !== 'new' && m.save && m.save !== 'all' ? m.save : '', level: m.level || '', levelTitle: m.level_title || '',
		prev: m.from === 'level' || m.prev ? String(prev).toLowerCase() : '',
		titles: Array.isArray(m.titles) ? m.titles : null, titleOf: {}, marks: [], preAt: 0, preLeft: 0, preTotal: 0,
		profile: loadProfile(n), shown: 0, learnt: false, gameTip: null, tips: [], tipIndex: 0, tipAt: t, header: '',
		fps: { frames: 0, worst: 0, last: 0, secFrames: 0, secAt: 0, perSec: [], long: 0 }, painted: false,
	};
	// the primed theme is already on the page: its background is the first frame (no remount, nothing to wait for)
	const want = params.get('theme') || settings.theme;
	useTheme(want === 'random' && primed ? primed : chooseTheme());
	primed = '';
	body.className = m.debug || params.has('dbg') ? 'debug' : '';
	fpsBox.textContent = '';
	artUrl = '';
	fx.canvas.style.visibility = 'hidden'; // the effects join after the first frame
	afterPaint(() => {
		if (!L || L.t0 !== t) return;
		L.painted = true;
		fx.canvas.style.visibility = '';
		if (bridge && !DEMO) bridge.send({ type: 'load.shown', ms: Math.round(performance.now() - t) });
	});
	call('begin', levelInfo());
	setArt(artFor(m));
	L.tips = tipList();
	nextTip(true);
	call('stage', { s: 0, n, title: stageTitle(0), ms: 0 });
}

function handle(m) {
	if (typeof m === 'string') { try { m = JSON.parse(m); } catch { return; } }
	if (!m || typeof m.type !== 'string' || !m.type.startsWith('load.')) return;
	if (m.type === 'load.begin') { begin(m); return; }
	if (m.type === 'load.hidden') {
		gone = true; // before the way out has ended (a slow page): outro primes then
		if (!L) { clearTimeout(primeTimer); prime(); }
		return;
	}
	if (!L) begin({ stages: m.stages });  // a missed begin: start from what we have
	const t = performance.now();
	switch (m.type) {
		case 'load.stage': {
			const s = Math.max(1, m.stage | 0);
			if (m.stages > 0 && m.stages !== L.stages) { L.stages = m.stages | 0; L.profile = loadProfile(L.stages); }
			if (m.title) L.titleOf[s] = m.title;
			if (s > L.stage) {
				for (let i = L.stage + 1; i <= s; i++) L.marks[i] = t - L.t0;
				L.stage = s; L.stageAt = t;
				if (L.phase === 'stages') call('stage', { s, n: L.stages, title: stageTitle(s), ms: t - L.t0 });
			}
			break;
		}
		case 'load.level':
			if (m.level) L.level = m.level;
			if (m.level_title) L.levelTitle = m.level_title;
			setArt(artFor(m.logo ? m : { level: L.level }));
			call('level', levelInfo());
			break;
		case 'load.tip': {
			if (m.header) { L.header = gameText(m.header); call('header', L.header); }
			const text = gameText(m.tip);
			if (!text) break;
			const head = gameText(m.number).replace(/:\s*$/, '') || T().tip;
			const first = !L.gameTip;
			L.gameTip = { head, text, game: true };
			if (first) { L.tips = tipList(); nextTip(true); }
			break;
		}
		case 'load.precache':
			if (L.phase === 'stages') {
				L.phase = 'precache'; L.preAt = t - L.t0;
				call('stage', { s: 'pre', n: L.stages, title: stageTitle('pre'), ms: t - L.t0 });
			}
			if (m.total > 0) { L.preTotal = +m.total; L.preLeft = Math.max(0, +m.left || 0); }
			break;
		case 'load.wait_key':
			if (L.phase === 'wait' || L.phase === 'done') break;
			if (!L.preAt) L.preAt = t - L.t0;
			L.phase = 'wait';
			body.classList.add('wait');
			call('stage', { s: 'ready', n: L.stages, title: stageTitle('ready'), ms: t - L.t0 });
			call('wait', T().press);
			if (!L.learnt) { L.learnt = true; learn(L, t - L.t0); }
			break;
		case 'load.dismissed':
			body.classList.remove('wait');
			call('dismissed');
			break;
		case 'load.end': {
			if (L.phase === 'done') break;
			const ok = m.ok !== false;
			if (L.phase !== 'wait') call('stage', { s: 'ready', n: L.stages, title: stageTitle('ready'), ms: t - L.t0 });
			const endMs = t - L.t0;
			if (ok && !L.learnt) { L.learnt = true; learn(L, endMs); }
			if (ok && L.level && !DEMO) { try { localStorage.setItem(LAST_LEVEL, String(L.level).toLowerCase()); } catch { /* */ } }
			L.phase = 'done';
			body.classList.remove('wait');
			report(endMs, ok);
			outro();
			break;
		}
	}
}

// the theme's way out (a fade, the CRT switching off, a dive into the map), then transparent: the game shows through
function outro() {
	body.classList.add('outro');
	const ms = Math.min(Math.max(+call('outro') || 600, 200), 750);
	clearTimeout(outroTimer);
	outroTimer = setTimeout(() => {
		if (bridge && !DEMO) bridge.send({ type: 'load.done' });
		L = null;
		body.className = 'idle';
		fx.setMode('none');
		call('idle');
		// the engine hides the view on load.done and says load.hidden: only then the next load's background goes ready
		// (its first frame after a load may take seconds, the view is still on the screen meanwhile)
		primeTimer = setTimeout(prime, gone ? 0 : DEMO || !bridge ? 1000 : 10000);
	}, ms);
}

// two animation frames: what was changed before is on screen (a hidden view runs none: the timeout answers then)
function afterPaint(fn, timeoutMs = 0) {
	let done = false;
	const go = (painted) => { if (!done) { done = true; fn(painted); } };
	requestAnimationFrame(() => requestAnimationFrame(() => go(true)));
	if (timeoutMs) setTimeout(() => go(false), timeoutMs);
}

// between loads: the theme of the next load mounted fresh and opaque (body.primed), so whatever frame the engine
// shows first at the next load is that background, never a see-through or a stale one. Then load.ready.
let primeTimer = 0, primed = '', gone = false;
function prime() {
	if (L) return;
	settings = readSettings();
	const id = chooseTheme();
	useTheme(id, true);
	primed = id;
	body.className = 'idle primed';
	fx.setMode('none');
	afterPaint((painted) => {
		if (bridge && !DEMO && !L) bridge.send({ type: 'load.ready', theme: id, painted });
	}, 300);
}

// ---------------------------------------------------------------- the frame loop (runs only while the view paints)

// the pages of the game get as many frames as they can draw (hundreds a second: a picture without a delay): here those
// of the display are enough, the rest of the processor and of the GPU is for the load
let lastT = 0;
function frame(t) {
	requestAnimationFrame(frame);
	if (t - lastT < 10) return; // a display of 75 Hz still gets each of its frames
	const dt = lastT ? Math.min(t - lastT, 250) : 16;
	lastT = t;
	if (!L) return;
	fpsTick(t);
	if (L.phase !== 'done') {
		const tg = target(t);
		if (tg > L.shown) L.shown += (tg - L.shown) * (1 - Math.exp(-dt / 180));
		if (tg >= 1 && 1 - L.shown < 0.002) L.shown = 1;
		if (t - L.tipAt > ((theme && theme.tipMs) || 10000)) nextTip(false);
	} else if (L.shown < 1) {
		L.shown = Math.min(1, L.shown + dt / 250);
	}
	call('frame', t, dt, L.shown);
	if (L.painted) fx.render(t);
}

// ---------------------------------------------------------------- start

// the textures the themes use are fetched now, while the game still runs frames: during a load the engine answers late
for (const src of ['/tex/ui/ui_actor_loadgame_screen.png', '/tex/ui/ui_actor_widescreen_sidepanels.png', '/tex/ui/ui_global_map.png']) {
	const img = new Image();
	img.src = src;
	img.decode?.().catch(() => {});
}

prime();
requestAnimationFrame(frame);
if (bridge) bridge.on(handle);
// the settings page changed them: the next load uses them
addEventListener('storage', (e) => { if (e.key === 'webui.loading_screen.settings') settings = readSettings(); });
if (DEMO) demo();

// ---------------------------------------------------------------- the demo (a plain browser, the settings preview, ?demo)

function demo() {
	const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
	const fast = params.has('fast') ? 0.4 : 1;
	const stageMs = [2600, 900, 300, 150, 200, 250, 700, 1400, 2300, 500, 900, 300, 600, 1100, 1700, 300, 1400];
	const keyed = () => new Promise((r) => {
		const on = () => { removeEventListener('keydown', on); removeEventListener('mousedown', on); r(); };
		addEventListener('keydown', on); addEventListener('mousedown', on);
		setTimeout(on, 3500 * fast);
	});
	(async () => {
		for (;;) {
			const level = params.get('level') || 'l01_escape';
			const from = params.get('from') || 'level';
			handle({ type: 'load.begin', from, kind: 'load', save: from === 'level' ? '' : 'Меченый - quicksave', level: '',
				prev: params.get('prev') || 'k00_marsh', lang: params.get('lang') || 'rus', stages: 17, debug: params.has('dbg') });
			for (let s = 1; s <= 17; s++) {
				await sleep(stageMs[s - 1] * fast);
				handle({ type: 'load.stage', stage: s, stages: 17 });
				if (s === 3) {
					handle({ type: 'load.level', level, level_title: params.get('title') || '',
						logo: params.get('logo') || `intro\\intro_${level}_1` });
					handle({ type: 'load.tip', header: 'S.T.A.L.K.E.R. Anomaly 1.5.3', number: 'Совет #42:',
						tip: '«Охота на мутантов - это не только развлечение, но и способ заработать денег на трофеях.»' });
				}
			}
			for (let left = 120; left >= 0; left -= 8) {
				handle({ type: 'load.precache', left, total: 120 });
				await sleep(100 * fast);
			}
			handle({ type: 'load.wait_key' });
			await keyed();
			handle({ type: 'load.dismissed' });
			handle({ type: 'load.end', ok: true });
			await sleep(1800 * fast);
		}
	})();
}
