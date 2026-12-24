// webui kit: a tiny reactive state. signal() holds a value; effect() reruns when the signals it read change; the
// reruns of one tick are batched (a microtask), so ten changes in a row cost one DOM update. Bind small things (a
// text, an attribute, one row) to signals: then only they repaint, never the whole window.
//
//   const hp = signal(0.8);
//   effect(() => bar.style.setProperty('--v', hp.value));   // reruns when hp changes
//   hp.value = 0.5;
//   const s = store({ hp: 1, money: 0 }); s.set({ money: 500 }); s.money.value   // a signal per key
//   const items = keyed(new Map())   // see list helpers in ui/*.js

let current = null;          // the effect that is running (collects the signals it reads)
const queue = new Set();     // effects to rerun
let scheduled = false;
let batching = 0;

function flush() {
	scheduled = false;
	let guard = 0;
	while (queue.size && guard++ < 100) {
		const list = [...queue];
		queue.clear();
		for (const e of list) e.run();
	}
	if (queue.size) { console.error('webui kit: effects keep changing their own signals'); queue.clear(); }
}

function schedule(e) {
	queue.add(e);
	if (!scheduled && !batching) {
		scheduled = true;
		queueMicrotask(flush);
	}
}

const SIGNAL = Symbol('kit.signal');
export const isSignal = (v) => !!(v && v[SIGNAL]);

// Lua has one kind of table: its empty list comes as {} (and a list with holes as { "1": .., "3": .. }). asList(v) is
// the list in it: an array as it is, null / undefined / {} -> [], an object of values -> its values in key order.
// Use it wherever data from Lua should be a list (game.call results the catalog types as lists are shaped already).
export function asList(v) {
	if (Array.isArray(v)) return v;
	if (!v || typeof v !== 'object') return [];
	const keys = Object.keys(v);
	if (!keys.length) return [];
	if (keys.every((k) => /^\d+$/.test(k))) return keys.sort((a, b) => a - b).map((k) => v[k]);
	return Object.values(v);
}

export function signal(initial, equals = Object.is) {
	let value = initial;
	const subs = new Set();
	return {
		[SIGNAL]: true,
		get value() {
			if (current) { subs.add(current); current.deps.add(subs); }
			return value;
		},
		set value(v) {
			if (equals(value, v)) return;
			value = v;
			for (const e of subs) schedule(e);
		},
		peek: () => value,
		set(v) { this.value = v; },
		update(fn) { this.value = fn(value); },
		// for mutated objects/arrays: tell the readers it changed
		touch() { for (const e of subs) schedule(e); },
		subscribe(fn) { return effect(() => fn(this.value)); },
	};
}

// fn reruns when a signal it read changes. Returns dispose(). fn may return a cleanup, called before each rerun.
export function effect(fn) {
	const e = {
		deps: new Set(),
		cleanup: null,
		disposed: false,
		run() {
			if (e.disposed) return;
			for (const d of e.deps) d.delete(e);
			e.deps.clear();
			if (typeof e.cleanup === 'function') e.cleanup();
			const prev = current;
			current = e;
			try { e.cleanup = fn(); } catch (err) { console.error('webui kit effect:', err); } finally { current = prev; }
		},
	};
	e.run();
	return () => {
		e.disposed = true;
		for (const d of e.deps) d.delete(e);
		e.deps.clear();
		if (typeof e.cleanup === 'function') e.cleanup();
	};
}

// a signal computed from others (eager, cheap: use it for small derived values)
export function computed(fn, equals) {
	const s = signal(undefined, equals);
	effect(() => { s.value = fn(); });
	return {
		[SIGNAL]: true,
		get value() { return s.value; },
		peek: () => s.peek(),
		subscribe: (f) => s.subscribe(f),
	};
}

// read signals without subscribing
export function untracked(fn) {
	const prev = current;
	current = null;
	try { return fn(); } finally { current = prev; }
}

// several changes, one update
export function batch(fn) {
	batching++;
	try { return fn(); } finally {
		if (--batching === 0 && queue.size && !scheduled) { scheduled = true; queueMicrotask(flush); }
	}
}

// the effects run now (tests, or before measuring the DOM)
export function flushSync() { if (queue.size) flush(); }

// an object of signals: s.key is a signal (made on first use, so a page may bind to keys Lua has not sent yet);
// s.set({..}) changes only the keys whose values differ (objects compare by JSON: a resent identical value does not
// repaint)
export function store(initial = {}) {
	const sigs = {};
	const sameJson = (a, b) => a === b || (a && b && typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
	const ensure = (k) => (sigs[k] ??= signal(undefined, sameJson));
	for (const [k, v] of Object.entries(initial)) ensure(k).value = v;
	const methods = {
		set(patch) { batch(() => { for (const [k, v] of Object.entries(patch || {})) ensure(k).value = v; }); },
		get: (k) => ensure(k),
		snapshot() { const o = {}; for (const k of Object.keys(sigs)) o[k] = sigs[k].peek(); return o; },
		keys: () => Object.keys(sigs),
	};
	const extra = {};
	return new Proxy(sigs, {
		get(_, k) {
			if (typeof k !== 'string') return undefined;
			if (k in methods) return methods[k];
			if (k in extra) return extra[k];
			return ensure(k);
		},
		set(_, k, v) { extra[k] = v; return true; }, // s.stop = fn: plain props
		has: (_, k) => k in sigs,
		ownKeys: () => Reflect.ownKeys(sigs),
		getOwnPropertyDescriptor: (_, k) => Reflect.getOwnPropertyDescriptor(sigs, k),
	});
}

// a collection by key, with change tracking per item: the list/grid components read it and touch only the items
// that changed. coll.version is a signal bumped on every change; coll.changed lists the keys of the last change.
export function collection(keyOf = (x) => x.id) {
	const map = new Map();
	const json = new Map();
	const version = signal(0);
	const c = {
		map,
		version,
		changed: new Set(),
		removed: new Set(),
		get size() { return map.size; },
		get(k) { return map.get(String(k)); },
		values() { return [...map.values()]; },
		// replace all: items equal (by JSON) to the ones held are kept as they are
		reset(items) {
			items = asList(items);
			const seen = new Set();
			c.changed = new Set();
			c.removed = new Set();
			for (const it of items) {
				const k = String(keyOf(it));
				seen.add(k);
				const j = JSON.stringify(it);
				if (json.get(k) !== j) { json.set(k, j); map.set(k, it); c.changed.add(k); }
			}
			for (const k of [...map.keys()]) if (!seen.has(k)) { map.delete(k); json.delete(k); c.removed.add(k); }
			if (c.changed.size || c.removed.size) version.value++;
		},
		// a delta: items to set (new or changed), keys to remove
		patch(set = [], del = []) {
			set = asList(set);
			del = asList(del);
			c.changed = new Set();
			c.removed = new Set();
			for (const it of set) {
				const k = String(keyOf(it));
				const j = JSON.stringify(it);
				if (json.get(k) !== j) { json.set(k, j); map.set(k, it); c.changed.add(k); }
			}
			for (const k0 of del) {
				const k = String(k0);
				if (map.delete(k)) { json.delete(k); c.removed.add(k); }
			}
			if (c.changed.size || c.removed.size) version.value++;
		},
	};
	return c;
}
