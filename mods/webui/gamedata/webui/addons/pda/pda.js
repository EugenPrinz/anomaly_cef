// The web PDA (window "pda"): the frame, the header and the tabs of the native PDA (configs\ui\pda_16.xml), on the kit.
// Lua: scripts\webui_pda.script (the protocol is at its top). README.md here: how it is built and how addons extend it.
import kit, { h, signal, effect, bridge } from '/kit/js/kit.js';
import * as skin from './skin.js';
import { at, line, btn, tut, UX, U, onPda, setStrings, T, L } from './skin.js';
import { tasksTab } from './tasks.js';
import { rankingTab, relationsTab, contactsTab, logsTab } from './tabs.js';
import { encyclopediaTab } from './encyclopedia.js';
import { radioTab } from './radio.js';

const inGame = bridge.inGame;
let mock;
if (!inGame) mock = (await import('./mock.js')).mock;
const page = await kit.boot({ page: 'pda', mock, skinWait: 1500 });
// the sizes of the frame pieces (regions) are needed to lay out the frames: a short wait the first time only
await Promise.race([kit.tex.ready, new Promise((r) => setTimeout(r, 1500))]);

// ---------------------------------------------------------------------------------------------------------- state
const S = {
	tab: signal('eptTasks'),
	tabs: signal([]),
	time: signal(''), date: signal(''), battery: signal(1),
	level: signal(''), levelName: signal(''),
	tasks: signal({ list: [], active: null, finished: [] }),
	// in the game the view is kept loaded hidden: not seen until Lua says so (kit.visible)
	visible: signal(!inGame),
};
const send = (type, data) => bridge.send(type, data);

// -dbg: every press on the page (where, the page size, what is under it) and every tab switch go to the game log
let dbg = false;
const desc = (el) => {
	if (!el || el.nodeType !== 1) return String(el);
	const c = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
	const extra = el.dataset?.tab || el.dataset?.tut || '';
	return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${c}${extra ? `[${extra}]` : ''}`;
};
for (const type of ['pointerdown', 'click', 'wheel', 'contextmenu']) {
	document.addEventListener(type, (e) => {
		if (!dbg) return;
		const under = document.elementFromPoint(e.clientX, e.clientY);
		console.info(`pda: ${type} ${Math.round(e.clientX)},${Math.round(e.clientY)} button ${e.button}${type === 'wheel' ? ` dy ${Math.round(e.deltaY)}` : ''}`
			+ ` (page ${innerWidth}x${innerHeight}) target ${desc(e.target)} under ${desc(under)} < ${desc(under?.parentElement)}`);
	}, { capture: true, passive: true });
}

let firstState;
const stateCame = new Promise((r) => { firstState = r; });
onPda('pda.state', (m) => {
	dbg = !!m.dbg;
	if (m.tr) setStrings(m.tr);
	kit.batch(() => {
		if (Array.isArray(m.tabs)) S.tabs.value = m.tabs;
		S.time.value = m.time || ''; S.date.value = m.date || ''; S.battery.value = m.battery ?? 1;
		S.level.value = m.level || ''; S.levelName.value = m.level_name || '';
		if (m.tab && built) showTab(m.tab, false);
		else if (m.tab) S.tab.value = m.tab;
	});
	firstState();
});
onPda('pda.clock', (m) => kit.batch(() => { S.time.value = m.time || ''; S.date.value = m.date || ''; S.battery.value = m.battery ?? 1; }));
onPda('pda.tasks', (m) => { S.tasks.value = { list: m.list || [], active: m.active || null, finished: Array.isArray(m.finished) ? m.finished : [] }; });
document.addEventListener('kit:visible', (e) => { S.visible.value = !!e.detail; if (!e.detail) kit.layers.closeTop('hidden'); });

// a text field has the keyboard: the keys of the PDA type letters instead of closing it (Lua checks this)
let typing = false;
const isField = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
const sayTyping = () => { const t = isField(document.activeElement); if (t !== typing) { typing = t; send('pda.typing', { on: t }); } };
document.addEventListener('focusin', sayTyping);
document.addEventListener('focusout', () => setTimeout(sayTyping, 0));

// a menu or a dialog of the kit is open: Esc is its (Lua keeps the key from the engine and says pda.escape)
let modal = false;
const sayModal = () => { const m = kit.layers.count() > 0; if (m !== modal) { modal = m; send('pda.modal', { on: m }); } };
new MutationObserver(() => queueMicrotask(sayModal)).observe(document.body, { childList: true, subtree: true });
onPda('pda.escape', () => { kit.layers.closeTop('escape'); setTimeout(sayModal, 0); });

// ---------------------------------------------------------------------------------------------------------- the frame
const pda = { kit, S, send, page, showTab: null, map: null, skin };
const root = h('div', { class: 'pda' });
document.body.append(root);

// pda_16.xml, in the coordinates of background_static (the frame picture): main (112,34) - background (-10,-34)
const MAIN_X = 10, MAIN_Y = 34; // main-relative -> frame-relative
root.append(
	line('ui_inGame2_pda_buttons_leftside', { class: 'pda-at', style: `left:${UX(34)};top:${U(57)};width:${UX(118)};height:${U(27)}` }),
	line('ui_inGame2_pda_buttons_rightside', { class: 'pda-at', style: `left:${UX(689)};top:${U(57)};width:${UX(96)};height:${U(27)}` }),
);
const caption = at(24 + MAIN_X, 23 + MAIN_Y, 108, 27, { class: 'pda-caption' });
const tabBar = at(132 + MAIN_X, 23 + MAIN_Y, 550, 27, { class: 'pda-tabs', 'data-tut': 'pda.tabs' });
const battery = at(703 + MAIN_X, 28 + MAIN_Y, 24, 15, { class: 'pda-battery', 'data-tip': '', 'data-tut': 'pda.battery' },
	h('div', { class: 'pda-pic', style: 'position:absolute;inset:0;background-image:url("/tex-region/ui_inGame2_pda_battery_bar_background.png")' }));
const batteryFill = h('div', { class: 'pda-battery-fill' });
battery.append(batteryFill);
const clock = at(754 + MAIN_X - 12, 37 + MAIN_Y - 13, 48, 27, { class: 'pda-clock', 'data-tut': 'pda.clock' });
const pages = h('div', { class: 'pda-page', style: 'pointer-events:none' }); // tab pages are frame-sized; children take the input
root.append(caption, tabBar, battery, clock, pages);

effect(() => { clock.textContent = S.time.value; clock.title = S.date.value; });
effect(() => {
	const b = Math.max(0, Math.min(1, S.battery.value));
	batteryFill.style.transform = `scaleX(${b / 1.1 + 0.001})`; // max="1.1" of battery_bar
	batteryFill.classList.toggle('low', b < 0.2);
	battery.dataset.tip = `${Math.round(b * 100)}%`;
});

// ---------------------------------------------------------------------------------------------------------- the tabs
// the tabs the page builds itself (the others open in the native PDA); addons: kit.hooks.add('pda.tabs', (tabs, pda) =>
// { tabs.push({ id: 'my_tab', label: 'Моё', create: (pda) => element }); }) - a tab of their own, or a new create for a
// tab of the game (replace)
const BUILT = {
	eptTasks: tasksTab,
	eptRanking: rankingTab,
	eptRelations: relationsTab,
	eptContacts: contactsTab,
	eptEncyclopedia: encyclopediaTab,
	eptRadio: radioTab,
	eptLogs: logsTab,
};
const made = new Map(); // id -> page element
let tabList = [];
let built = false;

function buildTabs() {
	const base = (S.tabs.peek().length ? S.tabs.peek() : [{ id: 'eptTasks', label: T('pda_btn_quests', L('Карта', 'Area map')), web: true }])
		.map((t) => ({ ...t, create: t.web && BUILT[t.id] ? BUILT[t.id] : null }));
	tabList = kit.hooks.run('pda.tabs', base, pda) || base;
	tabBar.replaceChildren();
	// the native tabs overlap (89 wide at a step of 78); more tabs than fit: narrower
	const n = tabList.length;
	const step = Math.min(78, (550 - 11) / Math.max(1, n));
	tabList.forEach((t, i) => {
		const b = btn('ui_inGame2_pda_button', {
			class: ['pda-tab', !t.create && 'pda-tab--native'].filter(Boolean).join(' '),
			style: `position:absolute;left:${UX(i * step)};width:${UX(step + 11)};height:100%`,
			'data-tab': t.id,
			'data-tut': `pda.tab.${t.id}`,
			onclick: () => showTab(t.id),
		}, t.label || t.id);
		tabBar.append(b);
	});
	markActive();
}

function markActive() {
	const cur = S.tab.peek();
	for (const b of tabBar.children) b.classList.toggle('on', b.dataset.tab === cur);
	const t = tabList.find((x) => x.id === cur);
	caption.textContent = t ? t.label : '';
}

function showTab(id, tell = true) {
	const t = tabList.find((x) => x.id === id) || tabList.find((x) => x.id === 'eptTasks');
	if (dbg) console.info(`pda: tab ${id} -> ${t ? t.id : 'none'} (${!t ? '-' : t.create ? 'web' : 'native'}${tell ? ', by the user' : ''})`);
	if (!t) { S.tab.value = id; return; }
	if (!t.create) {
		// not built here (a tab of a mod): the native PDA on it; choosing a tab of the page there brings the page back
		if (tell) send('pda.native', { tab: t.id });
		return;
	}
	const t0 = performance.now();
	S.tab.value = t.id;
	if (!made.has(t.id)) {
		let el;
		try { el = t.create(pda); } catch (e) { console.error('pda: tab', t.id, e); el = h('div', { class: 'pda-empty', text: String(e) }); }
		el.classList.add('pda-page');
		el.style.pointerEvents = 'auto';
		made.set(t.id, el);
		pages.append(el);
	}
	for (const [tid, el] of made) el.hidden = tid !== t.id;
	markActive();
	if (tell) { send('pda.tab', { id: t.id }); tut('pda.tab'); }
	document.dispatchEvent(new CustomEvent('pda:tab', { detail: t.id }));
	pda.lastTabMs = performance.now() - t0;
}
pda.showTab = (id) => showTab(id);
pda.tabIds = () => tabList.map((t) => t.id);

// keys of the PDA itself (the game keys come through Lua): Tab/Shift+Tab is focus; 1..9 with Ctrl - tabs
document.addEventListener('keydown', (e) => {
	if (e.ctrlKey && e.key >= '1' && e.key <= '9') {
		const t = tabList[+e.key - 1];
		if (t) { showTab(t.id); e.preventDefault(); }
	}
});

// slots for widgets of addons: the header row, over the whole frame
root.append(kit.slot('pda.header'), kit.slot('pda.overlay'));

window.pda = pda; // DevTools; addons get it as the ctx of the pda.* hooks
send('pda.hello');
// the tabs are built when the strings of the game are here (the first state), at most a little later
await Promise.race([stateCame, new Promise((r) => setTimeout(r, 1500))]);
built = true;
effect(() => { S.tabs.value; buildTabs(); const cur = S.tab.peek(); if (!made.has(cur)) showTab(cur, false); });

// the page tests of tools\tests\webui_pda (a browser only, never in the game)
if (!inGame) {
	const st = new URLSearchParams(location.search).get('selftest');
	if (st && st.startsWith('/__test/')) import(st).then((m) => m.run(pda));
}
