// webui kit: the page end of the messages with Lua. Over window.webui (the game gives it); in a plain browser there is
// none, then messages go to a mock (mock.js gives sample data), so a page previews outside the game.
//
//   bridge.on('kit.actor', (m) => ...)           // messages of a type ('*' - all)
//   bridge.send('say', { text })                 // -> Lua: { type: 'say', text }
//   const inv = await bridge.request('inv', { id: 0 })   // kit.req/kit.res with an id: a Promise
//   bridge.subscribe('actor', fn, { every: 500 })        // kit.sub: Lua pushes kit.actor while the page lives
//
// The protocol (one for all pages, see kit/README.md and scripts/webui_kit.script):
//   page -> Lua  { type: 'kit.req', rid, op, args }        Lua -> page  { type: 'kit.res', rid, ok, data | error }
//   page -> Lua  { type: 'kit.sub', topic, id?, every? }   Lua -> page  { type: 'kit.<topic>', ... } on changes
//   page -> Lua  { type: 'kit.unsub', topic, id? }
//   Lua -> page  { type: 'kit.pad', button }               a gamepad button the game read (focus.js)

import './keycode.js';

const native = typeof window !== 'undefined' ? window.webui : undefined;
export const inGame = !!(native && typeof native.send === 'function');

const handlers = new Map();   // type -> Set(fn)
const pending = new Map();    // rid -> { resolve, reject, timer }
let rid = 0;
let mockFn = null;
let log = false;

// ------------------------------------------------------------------------------------------------------- latency
// Every message to Lua carries ts (its send time, epoch ms); what it causes comes back with it as cts (a string: kit.res,
// the kit.inv / kit.actor pushes after an action). Per op: send -> answer (rtt) and answer -> the first frame painted
// after it (paint: two animation frames). kit.latency() in DevTools (the last 200 per op); with -dbg Lua asks for a
// report every 5 s: only what came since the last report (nothing new - no report).
export const now = () => performance.timeOrigin + performance.now();
const LAT_KEEP = 200;
const lat = new Map();    // op -> [{ rtt, paint }] (the last LAT_KEEP)
const fresh = new Map();  // op -> [the same entries] since the last report
function record(op, sentAt) {
	sentAt = Number(sentAt);
	if (!Number.isFinite(sentAt) || sentAt <= 0) return;
	const got = now();
	const rtt = got - sentAt;
	if (rtt < 0 || rtt > 120000) return; // not a send time of this page (a clock mix-up): no sample
	const e = { rtt, paint: null };
	for (const m of [lat, fresh]) {
		let l = m.get(op);
		if (!l) { l = []; m.set(op, l); }
		l.push(e);
		if (l.length > LAT_KEEP) l.shift();
	}
	requestAnimationFrame(() => requestAnimationFrame(() => { e.paint = now() - got; }));
}
const pct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10; };
export function latency(from = lat) {
	const out = {};
	for (const [op, l] of from) {
		const r = l.map((e) => e.rtt), p = l.filter((e) => e.paint != null).map((e) => e.paint);
		out[op] = { n: l.length, p50: pct(r, 0.5), p95: pct(r, 0.95), paint50: pct(p, 0.5), paint95: pct(p, 0.95) };
	}
	return out;
}
let latTimer = 0;

// The engine hides a view by giving it no frames (it is shown again at once then): the browser itself still calls the
// page visible. document.hidden, visibilityState and the visibilitychange event are made from the engine's message
let engineHidden = false;
function setHidden(on) {
	if (on === engineHidden) return;
	engineHidden = on;
	document.dispatchEvent(new Event('visibilitychange'));
}
if (inGame) {
	Object.defineProperty(document, 'hidden', { configurable: true, get: () => engineHidden });
	Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (engineHidden ? 'hidden' : 'visible') });
}

function dispatch(m) {
	if (typeof m === 'string') {
		try { m = JSON.parse(m); } catch { m = { type: 'text', text: m }; }
	}
	if (!m || typeof m !== 'object') return;
	hear();
	if (log) console.debug('webui <-', m);
	// a call waits for the player (a question of a dangerous permission): keep its promise longer
	if (m.type === 'kit.wait' && pending.has(m.rid)) {
		const p = pending.get(m.rid);
		clearTimeout(p.timer);
		const ms = Math.min(Math.max(Number(m.ms) || 0, 1000), 120000);
		p.timer = setTimeout(() => { pending.delete(m.rid); p.reject(new GameError('E_TIMEOUT', `${p.what}: no answer in ${ms} ms`, p.what)); }, ms);
		return;
	}
	if (m.type === 'kit.res' && pending.has(m.rid)) {
		const p = pending.get(m.rid);
		pending.delete(m.rid);
		clearTimeout(p.timer);
		record(p.what, p.sentAt);
		if (m.ok === false) p.reject(toError(m.error, p.what));
		else p.resolve(m.data);
		return;
	}
	// a push caused by a message of this page (an action): its latency too
	if ((m.type === 'kit.inv' || m.type === 'kit.actor') && m.cts != null) record(`push:${m.type.slice(4)}`, m.cts);
	if (m.type === 'webui.hidden') { setHidden(!!m.on); return; }
	if (m.type === 'kit.hello') { for (const l of [...listens.values()]) send({ ...l }); return; }
	if (m.type === 'kit.lat') {
		clearInterval(latTimer);
		if (m.on) {
			latTimer = setInterval(() => {
				if (!fresh.size) return;
				const ops = latency(fresh);
				fresh.clear();
				send({ type: 'kit.lat', ops });
			}, 5000);
		}
		return;
	}
	// webui.vars (--health, ... on <html>) is the engine shim's: '*' listeners do not get it
	for (const key of m.type === 'webui.vars' ? [m.type] : [m.type, '*']) {
		const set = handlers.get(key);
		if (set) for (const fn of [...set]) {
			try { fn(m); } catch (e) { console.error('webui kit handler', key, e); }
		}
	}
}

if (inGame) native.on(dispatch);

// what this page listens to in Lua (kit.on, kit.sub): said again when Lua asks (kit.hello). Lua forgets the
// subscriptions of a view when its page has loaded ("loaded" comes after the scripts of the page ran and subscribed)
// and when its own scripts start again (a level loads, the page lives on)
const listens = new Map(); // key -> the message
function remember(m) {
	if (m.type === 'kit.on') listens.set(`on ${m.event}`, { type: m.type, event: m.event });
	else if (m.type === 'kit.off') listens.delete(`on ${m.event}`);
	else if (m.type === 'kit.sub') { const { ts, ...rest } = m; listens.set(`sub ${m.topic} ${m.id ?? ''}`, rest); }
	else if (m.type === 'kit.unsub') listens.delete(`sub ${m.topic} ${m.id ?? ''}`);
}

// a message to Lua: send('type', {..}) or send({ type, .. })
export function send(type, data) {
	const m = typeof type === 'object' ? type : { type, ...(data || {}) };
	remember(m);
	if (m.ts == null) m.ts = now();
	if (log) console.debug('webui ->', m);
	if (inGame) native.send(m);
	else if (mockFn) setTimeout(() => mockFn(m, emit), 0);
	return m;
}

// the same, tagged with the page frame that shows the page as it is now (webui.sendFrame of the engine): Lua learns
// when that frame is on the screen (webui_bridge.on_frame) - the 3D models of a page move with its frames exactly.
// Without sendFrame (an older engine, a browser) it is send(). Returns the tag (0 without it).
// opts.hold: the engine may hold that page frame (at most 2 game frames, only in a view with webui.frame_sync) until
// Lua applied what the message says - for 3D models that MOVE with the page; never for a first layout (older shims
// ignore opts). sendFrame(msg, opts) or sendFrame(type, data, opts)
export function sendFrame(type, data, opts) {
	if (typeof type === 'object') { opts = data; data = null; }
	const m = typeof type === 'object' ? type : { type, ...(data || {}) };
	if (log) console.debug('webui => ', m);
	if (inGame && typeof native.sendFrame === 'function') return opts ? native.sendFrame(m, opts) : native.sendFrame(m);
	send(m);
	return 0;
}

export function on(type, fn) {
	if (!handlers.has(type)) handlers.set(type, new Set());
	handlers.get(type).add(fn);
	return () => handlers.get(type)?.delete(fn);
}

export function once(type, fn) {
	const off = on(type, (m) => { off(); fn(m); });
	return off;
}

// a message as if Lua sent it (the mock, tests, a page that talks to itself)
export function emit(m) { dispatch(m); }

// an error of the game: e.code is one of E_UNKNOWN, E_PERMISSION, E_ARGS, E_NOT_FOUND, E_RATE, E_FAILED, E_BATCH,
// E_TIMEOUT (no answer), E_OFFLINE (no game and no mock)
export class GameError extends Error {
	constructor(code, message, fn) {
		super(message || code);
		this.name = 'GameError';
		this.code = code;
		if (fn) this.fn = fn;
	}
}
export function toError(e, fn) {
	if (e instanceof GameError) return e;
	if (e && typeof e === 'object') return new GameError(e.code || 'E_FAILED', e.message, fn);
	return new GameError('E_FAILED', String(e || 'failed'), fn);
}

// a message with a request id -> Promise of the kit.res with that id
// Until Lua has said anything to this page, its calls do not time out (a page that boots while the level loads gets
// its answers when the game runs its scripts again, which can take longer than any timeout); after BOOT_MS of silence
// they fail all the same. From the first message on, each call has its own timeout.
const BOOT_MS = 60000;
let heard = false;
const unheard = []; // { id, start } of calls sent before Lua said anything
function hear() {
	if (heard) return;
	heard = true;
	for (const u of unheard.splice(0)) u.start();
}
export function rpc(msg, { timeout = 5000, what = msg.type } = {}) {
	const id = ++rid;
	return new Promise((resolve, reject) => {
		if (!inGame && !mockFn) { reject(new GameError('E_OFFLINE', `${what}: no game`, what)); return; }
		const fail = (ms) => () => {
			pending.delete(id);
			reject(new GameError('E_TIMEOUT', `${what}: no answer in ${ms} ms`, what));
		};
		const sent = send({ ...msg, rid: id });
		const p = { resolve, reject, timer: 0, what, sentAt: sent.ts };
		pending.set(id, p);
		if (heard || !inGame) { p.timer = setTimeout(fail(timeout), timeout); return; }
		p.timer = setTimeout(fail(BOOT_MS), BOOT_MS);
		unheard.push({ id, start: () => { if (!pending.has(id)) return; clearTimeout(p.timer); p.timer = setTimeout(fail(timeout), timeout); } });
	});
}

export function request(op, args = {}, { timeout = 5000 } = {}) {
	return rpc({ type: 'kit.req', op, args }, { timeout, what: op });
}

// a push from Lua while the page lives: subscribe('actor', fn) -> kit.actor messages; subscribe('inv', fn, { id })
export function subscribe(topic, fn, opts = {}) {
	const off = on(`kit.${topic}`, (m) => { if (opts.id == null || String(m.id) === String(opts.id)) fn(m); });
	send({ type: 'kit.sub', topic, ...opts });
	return () => { off(); send({ type: 'kit.unsub', topic, id: opts.id }); };
}

// the input back to the game / close the view (no-ops in a browser)
export function blur() { if (inGame) native.blur(); }
export function close() { if (inGame) native.close(); }

// the plain browser: fn(msg, emit) answers the messages of the page
export function mock(fn) { mockFn = fn; }
export function debug(on = true) { log = on; }

export const bridge = { inGame, send, sendFrame, on, once, emit, rpc, request, GameError, subscribe, blur, close, mock, debug, latency, now };
export default bridge;
