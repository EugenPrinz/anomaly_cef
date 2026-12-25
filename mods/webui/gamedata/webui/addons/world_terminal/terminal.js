// world_terminal: the page on the screen of a terminal in the world (scripts/webui_world_terminal.script feeds it).
//
// From Lua:  wt.board {base, level, time, contracts[], news[], factions[], player}   the data
//            wt.mode  {mode: idle|look|mouse}                                         who works at it and how
//            wt.ptr   {x, y, inside}    look mode: the crosshair on the screen, page pixels
//            wt.click {x, y}            look mode: the left button
//            wt.wheel {x, y, d}         look mode: the wheel (d: +1 down, -1 up)
//            wt.time  {time}            the game clock
//            wt.near  {on}              the crosshair is on the screen within reach: show the prompt
// To Lua:    wt.ready (loaded), wt.refresh, wt.exit (the Exit button)
// In mouse mode (the engine maps the real cursor onto the screen) the page gets real mouse events: the same handlers.
// No animation runs here: a terminal nobody uses costs nothing (the browser paints only when the DOM changes).

import { tx, lang } from '/kit/js/lang.js';

if (lang === 'en') for (const el of document.querySelectorAll('[data-en]')) el.textContent = el.dataset.en; // the words of terminal.html
const $ = (s) => document.querySelector(s);
const screen = $('#screen');
const main = $('#main');
const cursor = $('#cursor');

function h(tag, props, ...kids) {
	const el = document.createElement(tag);
	for (const [k, v] of Object.entries(props || {})) {
		if (k === 'class') el.className = v;
		else if (k === 'text') el.textContent = v;
		else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
		else if (k === 'style') el.style.cssText = v;
		else el.setAttribute(k, v);
	}
	for (const c of kids.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
	return el;
}

const send = (m) => window.webui && window.webui.send(m);

const state = { tab: 'jobs', board: null, sel: null, mode: 'idle' };

// ------------------------------------------------------------------------------------------------- the views
function renderJobs(b) {
	const list = b.contracts || [];
	if (!list.length) {
		return h('div', { class: 'empty' }, tx('Контрактов нет. Загляните позже или поговорите с людьми на базе.', 'No contracts. Come back later or talk to the people of the base.'));
	}
	if (!state.sel || !list.find((c) => c.id === state.sel)) state.sel = list[0].id;
	const cur = list.find((c) => c.id === state.sel);
	const cards = list.map((c) => h('div', { class: 'card' + (c.id === state.sel ? ' sel' : ''), 'data-hit': '1',
		onclick: () => { state.sel = c.id; render(); } },
		h('div', { class: 't' }, c.title),
		h('div', { class: 's' }, h('span', {}, c.giver),
			c.taken ? h('span', { class: 'tag taken' }, tx('У ВАС', 'YOURS')) : null,
			c.story ? h('span', { class: 'tag story' }, tx('СЮЖЕТ', 'STORY')) : null)));
	return [
		h('div', { class: 'col jobs' }, h('div', { class: 'list' }, cards)),
		h('div', { class: 'detail list' },
			h('h2', {}, cur.title),
			h('div', { class: 'who' }, tx('Заказчик: ', 'Client: ') + cur.giver),
			cur.descr ? h('p', {}, cur.descr) : null,
			cur.about && cur.about !== cur.descr ? h('p', {}, cur.about) : null,
			h('p', { class: 'note' }, cur.taken
				? tx('Контракт у вас. Отчитайтесь заказчику, когда закончите.', 'The contract is yours. Report to the client when you are done.')
				: tx('Чтобы взять контракт, поговорите с заказчиком: условия обсуждаются лично.', 'To take the contract, talk to the client: the terms are discussed in person.'))),
	];
}

function renderNews(b) {
	const list = b.news || [];
	if (!list.length) return h('div', { class: 'empty' }, tx('Лента пуста: новости приходят по КПК, терминал их собирает.', 'The feed is empty: news comes by PDA and the terminal collects it.'));
	return h('div', { class: 'col news' }, h('div', { class: 'list' }, list.map((n) => h('div', { class: 'item' },
		h('div', { class: 'cap' }, n.time || n.at ? h('span', { class: 'tm' }, n.time || n.at) : null, n.caption || ''),
		h('div', { class: 'txt' }, n.text || '')))));
}

function renderFactions(b) {
	const list = b.factions || [];
	const rows = list.map((f) => {
		const v = Math.max(-2000, Math.min(2000, f.rel || 0));
		const w = Math.abs(v) / 2000 * 50;
		const bar = h('div', { class: 'bar' }, h('div', { class: 'mid' }),
			h('div', { class: 'v' + (v < 0 ? ' neg' : ''), style: v < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%` }));
		const st = { friend: tx('друзья', 'friends'), enemy: tx('враги', 'enemies'), neutral: tx('нейтрально', 'neutral') }[f.state] || '';
		return h('div', { class: 'frow' }, h('div', { class: 'n' + (f.host ? ' host' : '') + (f.mine ? ' mine' : '') }, f.name),
			bar, h('div', { class: 'st ' + f.state }, st));
	});
	return h('div', { class: 'col factions' }, h('div', { class: 'list' },
		h('div', { class: 'empty', style: 'padding:0 0 8px' }, tx('◆ — хозяева базы. Отношение к вам: шкала от вражды до дружбы.', '◆ marks the hosts of the base. Their attitude to you: from hostility to friendship.')),
		rows));
}

function render() {
	const b = state.board;
	main.replaceChildren();
	if (!b) { main.append(h('div', { class: 'empty' }, tx('Соединение…', 'Connecting…'))); return; }
	const r = state.tab === 'news' ? renderNews(b) : state.tab === 'factions' ? renderFactions(b) : renderJobs(b);
	main.append(...[r].flat());
	for (const t of document.querySelectorAll('#tabs [data-tab]')) t.classList.toggle('on', t.dataset.tab === state.tab);
	if (last) hover(last.x, last.y);
}

function renderHeader() {
	const b = state.board;
	if (!b) return;
	$('#base').textContent = b.base + (b.faction_name ? ' · ' + b.faction_name : '');
	$('#clock').textContent = b.time || '--:--';
}

function renderHint() {
	$('#hint').replaceChildren(
		h('span', { class: 'use' }, tx('Подойдите к терминалу и нажмите ', 'Come up to the terminal and press '), h('span', { class: 'k' }, tx('«Использовать»', '"Use"'))),
		h('span', { class: 'look' }, h('span', { class: 'k' }, tx('Прицел', 'Crosshair')), tx(' — указатель · ', ': pointer · '), h('span', { class: 'k' }, tx('ЛКМ', 'LMB')),
			tx(' — выбрать · ', ': choose · '), h('span', { class: 'k' }, tx('колесо', 'wheel')), tx(' — листать · ', ': scroll · '), h('span', { class: 'k' }, tx('Использовать / Esc', 'Use / Esc')),
			tx(' или шаг назад — выйти', ' or a step back: leave')),
		h('span', { class: 'ms' }, h('span', { class: 'k' }, tx('Мышь', 'Mouse')), tx(' — на экране · ', ' is on the screen · '), h('span', { class: 'k' }, 'Esc'), tx(' — выйти', ': leave')),
	);
}

for (const t of document.querySelectorAll('#tabs [data-tab]')) {
	t.addEventListener('click', () => { state.tab = t.dataset.tab; render(); });
}
$('#tabs [data-act=exit]').addEventListener('click', () => send({ type: 'wt.exit' }));

// --------------------------------------------------------------------------------------------- the pointer
let last = null;
let hovered = null;

function target(x, y) {
	const el = document.elementFromPoint(x, y);
	return el && el.closest('button, [data-hit]');
}

function hover(x, y) {
	const t = target(x, y);
	if (t === hovered) return;
	if (hovered) hovered.classList.remove('hover');
	hovered = t;
	if (t) t.classList.add('hover');
}

function pointer(x, y, inside) {
	if (!inside) {
		cursor.style.display = 'none';
		last = null;
		if (hovered) { hovered.classList.remove('hover'); hovered = null; }
		return;
	}
	last = { x, y };
	cursor.style.display = state.mode === 'mouse' ? 'none' : 'block';
	cursor.style.transform = `translate(${x}px, ${y}px)`;
	hover(x, y);
}

function click(x, y) {
	const t = target(x, y);
	if (!t) return;
	t.classList.add('press');
	setTimeout(() => t.classList.remove('press'), 120);
	t.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
}

function scrollable(el) {
	for (; el && el !== document.body; el = el.parentElement) {
		const s = getComputedStyle(el);
		if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) return el;
	}
	return null;
}

function wheel(x, y, d) {
	const el = scrollable(document.elementFromPoint(x, y));
	if (el) el.scrollTop += d * 90;
	hover(x, y);
}

// mouse mode: the real cursor (the engine sends the events in page pixels)
// (the game cursor is drawn over the screen point by the engine: the page only shows the hover, no cursor of its own)
document.addEventListener('mousemove', (e) => { if (state.mode === 'mouse') pointer(e.clientX, e.clientY, true); });
document.addEventListener('mouseleave', () => { if (state.mode === 'mouse') pointer(0, 0, false); });

// --------------------------------------------------------------------------------------------------- Lua
function setMode(mode) {
	state.mode = mode;
	screen.classList.remove('idle', 'look', 'mouse');
	screen.classList.add(mode);
	if (mode === 'idle') pointer(0, 0, false);
}

function onMessage(m) {
	if (!m || typeof m !== 'object') return;
	switch (m.type) {
	case 'wt.board': state.board = m; renderHeader(); render(); break;
	case 'wt.mode': setMode(m.mode || 'idle'); break;
	case 'wt.ptr': pointer(m.x, m.y, !!m.inside); break;
	case 'wt.click': click(m.x, m.y); break;
	case 'wt.wheel': wheel(m.x, m.y, m.d || 1); break;
	case 'wt.time': if (state.board) { state.board.time = m.time; renderHeader(); } break;
	case 'wt.near': screen.classList.toggle('near', !!m.on); break;
	default: break;
	}
}

renderHint();
render();

if (window.webui) {
	window.webui.on(onMessage);
	send({ type: 'wt.ready' });
} else {
	// a plain browser: made-up data, the mouse as in mouse mode; window.wtTest(msg) plays a message of Lua
	window.wtTest = onMessage;
	setMode('mouse');
	onMessage({
		type: 'wt.board', base: 'Бар «100 рентген»', faction_name: '«Долг»', time: '14:20',
		contracts: [
			{ id: 'a', title: 'Охота на кабанов', giver: 'Бармен', descr: 'Стая кабанов мешает ходить к Свалке. Перебейте их.', about: '' },
			{ id: 'b', title: 'Найти артефакт «Медуза»', giver: 'Бармен', taken: true, descr: 'Клиенту нужна «Медуза». Платим сверху.' },
			{ id: 'c', title: 'Зачистка блокпоста', giver: 'Генерал Петренко', story: true, descr: 'Бандиты заняли блокпост у Дикой территории.' },
		],
		news: [{ time: '14:02', caption: 'Сталкер Вася', text: 'На Свалке опять стреляют.' }],
		factions: [
			{ id: 'dolg', name: '«Долг»', rel: 600, state: 'neutral', host: true },
			{ id: 'freedom', name: '«Свобода»', rel: -1200, state: 'enemy' },
			{ id: 'stalker', name: 'Одиночки', rel: 1400, state: 'friend', mine: true },
		],
	});
}
