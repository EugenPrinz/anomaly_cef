// webui kit: tutorials - step-by-step lessons over any page of the kit, declared as data (JSON) by the game and by
// addons, no code needed. A step points at a part of the page (a spotlight: the rest dimmed, a ring round the target,
// a card with the text and Назад / Далее / Пропустить, progress dots) and may wait for an action of the player
// (a click, a key, an element that appears, an event the page fires). Non-blocking: the page keeps every input, the
// game keeps running; the dimming is only a picture.
//
//   kit.boot() attaches it (tutorial.attach(kit, page)): the lessons of the page load, their triggers arm.
//   kit.tutorial.start('inv.basics')         run a lesson now (also replays a finished one)
//   kit.tutorial.event('inv.rotate')         an event of the page: triggers and waiting steps hear it; the same without
//                                            importing anything: document.dispatchEvent(new CustomEvent('kit:tut',
//                                            { detail: 'inv.rotate' })); from Lua: webui_tutorial.event(view, name)
//   kit.tutorial.help()                      the lessons of this page (F1), "show again", reset
//   kit.tutorial.register({ id, ... })       a lesson from code (the same format as the files)
//   kit.tutorial.button()                    a "?" button for a window header (opens help)
//
// Where the lessons come from (the format: kit/README.md "Обучение", docs/webui/addon_api.md "[tutorial]"):
//   addons: [tutorial] lessons = a.json, b.json in addon.ltx; Lua (scripts/webui_tutorial.script) lists the files
//   of the ENABLED addons only, so a switched-off addon has no lessons. The game's own lessons are the built-in addon
//   addons/tutorial/ (its ids: tutorial.<id>): switched off - no lessons of the game.
// Progress (seen / done / skipped, per lesson and its version) is global, not per save: localStorage of the browser
// profile (<game>\webui_cache\) plus a copy in Lua (appdata\webui_tutorial.ltx) - either one survives the other.
import { h } from './dom.js';
import * as bridge from './bridge.js';
import { ui } from './registry.js';
import { modal } from './ui/overlays.js';
import * as layers from './layers.js';

const STORE = 'kit.tut.v1';
const CSS = new URL('../css/tutorial.css', import.meta.url).href;
const ID_RE = /^[a-z0-9_.-]{1,96}$/i;

// ------------------------------------------------------------------------------------------------- texts
// the kit's own words; lesson texts come in the lesson ({ ru, en } or a string id of the game)
const WORDS = {
	next: { ru: 'Далее', en: 'Next' },
	back: { ru: 'Назад', en: 'Back' },
	skip: { ru: 'Пропустить', en: 'Skip' },
	done: { ru: 'Готово', en: 'Done' },
	skipStep: { ru: 'Дальше без этого', en: 'Skip this step' },
	waiting: { ru: 'Сделайте это — урок продолжится сам', en: 'Do it - the lesson goes on by itself' },
	helpTitle: { ru: 'Обучение', en: 'Tutorial' },
	helpNone: { ru: 'Для этого окна уроков нет.', en: 'No lessons for this window.' },
	helpAll: { ru: 'Все уроки', en: 'All lessons' },
	play: { ru: 'Пройти', en: 'Play' },
	reset: { ru: 'Показать всё снова', en: 'Show everything again' },
	resetDone: { ru: 'Уроки покажутся снова при открытии окон.', en: 'The lessons show again when the windows open.' },
	close: { ru: 'Закрыть', en: 'Close' },
	stNew: { ru: 'новый', en: 'new' },
	stDone: { ru: 'пройден', en: 'done' },
	stSkipped: { ru: 'пропущен', en: 'skipped' },
	stSeen: { ru: 'начат', en: 'started' },
	otherPage: { ru: 'в другом окне', en: 'in another window' },
	help: { ru: 'Обучение (F1)', en: 'Tutorial (F1)' },
};

let lang = 'ru';
const word = (k) => pick(WORDS[k]);
function pick(v) {
	if (v == null) return '';
	if (typeof v === 'string') return v;
	if (typeof v === 'object') return v[lang] ?? v.en ?? v.ru ?? Object.values(v)[0] ?? '';
	return String(v);
}
// a string id of the game: st_..., ui_st_... (letters, digits, _ . and at least one _), no spaces
const isStringId = (s) => typeof s === 'string' && /^[a-z][a-z0-9_.]*_[a-z0-9_.]*$/i.test(s) && s.length <= 96;
const strings = new Map(); // id -> text (translated by Lua)

async function translateIds(ids) {
	const want = [...new Set(ids.filter((id) => isStringId(id) && !strings.has(id)))];
	if (!want.length) return;
	try {
		const got = await bridge.request('strings', { ids: want }, { timeout: 1500 });
		for (const id of want) strings.set(id, got && got[id] != null && got[id] !== id ? String(got[id]) : id);
	} catch { for (const id of want) strings.set(id, id); }
}
const text = (v) => { const s = pick(v); return isStringId(s) && strings.has(s) ? strings.get(s) : s; };

// the language of the game: our string table says it (configs/text/<lang>/ui_st_webui_tutorial.xml)
async function detectLang() {
	const q = new URLSearchParams(location.search).get('lang');
	if (q) { lang = q; return; }
	if (!bridge.inGame) { lang = /^ru/i.test(navigator.language || 'ru') ? 'ru' : 'en'; return; }
	await translateIds(['st_webui_tut_lang']);
	const v = strings.get('st_webui_tut_lang');
	lang = v && v !== 'st_webui_tut_lang' ? v.trim().toLowerCase() : 'en';
}

// rich text of a step: {key:kWPN_RELOAD} - the player's key of a binding, {kbd:R} - a key as written, **bold**,
// \n - a new line. Built as nodes: a lesson (an addon's) never injects markup.
const keyNames = new Map(); // bind -> name
async function loadKeys(binds) {
	const want = [...new Set(binds.filter((b) => /^k[A-Z0-9_]{1,40}$/.test(b) && !keyNames.has(b)))];
	if (!want.length) return;
	try {
		const got = await bridge.request('keys', { binds: want }, { timeout: 1500 });
		for (const b of want) keyNames.set(b, got && got[b] ? String(got[b]) : '');
	} catch { for (const b of want) keyNames.set(b, ''); }
}
const FALLBACK_KEYS = { kWPN_RELOAD: 'R', kUSE: 'F', kINVENTORY: 'I', kACTIVE_JOBS: 'P', kQUICK_USE_1: 'F1' };
const keyName = (bind) => keyNames.get(bind) || FALLBACK_KEYS[bind] || bind;

function richText(s) {
	const frag = document.createDocumentFragment();
	const re = /\{(key|kbd):([^}]{1,40})\}|\*\*([^*]{1,200})\*\*|\\n|\n/g;
	let at = 0, m;
	s = String(s ?? '');
	while ((m = re.exec(s))) {
		if (m.index > at) frag.append(s.slice(at, m.index));
		if (m[1] === 'key') frag.append(h('kbd', { class: 'kit-tut__kbd', text: keyName(m[2].trim()) }));
		else if (m[1] === 'kbd') frag.append(h('kbd', { class: 'kit-tut__kbd', text: m[2].trim() }));
		else if (m[3] != null) frag.append(h('b', { text: m[3] }));
		else frag.append(h('br'));
		at = re.lastIndex;
	}
	if (at < s.length) frag.append(s.slice(at));
	return frag;
}
const bindsIn = (s) => [...String(s ?? '').matchAll(/\{key:([^}]{1,40})\}/g)].map((m) => m[1].trim());

// ------------------------------------------------------------------------------------------------- progress
// { [lesson id]: { s: 'seen'|'done'|'skipped', t: seconds, v: version } }
let progress = {};
function loadLocal() {
	try { const p = JSON.parse(localStorage.getItem(STORE) || '{}'); return p && typeof p === 'object' ? p : {}; } catch { return {}; }
}
function saveLocal() { try { localStorage.setItem(STORE, JSON.stringify(progress)); } catch { /* full */ } }
function merge(other) {
	for (const [id, r] of Object.entries(other || {})) {
		if (!r || typeof r !== 'object' || !ID_RE.test(id)) continue;
		const mine = progress[id];
		if (!mine || (Number(r.t) || 0) > (Number(mine.t) || 0)) progress[id] = { s: String(r.s || 'seen'), t: Number(r.t) || 0, v: Number(r.v) || 1 };
	}
}
function mark(lesson, s) {
	const prev = progress[lesson.id];
	// a lesson done stays done when it is only seen or skipped again (a replay from help)
	if (prev && prev.s === 'done' && s !== 'done' && prev.v === lesson.version) return;
	const rec = { s, t: Math.floor(Date.now() / 1000), v: lesson.version };
	progress[lesson.id] = rec;
	saveLocal();
	rpc('save', { id: lesson.id, rec }).catch(() => {});
}
// a lesson is new when it has no record or a record of an older version
const isNew = (lesson) => { const r = progress[lesson.id]; return !r || (Number(r.v) || 1) < lesson.version; };
const stateOf = (lesson) => (isNew(lesson) ? 'new' : progress[lesson.id].s);

const rpc = (op, args, timeout = 1500) => bridge.rpc({ type: 'tut.req', op, args }, { timeout, what: `tut.${op}` });

// ------------------------------------------------------------------------------------------------- lessons
const lessons = new Map(); // id -> lesson (normalized)
let kitRef = null;
let pageRef = null;
let enabledAddons = null; // Set of folders, null - unknown (a browser: all)

const toList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
function normTrigger(t) {
	if (t == null || t === 'open') return { open: true };
	if (typeof t === 'string') return t === 'manual' ? {} : { event: t };
	if (typeof t !== 'object') return {};
	const out = {};
	if (t.open) out.open = true;
	for (const k of ['visible', 'event', 'game', 'hotkey', 'when']) if (typeof t[k] === 'string' && t[k]) out[k] = t[k];
	if (Number.isFinite(t.delay)) out.delay = Math.max(0, Math.min(10000, t.delay));
	return out;
}
function normWait(w) {
	if (w == null || w === false) return null;
	if (w === 'click' || w === true) return [{ click: true }];
	const list = Array.isArray(w) ? w : [w];
	const out = [];
	for (const x of list) {
		if (x === 'click') { out.push({ click: true }); continue; }
		if (!x || typeof x !== 'object') continue;
		const k = ['click', 'key', 'bind', 'event', 'appear', 'gone', 'change', 'input'].find((n) => x[n] != null);
		if (k) out.push({ [k]: x[k] });
	}
	return out.length ? out : null;
}

// a lesson from a file (or code) -> the shape the runner uses; null when it is unusable
function normLesson(l, src = {}) {
	if (!l || typeof l !== 'object' || !l.id || !Array.isArray(l.steps) || !l.steps.length) return null;
	let id = String(l.id);
	// an addon's lessons live in its namespace: no lesson of an addon replaces the game's or another addon's
	if (src.addon && !id.startsWith(`${src.addon}.`)) id = `${src.addon}.${id}`;
	if (!ID_RE.test(id)) { console.warn('webui tutorial: bad lesson id', l.id); return null; }
	const steps = l.steps.filter((s) => s && typeof s === 'object').slice(0, 40).map((s) => ({
		target: toList(s.target).filter((t) => typeof t === 'string').slice(0, 8),
		title: s.title, text: s.text,
		placement: ['auto', 'top', 'bottom', 'left', 'right', 'center'].includes(s.placement) ? s.placement : 'auto',
		pad: Number.isFinite(s.pad) ? Math.max(0, Math.min(40, s.pad)) : 6,
		wait: normWait(s.wait),
		optional: !!s.optional,
		when: typeof s.when === 'string' ? s.when : null,
		find: Number.isFinite(s.find) ? Math.max(0, Math.min(20000, s.find)) : 4000,
		shade: s.shade !== false,
	}));
	if (!steps.length) return null;
	return {
		id,
		title: l.title ?? id,
		pages: toList(l.page ?? '*').map(String),
		exclude: toList(l.exclude).map(String),
		addon: typeof l.addon === 'string' ? l.addon : src.addon || null,
		owner: src.addon || 'core',
		order: Number.isFinite(l.order) ? l.order : 0,
		version: Number.isFinite(l.version) ? Math.max(1, Math.floor(l.version)) : 1,
		once: l.once !== false,
		// "after" names lessons of the same file: in the addon's namespace too
		after: toList(l.after).map(String).map((x) => (src.addon && !x.startsWith(`${src.addon}.`) ? `${src.addon}.${x}` : x)).filter((x) => ID_RE.test(x)),
		while: typeof l.while === 'string' ? l.while : null,
		trigger: normTrigger(l.trigger),
		steps,
	};
}
const fitsPage = (l, id) => !l.exclude.includes(id) && (l.pages.includes('*') || l.pages.includes(id));
const addonOk = (l) => !l.addon || !enabledAddons || enabledAddons.has(l.addon);

async function fetchJSON(url) {
	const r = await fetch(url, { cache: 'no-store' });
	if (!r.ok) throw new Error(`${r.status} ${url}`);
	return r.json();
}
// one lessons file: { lessons: [...] } or [...]
async function loadFile(url, src) {
	try {
		const data = await fetchJSON(url);
		const list = Array.isArray(data) ? data : Array.isArray(data?.lessons) ? data.lessons : [];
		for (const raw of list) {
			const l = normLesson(raw, src);
			if (l && !lessons.has(l.id)) lessons.set(l.id, l);
		}
	} catch (e) { console.warn('webui tutorial: lessons', url, e?.message || e); }
}

// [tutorial] lessons = ... of addon.ltx, for the browser preview (in the game Lua reads it)
async function browserSources() {
	const q = new URLSearchParams(location.search).get('tutaddons');
	const out = [];
	for (const folder of (q ?? 'tutorial').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9_-]+$/.test(x))) {
		try {
			const r = await fetch(`/addons/${folder}/addon.ltx`, { cache: 'no-store' });
			if (!r.ok) continue;
			let inSec = false;
			const files = [];
			for (let line of (await r.text()).split(/\r?\n/)) {
				line = line.replace(/;.*$/, '');
				const sec = /^\s*\[([^\]]+)\]/.exec(line);
				if (sec) { inSec = sec[1].trim().toLowerCase() === 'tutorial'; continue; }
				const kv = inSec && /^\s*lessons\s*=\s*(.*)$/i.exec(line);
				if (kv) for (const f of kv[1].split(',').map((x) => x.trim().replace(/\\/g, '/'))) {
					if (/^[\w./-]+\.json$/.test(f) && !f.includes('..')) files.push(`addons/${folder}/${f}`);
				}
			}
			if (files.length) out.push({ addon: folder, files });
		} catch { /* no such addon */ }
	}
	return out;
}

async function loadAll() {
	let info = null;
	try { info = await rpc('list', { page: pageRef?.id || '' }); } catch { info = null; }
	if (info) {
		if (info.progress && typeof info.progress === 'object') merge(info.progress);
		// lessons Lua wants shown again (webui_tutorial.on_ui_choice("web"): the intro after the first-start choice)
		for (const id of toList(info.again)) if (typeof id === 'string' && progress[id]) { delete progress[id]; saveLocal(); }
		if (Array.isArray(info.enabled)) enabledAddons = new Set(info.enabled.map(String));
		else if (info.enabled && typeof info.enabled === 'object') enabledAddons = new Set(Object.keys(info.enabled));
	}
	const files = [];
	let sources = Array.isArray(info?.sources) ? info.sources : [];
	// a plain browser (no Lua): the addons of ?tutaddons=a,b (default: the built-in "tutorial"), their addon.ltx read here
	if (!info && !bridge.inGame) sources = await browserSources();
	for (const s of sources) {
		if (!s || typeof s.addon !== 'string') continue;
		for (const f of toList(s.files)) if (typeof f === 'string' && f.startsWith(`addons/${s.addon}/`) && !f.includes('..')) files.push([`/${f}`, { addon: s.addon }]);
	}
	// a plain browser: ?tutfiles=addons/x/tutorial.json (testing an addon's lessons)
	if (!bridge.inGame) {
		const q = new URLSearchParams(location.search).get('tutfiles');
		for (const f of (q || '').split(',').filter(Boolean)) {
			const m = /^addons\/([a-z0-9_-]+)\//i.exec(f);
			files.push([`/${f}`, m ? { addon: m[1].toLowerCase() } : {}]);
		}
	}
	await Promise.all(files.map(([u, src]) => loadFile(u, src)));
}

// ------------------------------------------------------------------------------------------------- targets
// '@name' -> [data-tut="name"]; a list 'a, @b' converts each part (no commas inside :is() with @ parts)
const sel = (t) => (t.includes('@') ? t.split(',').map((p) => { p = p.trim(); return p.startsWith('@') ? `[data-tut="${CSS_escape(p.slice(1))}"]` : p; }).join(', ') : t);
function CSS_escape(s) { return window.CSS?.escape ? window.CSS.escape(s) : s.replace(/["\\]/g, '\\$&'); }
function visible(el) {
	if (!el || !el.isConnected) return false;
	if (el.closest('[hidden], .kit-tut')) return false;
	const r = el.getBoundingClientRect();
	if (r.width < 2 || r.height < 2) return false;
	if (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) return false;
	const cs = getComputedStyle(el);
	return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
}
function query(s) {
	try { for (const el of document.querySelectorAll(sel(s))) if (visible(el)) return el; } catch { /* a bad selector */ }
	return null;
}
const findTarget = (list) => { for (const t of list) { const el = query(t); if (el) return el; } return null; };
const exists = (s) => !!(s && query(s));
function waitFor(fn, ms, isAlive) {
	return new Promise((resolve) => {
		const t0 = performance.now();
		const tick = () => {
			if (!isAlive()) return resolve(null);
			const v = fn();
			if (v || performance.now() - t0 >= ms) return resolve(v || null);
			setTimeout(tick, 150);
		};
		tick();
	});
}

// ------------------------------------------------------------------------------------------------- the overlay
let ov = null; // { root, shades[4], ring, card, arrow, ... }
function overlay() {
	if (ov && ov.root.isConnected) return ov;
	const shades = [0, 1, 2, 3].map(() => h('div', { class: 'kit-tut__shade' }));
	const ring = h('div', { class: 'kit-tut__ring' });
	const arrow = h('div', { class: 'kit-tut__arrow' });
	const title = h('div', { class: 'kit-tut__title' });
	const count = h('span', { class: 'kit-tut__count' });
	const body = h('div', { class: 'kit-tut__text' });
	const note = h('div', { class: 'kit-tut__wait' });
	const dots = h('div', { class: 'kit-tut__dots' });
	const btns = h('div', { class: 'kit-tut__btns' });
	const card = h('div', { class: 'kit-tut__card', role: 'dialog', 'aria-live': 'polite' },
		h('div', { class: 'kit-tut__head' }, title, count), body, note, h('div', { class: 'kit-tut__foot' }, dots, btns), arrow);
	const root = h('div', { class: 'kit-tut', 'data-kit-tut': '' }, ...shades, ring, card);
	document.body.append(root);
	ov = { root, shades, ring, card, arrow, title, count, body, note, dots, btns };
	return ov;
}
function removeOverlay() { ov?.root.remove(); ov = null; }

// the shade: four boxes round the hole (no huge box-shadow, no mask: a plain repaint once per move)
function placeShade(r, on) {
	const o = overlay();
	const W = innerWidth, H = innerHeight;
	const set = (el, x, y, w, hh) => { el.style.cssText = `left:${x}px;top:${y}px;width:${Math.max(0, w)}px;height:${Math.max(0, hh)}px`; el.hidden = !on; };
	if (!r) { set(o.shades[0], 0, 0, W, H); [1, 2, 3].forEach((i) => set(o.shades[i], 0, 0, 0, 0)); o.ring.hidden = true; return; }
	set(o.shades[0], 0, 0, W, r.top);
	set(o.shades[1], 0, r.bottom, W, H - r.bottom);
	set(o.shades[2], 0, r.top, r.left, r.height);
	set(o.shades[3], r.right, r.top, W - r.right, r.height);
	o.ring.hidden = false;
	o.ring.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
}

// the card next to the hole: the side with room (or the one the step asks), kept on the screen; the arrow points at
// the middle of the target
function placeCard(r, placement) {
	const o = overlay();
	const c = o.card;
	c.style.left = '0px'; c.style.top = '0px';
	const cw = c.offsetWidth, ch = c.offsetHeight;
	const W = innerWidth, H = innerHeight, gap = 18, m = 12;
	o.arrow.hidden = true;
	if (!r || placement === 'center') {
		c.style.left = `${Math.round((W - cw) / 2)}px`;
		c.style.top = `${Math.round((H - ch) / 2)}px`;
		return;
	}
	const room = { bottom: H - r.bottom, top: r.top, right: W - r.right, left: r.left };
	const fits = { bottom: room.bottom >= ch + gap + m, top: room.top >= ch + gap + m, right: room.right >= cw + gap + m, left: room.left >= cw + gap + m };
	let side = placement !== 'auto' && fits[placement] ? placement : ['bottom', 'right', 'top', 'left'].find((s) => fits[s]);
	const clampX = (x) => Math.max(m, Math.min(W - cw - m, x));
	const clampY = (y) => Math.max(m, Math.min(H - ch - m, y));
	let x, y;
	if (!side) { // no side has room (a huge target): the card inside the hole, at its bottom
		x = clampX(r.left + (r.width - cw) / 2);
		y = clampY(r.bottom - ch - m);
	} else if (side === 'bottom' || side === 'top') {
		x = clampX(r.left + (r.width - cw) / 2);
		y = side === 'bottom' ? r.bottom + gap : r.top - gap - ch;
	} else {
		y = clampY(r.top + (r.height - ch) / 2);
		x = side === 'right' ? r.right + gap : r.left - gap - cw;
	}
	c.style.left = `${Math.round(x)}px`;
	c.style.top = `${Math.round(y)}px`;
	if (side) {
		const a = o.arrow;
		a.hidden = false;
		a.dataset.side = side;
		if (side === 'bottom' || side === 'top') {
			const ax = Math.max(16, Math.min(cw - 16, r.left + r.width / 2 - x));
			a.style.cssText = `left:${ax}px;${side === 'bottom' ? 'top:0' : 'top:100%'}`;
		} else {
			const ay = Math.max(16, Math.min(ch - 16, r.top + r.height / 2 - y));
			a.style.cssText = `top:${ay}px;${side === 'right' ? 'left:0' : 'left:100%'}`;
		}
	}
}

// ------------------------------------------------------------------------------------------------- the runner
let run = null;   // { lesson, i, el, rect, offs: [], timer, alive }
const queue = []; // lessons waiting for the one that runs
const startedThisLoad = new Set();

function rectOf(el, pad) {
	const r = el.getBoundingClientRect();
	const W = innerWidth, H = innerHeight;
	const left = Math.max(0, r.left - pad), top = Math.max(0, r.top - pad);
	const right = Math.min(W, r.right + pad), bottom = Math.min(H, r.bottom + pad);
	return { left, top, right, bottom, width: right - left, height: bottom - top };
}
const sameRect = (a, b) => a && b && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;

function cleanupStep() {
	if (!run) return;
	for (const off of run.offs) { try { off(); } catch { /* gone */ } }
	run.offs = [];
	clearInterval(run.timer);
	run.timer = 0;
}

function finish(how) {
	if (!run) return;
	const { lesson } = run;
	cleanupStep();
	run.alive = false;
	run = null;
	if (how) mark(lesson, how);
	removeOverlay();
	document.documentElement.classList.remove('kit-tut-on');
	setTimeout(next, 300);
}
function next() {
	if (run || !queue.length) return;
	queue.sort((a, b) => a.order - b.order);
	const l = queue.shift();
	begin(l, { auto: true });
}

async function begin(lesson, { auto = false } = {}) {
	if (run) { if (!auto && run.lesson !== lesson) { finish(null); } else return; }
	if (pageHidden()) return;
	const mine = { lesson, i: -1, el: null, rect: null, offs: [], timer: 0, alive: true, auto };
	run = mine;
	// the texts and the keys of the whole lesson at once (one request each)
	const all = lesson.steps.flatMap((s) => [s.title, s.text]).concat([lesson.title]);
	await Promise.all([translateIds(all.map(pick)), loadKeys(all.flatMap((v) => bindsIn(text(v))).concat(lesson.steps.flatMap((s) => (s.wait || []).map((w) => w.bind).filter(Boolean))))]);
	if (run !== mine) return;
	// an automatic start needs the page to show its first step: else it is not this page's moment (no record)
	const first = lesson.steps.find((s) => !s.when || exists(s.when));
	if (auto && first && first.target.length) {
		const el = await waitFor(() => findTarget(first.target), first.find, () => run === mine);
		if (run !== mine) return;
		if (!el && !first.optional) { run = null; startedThisLoad.delete(lesson.id); setTimeout(next, 0); return; }
	}
	document.documentElement.classList.add('kit-tut-on');
	mark(lesson, 'seen');
	go(0, 1);
}

// show step i (dir: +1 forward, -1 back: a missing step is skipped in that direction)
async function go(i, dir) {
	const mine = run;
	if (!mine) return;
	cleanupStep();
	const { lesson } = mine;
	if (i < 0) i = 0;
	if (i >= lesson.steps.length) { finish('done'); return; }
	const step = lesson.steps[i];
	if (step.when && !exists(step.when)) { go(i + dir, dir); return; }
	mine.i = i;
	let el = null;
	if (step.target.length) {
		el = findTarget(step.target);
		if (!el) {
			showCard(step, i, null, true); // "looking..." state: the card shows at once, the hole comes with the target
			el = await waitFor(() => findTarget(step.target), step.find, () => run === mine && mine.i === i);
			if (run !== mine || mine.i !== i) return;
			if (!el) {
				if (step.optional || dir < 0) { go(i + dir, dir); return; }
				// the page has no such part now: no hole, the card in the middle - the text still helps
			}
		}
	}
	mine.el = el;
	showCard(step, i, el, false);
	armWaits(step, i, el);
	// follow the target: scroll, resize, the page re-laying out (cheap: a rect read 4 times a second, a repaint only
	// when it moved)
	const track = () => {
		if (run !== mine || mine.i !== i) return;
		// while: the part of the page the lesson is about went away (an editor closed): the lesson ends quietly
		if (lesson.while && !exists(lesson.while)) { finish(null); return; }
		let t = mine.el;
		if (step.target.length && (!t || !visible(t))) { t = findTarget(step.target); mine.el = t; }
		const r = t ? rectOf(t, step.pad) : null;
		if (sameRect(r, mine.rect) || (!r && !mine.rect)) return;
		mine.rect = r;
		placeShade(r, step.shade);
		placeCard(r, step.placement);
	};
	mine.rect = undefined;
	track();
	mine.timer = setInterval(track, 250);
	const onMove = () => requestAnimationFrame(track);
	addEventListener('resize', onMove);
	document.addEventListener('scroll', onMove, true);
	mine.offs.push(() => removeEventListener('resize', onMove), () => document.removeEventListener('scroll', onMove, true));
}

function showCard(step, i, el, looking) {
	const { lesson } = run;
	const o = overlay();
	const n = lesson.steps.length;
	o.title.textContent = text(step.title) || text(lesson.title);
	o.count.textContent = n > 1 ? `${i + 1} / ${n}` : '';
	o.body.replaceChildren(richText(text(step.text)));
	o.note.textContent = step.wait && !looking ? word('waiting') : '';
	o.note.hidden = !(step.wait && !looking);
	o.dots.replaceChildren(...(n > 1 ? lesson.steps.map((_, k) => h('i', { class: ['kit-tut__dot', k === i && 'is-on', k < i && 'is-past'] })) : []));
	const last = i === n - 1;
	const btns = [];
	btns.push(ui.button({ label: word('skip'), variant: 'ghost', size: 'sm', class: 'kit-tut__skip', onClick: () => finish('skipped') }));
	if (i > 0) btns.push(ui.button({ label: word('back'), size: 'sm', onClick: () => go(i - 1, -1) }));
	if (step.wait) btns.push(ui.button({ label: word('skipStep'), size: 'sm', onClick: () => go(i + 1, 1) }));
	else btns.push(ui.button({ label: word(last ? 'done' : 'next'), variant: 'primary', size: 'sm', class: 'kit-tut__next', onClick: () => go(i + 1, 1) }));
	o.btns.replaceChildren(...btns);
	o.card.classList.toggle('is-wait', !!step.wait);
	o.card.classList.remove('is-ok');
	if (!el) { placeShade(null, step.shade && !looking); placeCard(null, 'center'); }
	// the ring pulses a few times when a step starts (not forever: a big ring repaints a big area)
	o.ring.classList.remove('is-pulse');
	void o.ring.offsetWidth;
	o.ring.classList.add('is-pulse');
}

// key names: the game gives "R", "F8", "Space", "Enter", "NumPad5"...; the page gets e.code / e.key
function keyMatches(e, name) {
	if (!name) return false;
	const n = String(name).toLowerCase().replace(/\s+/g, '');
	const code = String(e.code || '').toLowerCase();
	const key = String(e.key || '').toLowerCase();
	return code === n || code === `key${n}` || code === `digit${n}` || key === n || (n === 'space' && code === 'space') ||
		(n === 'esc' && key === 'escape') || (n === 'return' && key === 'enter');
}

function armWaits(step, i, el) {
	if (!step.wait) return;
	const mine = run;
	let fired = false;
	const ok = () => {
		if (fired || run !== mine || mine.i !== i) return;
		fired = true;
		overlay().card.classList.add('is-ok');
		setTimeout(() => { if (run === mine && mine.i === i) go(i + 1, 1); }, 450);
	};
	const offs = mine.offs;
	for (const w of step.wait) {
		if (w.click != null) {
			const s = w.click === true ? null : String(w.click);
			const fn = (e) => {
				const t = s ? query(s) : mine.el;
				if (t && (t === e.target || t.contains(e.target))) ok();
			};
			document.addEventListener('click', fn, true);
			offs.push(() => document.removeEventListener('click', fn, true));
		} else if (w.key != null || w.bind != null) {
			const fn = (e) => { if (keyMatches(e, w.key != null ? w.key : keyName(w.bind))) ok(); };
			addEventListener('keydown', fn, true);
			offs.push(() => removeEventListener('keydown', fn, true));
		} else if (w.event != null) {
			offs.push(onEvent(String(w.event), ok));
		} else if (w.appear != null || w.gone != null) {
			const s = String(w.appear ?? w.gone);
			const want = w.appear != null;
			const t = setInterval(() => { if (exists(s) === want) ok(); }, 200);
			offs.push(() => clearInterval(t));
		} else if (w.change != null || w.input != null) {
			const target = query(String(w.change ?? w.input)) || el;
			if (!target) continue;
			if (w.input != null) {
				const fn = () => ok();
				target.addEventListener('input', fn, true);
				offs.push(() => target.removeEventListener('input', fn, true));
			} else {
				const mo = new MutationObserver((recs) => { if (recs.some((r) => r.type === 'childList' && (r.addedNodes.length || r.removedNodes.length))) ok(); });
				mo.observe(target, { childList: true, subtree: true });
				offs.push(() => mo.disconnect());
			}
		}
	}
}

// ------------------------------------------------------------------------------------------------- events
const eventFns = new Map(); // name -> Set(fn)
function onEvent(name, fn) {
	if (!eventFns.has(name)) eventFns.set(name, new Set());
	eventFns.get(name).add(fn);
	return () => eventFns.get(name)?.delete(fn);
}
function event(name) {
	name = String(name || '');
	if (!name) return;
	for (const fn of [...(eventFns.get(name) || [])]) { try { fn(name); } catch (e) { console.error('webui tutorial: event', name, e); } }
}

// ------------------------------------------------------------------------------------------------- triggers
const pageHidden = () => document.documentElement.classList.contains('kit-hidden') || document.visibilityState === 'hidden';
let pollTimer = 0;

function want(lesson, { force = false } = {}) {
	if (!force) {
		if (lesson.once && !isNew(lesson)) return;
		if (startedThisLoad.has(lesson.id)) return;
		if (lesson.trigger.when && !exists(lesson.trigger.when)) return;
		// after: the lessons that must have been seen first (done, skipped or started)
		if (lesson.after.some((id) => { const a = lessons.get(id); return a && isNew(a); })) return;
	}
	startedThisLoad.add(lesson.id);
	if (run) { if (run.lesson !== lesson && !queue.includes(lesson)) queue.push(lesson); return; }
	if (!queue.includes(lesson)) queue.push(lesson);
	setTimeout(next, force ? 0 : lesson.trigger.delay || 0);
}

function armTriggers() {
	const mine = [...lessons.values()].filter((l) => fitsPage(l, pageRef.id) && addonOk(l));
	// open: when the page is (or becomes) visible
	const opens = () => { if (!pageHidden()) for (const l of mine) if (l.trigger.open) want(l); };
	opens();
	document.addEventListener('kit:visible', (e) => {
		if (!e.detail) { if (run) { const l = run.lesson; finish(null); startedThisLoad.delete(l.id); } queue.length = 0; startedThisLoad.clear(); return; }
		setTimeout(opens, 200);
	});
	// a view the engine hid (webui.hidden) and shows again
	document.addEventListener('visibilitychange', () => { if (!pageHidden()) setTimeout(opens, 200); });
	// visible: polled while some lesson waits for its element (twice a second, one querySelector each)
	const vis = mine.filter((l) => l.trigger.visible);
	if (vis.length) {
		clearInterval(pollTimer);
		pollTimer = setInterval(() => {
			if (pageHidden() || run) return;
			for (const l of vis) if (exists(l.trigger.visible)) want(l);
		}, 500);
	}
	// event: the page / Lua
	for (const l of mine) if (l.trigger.event) onEvent(l.trigger.event, () => want(l));
	// game events through the SDK (reading: every page may)
	for (const l of mine) {
		if (!l.trigger.game) continue;
		try { kitRef?.game?.on?.(l.trigger.game, () => want(l)); } catch (e) { console.warn('webui tutorial: game event', l.trigger.game, e); }
	}
	// a hotkey always (re)plays its lesson
	const hot = mine.filter((l) => l.trigger.hotkey);
	addEventListener('keydown', (e) => {
		if (e.repeat || isTyping(e)) return;
		for (const l of hot) if (keyMatches(e, l.trigger.hotkey)) { e.preventDefault(); start(l.id); return; }
		// F1: the help of the page (when the page did not take F1 itself)
		if (e.key === 'F1' && !e.defaultPrevented && !layers.top() && mine.length) { e.preventDefault(); help(); }
	});
}
const isTyping = (e) => { const t = e.target; return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); };

// Esc: the lesson closes first (it counts as "skipped"); the gamepad Start goes on, Back skips
function armKeys() {
	addEventListener('keydown', (e) => {
		if (!run || e.key !== 'Escape' || layers.top()) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		finish('skipped');
	}, true);
	document.addEventListener('kit:start', () => {
		if (!run) return;
		const s = run.lesson.steps[run.i];
		if (s && !s.wait) go(run.i + 1, 1);
	});
	document.addEventListener('kit:back', () => { if (run) finish('skipped'); });
}

// ------------------------------------------------------------------------------------------------- public
let attached = null;

// attach(kit, page): the kit calls it from boot(); safe to call again (once per page)
export function attach(kit, page) {
	if (attached) return attached;
	kitRef = kit;
	pageRef = page;
	attached = (async () => {
		if (page?.params?.tutorial === 'off') return;
		document.head.append(h('link', { rel: 'stylesheet', href: CSS, 'data-kit-tut': '' }));
		progress = loadLocal();
		bridge.on('tut.event', (m) => event(m.name));
		bridge.on('tut.start', (m) => { if (m.id) start(String(m.id)); });
		bridge.on('tut.help', () => help());
		document.addEventListener('kit:tut', (e) => event(e.detail));
		await detectLang();
		await loadAll();
		armKeys();
		armTriggers();
	})().catch((e) => console.error('webui tutorial', e));
	return attached;
}

// run a lesson now (a replay too); false when it is not known here
export function start(id) {
	const l = lessons.get(String(id));
	if (!l) return false;
	startedThisLoad.add(l.id);
	if (run) finish(null);
	queue.length = 0;
	begin(l, { auto: false });
	return true;
}
export function stop() { if (run) finish(null); }

// a lesson from code: register({ id, page, steps: [...] }) - the same format as a file; the page id defaults to this
// page, the trigger to "manual" (start it yourself) unless given
export function register(raw, { addon } = {}) {
	const l = normLesson({ page: pageRef?.id || '*', trigger: 'manual', ...raw }, addon ? { addon } : {});
	if (!l) return null;
	lessons.set(l.id, l);
	if (attached && pageRef && fitsPage(l, pageRef.id) && l.trigger.open) want(l);
	if (l.trigger.event) onEvent(l.trigger.event, () => want(l));
	return l.id;
}

export function reset(id) {
	if (id) delete progress[id]; else progress = {};
	saveLocal();
	rpc('reset', id ? { id } : {}).catch(() => {});
	startedThisLoad.clear();
}

const stateLabel = { new: 'stNew', done: 'stDone', skipped: 'stSkipped', seen: 'stSeen' };
export function list({ all = false } = {}) {
	return [...lessons.values()]
		.filter((l) => addonOk(l) && (all || (pageRef && fitsPage(l, pageRef.id))))
		.sort((a, b) => a.order - b.order)
		.map((l) => ({ id: l.id, title: text(l.title), state: stateOf(l), here: !!pageRef && fitsPage(l, pageRef.id), addon: l.addon, owner: l.owner }));
}

// the help: the lessons of this page (all = of every page), each can be played again; "show everything again"
export async function help({ all = false } = {}) {
	await attached;
	await translateIds([...lessons.values()].map((l) => pick(l.title)));
	const items = list({ all });
	const body = h('div', { class: 'kit-tut-help' });
	let done = null;
	const draw = () => body.replaceChildren(
		...(items.length ? items.map((it) => h('div', { class: 'kit-tut-help__row' },
			h('span', { class: 'kit-tut-help__name', text: it.title }),
			h('span', { class: ['kit-tut-help__st', `is-${it.state}`], text: it.here ? word(stateLabel[it.state] || 'stNew') : word('otherPage') }),
			it.here ? ui.button({ label: word('play'), size: 'sm', onClick: () => { done?.(null); setTimeout(() => start(it.id), 50); } }) : h('span'))) :
			[h('div', { class: 'kit-tut-help__none', text: word('helpNone') })]));
	draw();
	const v = await modal({
		title: all ? word('helpAll') : word('helpTitle'), body, width: 560,
		onOpen: (_box, d) => { done = d; },
		buttons: [{ label: word('reset'), value: 'reset' }, { label: word('close'), value: null, variant: 'primary' }],
	});
	if (v === 'reset') {
		reset();
		kitRef?.toast?.({ kind: 'info', text: word('resetDone') });
		// the lessons of this page with an open trigger come at once
		for (const l of lessons.values()) if (pageRef && fitsPage(l, pageRef.id) && addonOk(l) && l.trigger.open) want(l);
	}
}

// a "?" button for a window's header: opens the help of the page
export function button(props = {}) {
	return ui.button({ icon: '?', variant: 'ghost', size: 'sm', tip: word('help'), class: 'kit-tut-btn', onClick: () => help(), ...props });
}

export const tutorial = {
	attach, start, stop, event, register, reset, list, help, button,
	get running() { return run ? { id: run.lesson.id, step: run.i } : null; },
	get lang() { return lang; },
	state: (id) => { const l = lessons.get(String(id)); return l ? stateOf(l) : null; },
	ready: () => attached || Promise.resolve(),
};
export default tutorial;
