// item_compare: the stats of an item and the comparison of two. Read-only, through the game SDK only:
//   item.stats(item)        the rows of the native item tooltip (utils_ui.UIInfoItem), the slot the native tooltip
//                           compares with, ammo, weapon addons - the same numbers as the game's own tooltip
//   item.params(item, keys) ltx values of THIS item with its upgrades (utils_item.get_wpn_param / get_param)
// An older kit without them: ini.r_float of the section (no upgrades, no condition) and no native rows.

import { tx } from '/kit/js/lang.js';
export const MAX_LIST = 4;

// the ltx values read for the extra rows
const WPN_KEYS = ['hit_power', 'rpm', 'fire_dispersion_base', 'cam_dispersion', 'cam_dispersion_inc', 'control_inertion_factor',
	'fire_distance', 'bullet_speed', 'ammo_mag_size'];
const DEV_KEYS = ['af_radius'];

const NATIVE_CAT = {
	weapon: () => tx('Основное', 'Main'),
	outfit: (k) => (/_protection$/.test(k) ? tx('Защита', 'Protection') : tx('Снаряжение', 'Gear')),
	backpack: () => tx('Снаряжение', 'Gear'),
	artefact: () => tx('Свойства', 'Properties'),
	booster: () => tx('Действие', 'Effect'),
};
export const CAT_ORDER = [tx('Основное', 'Main'), tx('Защита', 'Protection'), tx('Свойства', 'Properties'), tx('Действие', 'Effect'), tx('Стрельба', 'Shooting'), tx('Снаряжение', 'Gear'), tx('Модули', 'Attachments'), tx('Общее', 'General')];

// the extra rows of a weapon: [key, label, unit, decimals, better]
const WPN_ROWS = [
	['rpm', tx('Скорострельность', 'Rate of fire'), tx('выстр/мин', 'rpm'), 0, 1],
	['fire_dispersion_base', tx('Разброс', 'Spread'), '°', 2, -1],
	['cam_dispersion', tx('Отдача', 'Recoil'), '°', 2, -1],
	['cam_dispersion_inc', tx('Рост отдачи', 'Recoil growth'), '°', 2, -1],
	['control_inertion_factor', tx('Инерция', 'Inertia'), '', 2, -1],
	['fire_distance', tx('Дальность', 'Range'), tx('м', 'm'), 0, 1],
	['bullet_speed', tx('Скорость пули', 'Bullet speed'), tx('м/с', 'm/s'), 0, 1],
];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fixed = (v, d) => (d ? v.toFixed(d).replace(/\.?0+$/, '') : String(Math.round(v)));
export const sameish = (a, b) => Math.abs(a - b) < 1e-6;

// ---------------------------------------------------------------------------------------------- the native format
export function magOf(r) {
	if (num(r.magnitude) != null) return r.magnitude;
	if (r.track) return r.value ? (r.bar || 0) / Math.abs(r.value) : 1;
	return r.value ? (r.num || 0) / r.value : 1;
}
export function unitOf(r) {
	if (typeof r.unit === 'string') return r.unit;
	return r.track ? '' : String(r.text || '').replace(/^[+-]?\d+\s*/, '');
}
// a raw value the way UIInfoItem writes it (also for sums: the belt)
export function nativeText(r, v) {
	const mag = magOf(r);
	if (r.track) return `${Math.ceil(Math.min(1, Math.max(0, Math.abs(v) * mag)) * 100)}%`;
	let n = Math.ceil(v * mag);
	let sign = (r.sign ?? true) && n > 0 ? '+' : '';
	if (r.sign_inverse_txt) {
		if (n > 0) sign = '-';
		else if (n < 0) { n = -n; sign = '+'; }
	}
	return `${sign}${n} ${unitOf(r)}`.trim();
}
// the number a row is compared by: the bar (0..1) or the shown number (as the native comparison does)
export const nativeValue = (r, v = r.value) => {
	if (r.track) return v === r.value && typeof r.bar === 'number' ? r.bar : Math.min(1, Math.max(0, Math.abs(v) * magOf(r)));
	return v * magOf(r);
};

// --------------------------------------------------------------------------------------------------- loading
const cache = new Map(); // id -> { sig, p }
const sigOf = (it) => `${it.sec}|${it.cond}|${it.upg}|${it.mag?.n}|${it.slot}|${it.belt}`;

export function forget(id) { cache.delete(String(id)); }

export function load(game, it) {
	const id = String(it.id);
	const sig = sigOf(it);
	const c = cache.get(id);
	if (c && c.sig === sig && performance.now() - c.at < 30000) return c.p;
	const p = fetchData(game, it).catch((e) => { cache.delete(id); throw e; });
	cache.set(id, { sig, p, at: performance.now() });
	return p;
}

async function fetchData(game, it) {
	const keys = it.cat === 'weapon' ? WPN_KEYS : it.cat === 'device' ? DEV_KEYS : [];
	const calls = [['item.stats', it.id]];
	if (keys.length) calls.push(['item.params', it.id, keys]);
	const res = await game.batch(calls);
	const d = { it, stats: null, params: {}, approx: false };
	if (res[0]?.ok) d.stats = res[0].data || null;
	if (res[1]?.ok) d.params = res[1].data || {};
	// an older kit (no item.stats / item.params): the section's values, without upgrades and condition
	const unknown = (r) => r && !r.ok && r.error && (r.error.code === 'E_UNKNOWN' || r.error.code === 'E_ARGS');
	if (unknown(res[0]) || (keys.length && unknown(res[1]))) {
		d.approx = true;
		if (keys.length && !res[1]?.ok) {
			const rr = await game.batch(keys.map((k) => ['ini.r_float', it.sec, k]));
			keys.forEach((k, i) => { if (rr[i]?.ok) d.params[k] = rr[i].data; });
		}
		if (!d.stats) d.stats = { group: null, slot: (await sectionSlot(game, it.sec)), rows: [] };
	}
	if (d.stats && Array.isArray(d.stats.rows) === false) d.stats.rows = Object.values(d.stats.rows || {});
	if (d.stats && d.stats.ammo && !Array.isArray(d.stats.ammo)) d.stats.ammo = Object.values(d.stats.ammo);
	return d;
}
async function sectionSlot(game, sec) {
	try { const s = await game.ini.r_float(sec, 'slot'); return s != null && s >= 0 ? s + 1 : null; } catch { return null; }
}

// ------------------------------------------------------------------------------------------- the metrics
// metric: { key, cat, label, v (number, compared) | null, text, better: 1 | -1 | 0, bar (0..1, a bar row), row (native) }
export function metrics(d) {
	const out = [];
	const it = d.it;
	const st = d.stats || {};
	const group = st.group;
	for (const r of (st.rows || []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
		if (r.value == null) continue;
		const v = nativeValue(r);
		out.push({
			key: `n.${r.key}`, cat: (NATIVE_CAT[group] || (() => tx('Основное', 'Main')))(r.key), label: r.name || r.key,
			v, text: r.text || nativeText(r, r.value), bar: r.track ? v : null, row: r,
			better: r.sign_inverse ? -1 : 1, neg: !!r.neg,
		});
	}
	const p = d.params || {};
	if (it.cat === 'weapon') {
		const ammo = st.ammo || [];
		const hp = num(p.hit_power);
		if (hp != null) {
			const a = ammo[0];
			const k = a && num(a.k_hit) != null ? a.k_hit : 1;
			const pellets = a && num(a.buck_shot) > 1 ? a.buck_shot : 1;
			const dmg = (hp ? hp * k : k) * pellets;
			out.push({ key: 'w.damage', cat: tx('Стрельба', 'Shooting'), label: pellets > 1 ? tx(`Урон (×${pellets} дробин)`, `Damage (×${pellets} pellets)`) : tx('Урон выстрела', 'Damage of a shot'), v: dmg, text: fixed(dmg, 2), better: 1, dec: 2 });
		}
		for (const [k, label, unit, dec, better] of WPN_ROWS) {
			const v = num(p[k]);
			if (v == null || (v === 0 && k !== 'cam_dispersion_inc')) continue;
			out.push({ key: `w.${k}`, cat: tx('Стрельба', 'Shooting'), label, v, text: `${fixed(v, dec)}${unit ? ` ${unit}` : ''}`, better, unit, dec });
		}
		if (!st.rows?.some((r) => r.key === 'ammo_mag_size') && num(p.ammo_mag_size)) {
			out.push({ key: 'n.ammo_mag_size', cat: tx('Основное', 'Main'), label: tx('Магазин', 'Magazine'), v: p.ammo_mag_size, text: String(p.ammo_mag_size), better: 1 });
		}
		if (ammo.length) {
			const names = ammo.map((a) => a.name || a.sec).filter(Boolean);
			out.push({ key: 'w.ammo', cat: tx('Стрельба', 'Shooting'), label: tx('Патроны', 'Ammo'), v: null, text: names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : ''), better: 0 });
		}
		const ad = st.addons || {};
		for (const [k, label] of [['scope', tx('Прицел', 'Scope')], ['silencer', tx('Глушитель', 'Silencer')], ['gl', tx('Подствольник', 'Grenade launcher')]]) {
			const a = ad[k];
			if (!a) continue;
			const status = Number(a.status) || 0;
			const text = a.on ? (a.name || (status === 1 ? tx('встроен', 'built in') : tx('установлен', 'installed'))) : status === 2 ? tx('можно поставить', 'can be installed') : status === 1 ? tx('встроен', 'built in') : '—';
			out.push({ key: `w.${k}`, cat: tx('Модули', 'Attachments'), label, v: a.on ? 1 : status ? 0.5 : 0, text, better: 0 });
		}
	}
	if (it.cat === 'device' && num(p.af_radius)) out.push({ key: 'd.af_radius', cat: tx('Свойства', 'Properties'), label: tx('Радиус обнаружения', 'Detection radius'), v: p.af_radius, text: tx(`${fixed(p.af_radius, 1)} м`, `${fixed(p.af_radius, 1)} m`), better: 1, unit: tx('м', 'm'), dec: 1 });
	if (num(it.weight) != null) out.push({ key: 'g.weight', cat: tx('Общее', 'General'), label: tx('Вес', 'Weight'), v: it.weight, text: tx(`${fixed(it.weight, 2)} кг`, `${fixed(it.weight, 2)} kg`), better: -1, unit: tx('кг', 'kg'), dec: 2 });
	if (num(it.cond) != null && it.cat !== 'ammo') out.push({ key: 'g.cond', cat: tx('Общее', 'General'), label: tx('Состояние', 'Condition'), v: it.cond, text: `${Math.round(it.cond * 100)}%`, better: 1, pct: true });
	if (num(it.upg)) out.push({ key: 'g.upg', cat: tx('Общее', 'General'), label: tx('Улучшений', 'Upgrades'), v: it.upg, text: String(it.upg), better: 1 });
	if (num(it.cost) != null) out.push({ key: 'g.cost', cat: tx('Общее', 'General'), label: tx('Цена', 'Price'), v: it.cost, text: `${Number(it.cost).toLocaleString('ru-RU')} RU`, better: 0 });
	return out;
}

// the delta of one metric: { d, text, sign: 1 better | -1 worse | 0 }
export function delta(a, b) {
	if (!a || !b || a.v == null || b.v == null || a.better === 0) return null;
	const d = a.v - b.v;
	if (sameish(d, 0)) return { d: 0, text: '=', sign: 0 };
	let text;
	const sg = (n) => (n > 0 ? '+' : n < 0 ? '−' : d > 0 ? '+' : '−');
	if (a.bar != null) {
		const n = Math.ceil(d * 100); // as the native comparison: math.ceil((a - b) * 100) .. "%"; 0 there - "<1%" here
		text = n === 0 ? `${sg(0)}<1%` : `${sg(n)}${Math.abs(n)}%`;
	} else if (a.row) {
		const n = Math.ceil(d);
		const u = a.row.unit ? ` ${a.row.unit}` : '';
		text = n === 0 ? `${sg(0)}<1${u}` : `${sg(n)}${Math.abs(n)}${u}`;
	} else if (a.pct) {
		const n = Math.round(Math.abs(d) * 100);
		text = `${sg(d)}${n || '<1'}%`;
	} else {
		const dec = a.dec ?? (Math.abs(d) >= 10 ? 0 : Math.abs(d) >= 1 ? 1 : 2);
		const t = fixed(Math.abs(d), dec);
		text = `${sg(d)}${t === '0' ? `<${fixed(10 ** -dec, dec)}` : t}${a.unit ? ` ${a.unit}` : ''}`;
	}
	return { d, text, sign: Math.sign(d) * a.better };
}

// the metrics of a group of items side by side: [{ cat, rows: [{ key, label, cells: [metric | null], best: index[] }] }]
export function table(list) {
	const per = list.map((d) => new Map(metrics(d).map((m) => [m.key, m])));
	const order = [];
	const seen = new Set();
	per.forEach((m) => { for (const [k, x] of m) if (!seen.has(k)) { seen.add(k); order.push({ key: k, label: x.label, cat: x.cat, better: x.better }); } });
	const cats = new Map();
	for (const o of order) {
		const cells = per.map((m) => m.get(o.key) || null);
		let best = [];
		if (o.better && cells.filter((c) => c && c.v != null).length > 1) {
			const vals = cells.map((c) => (c && c.v != null ? c.v * o.better : -Infinity));
			const top = Math.max(...vals);
			if (!vals.every((v) => v === top || v === -Infinity)) best = vals.map((v, i) => (sameish(v, top) ? i : -1)).filter((i) => i >= 0);
		}
		if (!cats.has(o.cat)) cats.set(o.cat, []);
		cats.get(o.cat).push({ key: o.key, label: o.label, cells, best });
	}
	return [...cats.entries()].sort((a, b) => CAT_ORDER.indexOf(a[0]) - CAT_ORDER.indexOf(b[0])).map(([cat, rows]) => ({ cat, rows }));
}

// the radar axes of a kind: [{ key, label, of(metricMap) -> 0..1 | null }]
export function radarAxes(group, list) {
	const per = list.map((d) => new Map(metrics(d).map((m) => [m.key, m])));
	const maxOf = (k) => Math.max(0, ...per.map((m) => m.get(k)?.v ?? 0));
	const rel = (k) => (m) => { const v = m.get(k)?.v; const mx = maxOf(k); return v == null || !mx ? null : v / mx; };
	const bar = (k) => (m) => m.get(k)?.bar ?? null;
	if (group === 'weapon') {
		return { per, axes: [
			{ label: tx('Урон', 'Damage'), of: bar('n.damage') },
			{ label: tx('Темп', 'Rate'), of: bar('n.fire_rate') },
			{ label: tx('Точность', 'Accuracy'), of: bar('n.accuracy') },
			{ label: tx('Управл.', 'Handling'), of: bar('n.handling') },
			{ label: tx('Дальность', 'Range'), of: rel('w.fire_distance') },
			{ label: tx('Магазин', 'Magazine'), of: rel('n.ammo_mag_size') },
		] };
	}
	if (group === 'outfit') {
		const keys = [['burn', tx('Огонь', 'Fire')], ['shock', tx('Электро', 'Electric')], ['chemical_burn', tx('Химия', 'Chemical')], ['radiation', tx('Радиация', 'Radiation')], ['telepatic', tx('Пси', 'Psi')],
			['strike', tx('Удар', 'Impact')], ['wound', tx('Разрыв', 'Rupture')], ['explosion', tx('Взрыв', 'Explosion')], ['fire_wound', tx('Пуля', 'Bullet')]];
		return { per, axes: keys.map(([k, label]) => ({ label, of: bar(`n.${k}_protection`) })) };
	}
	return null;
}
