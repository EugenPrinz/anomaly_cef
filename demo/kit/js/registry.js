// webui kit: the registry of components. Pages build through it (ui.button(...), ui.window(...)), so an addon can
// replace or edit any component for every page that uses it:
//   define('button', (props) => el)                      a component (the kit defines its own in ui/*.js)
//   override('button', (props, base) => { const el = base(props); el.classList.add('x'); return el; })
//   extend('itemTooltip', (el, props) => { el.append(...) })    after-create edits (cheaper to write than override)
//   ui.button({ label: 'OK' }) === create('button', { label: 'OK' })

const factories = new Map();  // name -> factory(props, ...rest)
const wrappers = new Map();   // name -> [wrapper(props, base, ...rest)]
const after = new Map();      // name -> [fn(el, props)]

export function define(name, factory) {
	factories.set(name, factory);
	return factory;
}

export function override(name, wrapper) {
	if (!wrappers.has(name)) wrappers.set(name, []);
	wrappers.get(name).push(wrapper);
	return () => { const l = wrappers.get(name); l.splice(l.indexOf(wrapper), 1); };
}

export function extend(name, fn) {
	if (!after.has(name)) after.set(name, []);
	after.get(name).push(fn);
	return () => { const l = after.get(name); l.splice(l.indexOf(fn), 1); };
}

export function has(name) { return factories.has(name); }
export function names() { return [...factories.keys()]; }

export function create(name, props = {}, ...rest) {
	let fn = factories.get(name);
	if (!fn) throw new Error(`webui kit: no component "${name}"`);
	for (const w of wrappers.get(name) || []) {
		const base = fn;
		fn = (p, ...r) => w(p, base, ...r);
	}
	const el = fn(props, ...rest);
	for (const a of after.get(name) || []) {
		try { a(el, props); } catch (e) { console.error(`webui kit: extend(${name})`, e); }
	}
	if (el && el.dataset && !el.dataset.kit) el.dataset.kit = name;
	return el;
}

// ui.<name>(props, ...) for every defined component
export const ui = new Proxy({}, {
	get: (_, name) => (typeof name === 'string' ? (props, ...rest) => create(name, props, ...rest) : undefined),
	has: (_, name) => factories.has(name),
});
