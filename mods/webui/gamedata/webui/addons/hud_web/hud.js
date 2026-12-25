// hud_web: the player's HUD as a web page (a HUD widget of the addon, see addon.ltx and README.md).
//
// Lua (scripts\webui_hud_web.script) pushes the data, nothing here asks for it:
//   hud_web.fast   { bars: { hp, st, psy, rad, bleed, show: { hp, st, psy } }, weapon: { sec, mag, total, fire, ammo,
//                    ammo_name, gl } | false }                                     ~10 a second, only when it changed
//   hud_web.slow   { icons: [{ k, icon, back, color, flash_icon, flash_back }], belt: [{ id, sec }],
//                    quick: [{ i, bind, sec, n }], opts: { belt } }                  ~2 a second, when it changed
//   hud_web.marks  { marks: [{ k, x, z, kind, label }] }                           ~1 a second, when it changed
//   hud_web.cam    { h, x, z }                                                     each game frame the camera turned
//   hud_web.edit   { on }                                                          the layout editor (the addons manager opens it)
// The page says hud_web.ready when it can draw (Lua hides the native parts only after that; hud_web.ping asks it again)
// and hud_web.edit_done when the player closes the editor.
//
// The elements wear the game's own textures (/tex-region/<id>.png of the engine) and icons (/icon/<section>.png).
// Other addons may put widgets into kit slots hud.left / hud.right (kit.widget({ slot: 'hud.right', ... })).
import { tx } from '/kit/js/lang.js';
import kit, { h, game, tex, bridge } from '/kit/js/kit.js';
import { createLayout } from './layout.js';
import { createCompass } from './compass.js';

// The page draws before kit.boot is done: boot asks the game (the addons of the page) and, during a level load, the
// game answers a second or more later. Textures come by URL, the data by Lua's pushes: neither needs boot.
const booted = kit.boot({ page: 'hud', skinWait: 0 }).catch((e) => console.error('hud_web: kit.boot', e));

const root = h('div', { class: 'hud-root' });
document.body.append(root);
const T = (id) => `url("${tex.url(id)}")`;
const arr = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

const layout = createLayout({ root, onEditDone: () => bridge.send('hud_web.edit_done') });

// -------------------------------------------------------------------------------------------------------- vitals
// maingame.xml hud_states: the back (ui_inGame2_Patroni_HUD_main_window) with the red health bar on it, the gold psy
// bar over its upper half, the blue stamina bar under it. A progress bar of X-Ray crops its texture: so does clip-path.
function bar(cls, texId) {
	const fill = h('i', { class: 'vit-fill', style: { backgroundImage: T(texId) } });
	const el = h('div', { class: `vit-bar vit-bar--${cls}` }, fill);
	let last = -1;
	el.set = (v) => {
		v = Math.max(0, Math.min(1, Number(v) || 0));
		if (Math.abs(v - last) < 0.0005) return;
		last = v;
		fill.style.clipPath = `inset(0 ${((1 - v) * 100).toFixed(2)}% 0 0)`;
	};
	return el;
}
const hpBar = bar('hp', 'ui_inGame2_Patroni_HUD_red_bar');
const psyBar = bar('psy', 'ui_inGame2_Patroni_HUD_gold_bar');
const stBar = bar('st', 'ui_inGame2_Patroni_HUD_blue_bar');
const vitals = h('div', { class: 'vit' },
	h('div', { class: 'vit-main', style: { backgroundImage: T('ui_inGame2_Patroni_HUD_main_window') } }, hpBar, psyBar),
	stBar);
layout.add('vitals', vitals, { ax: 'l', ay: 'b', x: 22, y: 18 }, tx('Здоровье и выносливость', 'Health and stamina'));

// --------------------------------------------------------------------------------------------- the status icons
// actor_status.script (UIIndicators): a slot background coloured by the level (white .. red), the icon over it; some
// blink (ui_slow_blinking_alpha). The bleeding icon (blood_icon_part_1..3) goes first, as the old hud_states had it.
const icons = h('div', { class: 'ind' });
layout.add('icons', icons, { ax: 'l', ay: 'b', x: 300, y: 6 }, tx('Индикаторы состояния', 'Status icons'));
const iconEls = new Map();
function iconEl(k) {
	let e = iconEls.get(k);
	if (!e) {
		e = { back: h('i', { class: 'ind-back' }), icon: h('i', { class: 'ind-icon' }), last: '' };
		e.el = h('div', { class: 'ind-slot' }, e.back, e.icon);
		iconEls.set(k, e);
	}
	return e;
}
function setIcons(list, bleed) {
	const want = [];
	if (bleed > 0.01) {
		const lvl = bleed > 0.7 ? 3 : bleed > 0.35 ? 2 : 1;
		want.push({ k: 'bleeding', icon: `ui_inGame2_blood_icon_part_${lvl}`, back: 'ui_inGame2_indicator_slot', color: '#ff3232', flash_icon: true });
	}
	want.push(...list);
	const keep = new Set();
	want.forEach((w, i) => {
		const e = iconEl(w.k);
		keep.add(w.k);
		const sig = `${w.icon}|${w.back}|${w.color}|${w.flash_icon}|${w.flash_back}`;
		if (sig !== e.last) {
			e.last = sig;
			e.icon.style.backgroundImage = w.icon ? T(w.icon) : '';
			e.back.style.setProperty('--img', w.back ? T(w.back) : 'none');
			// the native tints the background with SetTextureColor: a multiply of the texture by the colour
			e.back.style.setProperty('--tint', w.color || '#fff');
			e.icon.classList.toggle('blink', !!w.flash_icon);
			e.back.classList.toggle('blink', !!w.flash_back);
		}
		if (icons.children[i] !== e.el) icons.insertBefore(e.el, icons.children[i] || null);
	});
	for (const [k, e] of iconEls) if (!keep.has(k)) { e.el.remove(); iconEls.delete(k); }
	icons.classList.toggle('is-empty', want.length === 0);
}

// -------------------------------------------------------------------------------------------------- the weapon
// hud_states: the rounds in the magazine (static_cur_ammo), the icon of the loaded ammo under it (static_wpn_icon),
// the fire mode (static_fire_mode: "A" or the queue size) and the grenade launcher on its left.
const wMag = h('b', { class: 'wpn-mag', text: '—' });
const wTotal = h('span', { class: 'wpn-total' });
const wFire = h('span', { class: 'wpn-fire' });
const wGl = h('span', { class: 'wpn-gl', text: tx('ПГ', 'GL') });
const wIcon = h('img', { class: 'wpn-icon', alt: '' });
const wName = h('span', { class: 'wpn-ammo' });
wIcon.addEventListener('error', () => { wIcon.style.visibility = 'hidden'; });
wIcon.addEventListener('load', () => { wIcon.style.visibility = ''; });
const weapon = h('div', { class: 'wpn is-empty' },
	h('div', { class: 'wpn-side' }, wFire, wGl),
	h('div', { class: 'wpn-main' }, h('div', { class: 'wpn-count' }, wMag, wTotal), h('div', { class: 'wpn-ammoline' }, wIcon, wName)));
layout.add('weapon', weapon, { ax: 'r', ay: 'b', x: 22, y: 8 }, tx('Оружие и патроны', 'Weapon and ammo'));
let lastAmmo = null;
function setWeapon(w) {
	weapon.classList.toggle('is-empty', !w);
	if (!w) return;
	const txt = (el, v) => { v = v == null ? '' : String(v); if (el.textContent !== v) el.textContent = v; };
	txt(wMag, w.mag ?? '—');
	txt(wTotal, w.total != null ? `/ ${w.total}` : '');
	txt(wFire, w.fire || '');
	wFire.hidden = !w.fire;
	wGl.classList.toggle('on', !!w.gl);
	txt(wName, w.ammo_name || '');
	if (w.ammo !== lastAmmo) {
		lastAmmo = w.ammo;
		if (w.ammo) wIcon.src = tex.icon(w.ammo); else wIcon.removeAttribute('src');
		wIcon.hidden = !w.ammo;
	}
}

// ---------------------------------------------------------------------------------------------------- the belt
// item_artefact.script (UIBelt): the artefacts on the belt, each on the slot texture ui_hud_icon_artefact.
const belt = h('div', { class: 'belt is-empty' });
layout.add('belt', belt, { ax: 'r', ay: 'b', x: 200, y: 12 }, tx('Пояс (артефакты)', 'Belt (artefacts)'));
let beltSig = '';
function setBelt(list, on) {
	list = on === false ? [] : list;
	const sig = list.map((b) => `${b.id}:${b.sec}`).join(',');
	if (sig === beltSig) return;
	beltSig = sig;
	belt.replaceChildren(...list.map((b) => h('div', { class: 'belt-slot', style: { backgroundImage: T('ui_hud_icon_artefact') } },
		h('img', { class: 'belt-icon', src: tex.icon(b.sec), alt: '' }))));
	belt.classList.toggle('is-empty', list.length === 0);
}

// ---------------------------------------------------------------------------------------------- the quick slots
// maingame.xml quick_slot0..3 (the console variables slot_0..3): the item, how many the player has, the key.
const quick = h('div', { class: 'quick is-empty' });
layout.add('quick', quick, { ax: 'c', ay: 'b', x: 0, y: 14 }, tx('Быстрые слоты', 'Quick slots'));
const qEls = [0, 1, 2, 3].map((i) => {
	const img = h('img', { class: 'q-icon', alt: '' });
	img.addEventListener('error', () => { img.hidden = true; });
	const n = h('span', { class: 'q-n' });
	const el = h('div', { class: 'q-slot is-free' }, img, n, h('span', { class: 'q-key', text: game.key(`kQUICK_USE_${i + 1}`, String(i + 1)) }));
	quick.append(el);
	return { el, img, n, sec: null };
});
function setQuick(list) {
	let any = false;
	list.forEach((q) => {
		const e = qEls[(q.i || 1) - 1];
		if (!e) return;
		const sec = q.sec || null;
		if (sec) any = true;
		if (sec !== e.sec) {
			e.sec = sec;
			if (sec) { e.img.hidden = false; e.img.src = tex.icon(sec); } else { e.img.hidden = true; e.img.removeAttribute('src'); }
		}
		e.el.classList.toggle('is-free', !sec);
		e.el.classList.toggle('is-out', !!sec && !q.n);
		const t = sec ? String(q.n ?? 0) : '';
		if (e.n.textContent !== t) e.n.textContent = t;
	});
	quick.classList.toggle('is-empty', !any);
}

// ----------------------------------------------------------------------------------------------- the compass
const compass = createCompass();
layout.add('compass', compass.el, { ax: 'c', ay: 't', x: 0, y: 12 }, tx('Компас', 'Compass'));

// ----------------------------------------------------------------------------------- slots for other addons
const extL = h('div', { class: 'hud-ext' }, kit.slot('hud.left'));
const extR = h('div', { class: 'hud-ext' }, kit.slot('hud.right'));
layout.add('ext_left', extL, { ax: 'l', ay: 'c', x: 22, y: 0 }, tx('Виджеты аддонов (слева)', 'Addon widgets (left)'));
layout.add('ext_right', extR, { ax: 'r', ay: 'c', x: 22, y: 0 }, tx('Виджеты аддонов (справа)', 'Addon widgets (right)'));

// hud.free: each widget of this slot is an element of the layout of its own - moved, scaled and hidden in the editor
// like the HUD's own ones, its place kept by its id ('w:<widget id>'). Where it is first: the layout of the widget -
// kit.widget({ ..., layout: { ax, ay, x, y, s }, label }) if the kit lists them (slots.widgets()), else the attributes
// of its element: data-hud-layout='{"ax":"r","ay":"t","x":22,"y":300}', data-hud-label="Задания"; else a column at the
// right. The widget element is placed as it is (left/top/transform are the layout's: style its insides, not those).
const freeSlot = kit.slot('hud.free');
const free = h('div', { class: 'hud-free' }, freeSlot);
root.append(free);
const freeIds = new Map();   // widget id -> its element
function freeMeta(id) {
	try { return kit.slots.widgets().find((w) => w.id === id) || {}; } catch { return {}; }
}
function freeDef(el, meta, n) {
	let l = meta.layout;
	if (!l) { try { l = JSON.parse(el.dataset.hudLayout || 'null'); } catch { l = null; } }
	const def = { ax: 'r', ay: 't', x: 22, y: 200 + n * 70 };
	if (l && typeof l === 'object') {
		if ('lcr'.includes(l.ax) && l.ax) def.ax = l.ax;
		if ('tcb'.includes(l.ay) && l.ay) def.ay = l.ay;
		if (Number.isFinite(l.x)) def.x = l.x;
		if (Number.isFinite(l.y)) def.y = l.y;
		if (Number.isFinite(l.s)) def.s = Math.min(2.5, Math.max(0.5, l.s));
		if (l.hidden === true) def.hidden = true;
	}
	return def;
}
function syncFree() {
	const now = new Map();
	for (const el of freeSlot.children) if (el.dataset.widget) now.set(el.dataset.widget, el);
	for (const [id, el] of freeIds) {
		if (now.get(id) !== el) { layout.remove(`w:${id}`); freeIds.delete(id); }
	}
	let n = freeIds.size;
	for (const [id, el] of now) {
		if (freeIds.has(id)) continue;
		const meta = freeMeta(id);
		const label = String(meta.label || el.dataset.hudLabel || id).slice(0, 60);
		layout.add(`w:${id}`, el, freeDef(el, meta, n++), label, { keep: true });
		freeIds.set(id, el);
	}
}
new MutationObserver(syncFree).observe(freeSlot, { childList: true });
syncFree();

// --------------------------------------------------------------------------------------------------- the data
let lastIcons = [];
let lastBleed = 0;
bridge.on('hud_web.fast', (m) => {
	const b = m.bars || {};
	hpBar.set(b.hp);
	stBar.set(b.st);
	psyBar.set(b.psy);
	const show = b.show || {};
	hpBar.hidden = show.hp === false;
	stBar.hidden = show.st === false;
	psyBar.hidden = show.psy === false;
	lastBleed = Number(b.bleed) || 0;
	setIcons(lastIcons, lastBleed);
	setWeapon(m.weapon || null);
	document.documentElement.classList.add('hud-live');
});
bridge.on('hud_web.slow', (m) => {
	lastIcons = arr(m.icons);
	setIcons(lastIcons, lastBleed);
	setBelt(arr(m.belt), m.opts ? m.opts.belt : true);
	setQuick(arr(m.quick));
});
bridge.on('hud_web.marks', (m) => compass.setMarks(arr(m.marks)));
bridge.on('hud_web.cam', (m) => compass.setCam(m));
bridge.on('hud_web.edit', (m) => layout.edit(!!m.on));

layout.loadLocal();
bridge.send('hud_web.ready', { v: 1 });
// the layout of this save when the game answers (after boot: in a browser the stand-in game comes with it)
booted.then(() => layout.loadGame());
// Lua missed it (it was not listening yet): it asks again
bridge.on('hud_web.ping', () => bridge.send('hud_web.ready', { v: 1 }));

// ------------------------------------------------------------------------------------------- a plain browser
// No game: pretend data, so the page can be laid out in a browser (kit/tools/preview_server.py gives the textures).
// ?edit=1 opens the editor.
if (!bridge.inGame) {
	const P = new URLSearchParams(location.search);
	let t = 0;
	const tick = () => {
		t += 1;
		bridge.emit({ type: 'hud_web.fast', bars: { hp: 0.55 + 0.4 * Math.sin(t / 40), st: 0.7 + 0.3 * Math.cos(t / 23), psy: 0.15, bleed: t % 200 < 80 ? 0.4 : 0, show: { hp: true, st: true, psy: true } },
			weapon: { sec: 'wpn_ak74', mag: 30 - (t >> 2) % 31, total: 120, fire: (t >> 6) % 2 ? 'A' : '1', ammo: 'ammo_5.45x39_fmj', ammo_name: '5.45x39 FMJ', gl: false } });
		bridge.emit({ type: 'hud_web.cam', h: (t * 0.7) % 360, x: 0, z: 0 });
	};
	setInterval(tick, 50);
	bridge.emit({ type: 'hud_web.slow', icons: [
		{ k: 'Radiation', icon: 'ui_inGame2_booster_rad', back: 'ui_inGame2_indicator_slot', color: '#ffff32', flash_icon: true },
		{ k: 'Hunger', icon: 'ui_inGame2_indicator_hunger', back: 'ui_inGame2_indicator_slot', color: '#ff7d32' },
		{ k: 'HpRestore', icon: 'ui_inGame2_booster_health', back: 'ui_inGame2_booster_slot', color: '#ffffff' }],
	belt: [{ id: 1, sec: 'af_medusa' }, { id: 2, sec: 'af_blood' }],
	quick: [{ i: 1, bind: 'kQUICK_USE_1', sec: 'medkit', n: 3 }, { i: 2, bind: 'kQUICK_USE_2', sec: 'bandage', n: 5 }, { i: 3, bind: 'kQUICK_USE_3' }, { i: 4, bind: 'kQUICK_USE_4', sec: 'antirad', n: 0 }],
	opts: { belt: true } });
	bridge.emit({ type: 'hud_web.marks', marks: [
		{ k: 'task:a', x: 120, z: 300, kind: 'task', label: tx('Найти тайник', 'Find the stash') },
		{ k: 'task:b', x: -200, z: -50, kind: 'task2', label: tx('Убить химеру', 'Kill the chimera') },
		{ k: 'mate:1', x: 10, z: -20, kind: 'mate' }] });
	if (P.get('edit')) layout.edit(true);
	window.hudWeb = { layout, compass };
}
