// The manager of the webui addons: turn addons off / on, set the dangerous permissions of each (ask / on / off).
// A page of the GAME (not under addons/): webui_kit_addons.script answers only this view and only a page of the game.
// It loads no addon modules (they would run here with the rights of the game) and no addon themes (see the html).
import { tx } from '/kit/js/lang.js';
import kit, { ui, h, signal, computed, effect, toast, confirm } from '../js/kit.js';

await kit.boot({ page: 'kit.addons', addons: false });

const PERM_DOC = {
	'inventory.write': tx('использовать, выбросить, переложить, надеть предметы', 'use, drop, move and equip items'),
	'money.write': tx('давать и забирать деньги', 'give and take money'),
	'actor.write': tx('менять здоровье, выносливость, радиацию', 'change health, stamina and radiation'),
	spawn: tx('создавать предметы в инвентаре', 'create items in the inventory'),
	'world.write': tx('менять мир: время суток', 'change the world: the time of day'),
	network: tx('связь с сайтами из своего списка', 'reach the sites of its own list'),
	'ui.notify': tx('сообщения и новости КПК', 'messages and PDA news'),
	'ui.window': tx('открывать свои окна', 'open its own windows'),
	storage: tx('своё хранилище в сохранении', 'its own storage in the save'),
	'screen.fx': tx('эффекты экрана: двоение, шум, размытие, цвет', 'screen effects: double vision, noise, blur, color'),
	'camera.fx': tx('анимации и тряска камеры', 'camera animations and shake'),
	'sound.play': tx('звуки игры', 'sounds of the game'),
	'relations.write': tx('менять отношение NPC к вам', 'change how NPCs treat you'),
	'addons.manage': tx('список аддонов, включение, права', 'the list of addons, switching them, their rights'),
	'addons.host': tx('принимать модули и дополнения других аддонов', 'take modules and extensions of other addons'),
	'ui.windows': tx('открывать и закрывать любые окна игры', 'open and close any window of the game'),
	'tasks.write': tx('задания: закрепить, выбрать активное', 'tasks: pin them, choose the active one'),
	'map.write': tx('свои метки на карте', 'its own marks on the map'),
	'map.actions': tx('действия модов в меню точки на карте', 'actions of mods in the menu of a map point'),
	'options.write': tx('настройки игры', 'the options of the game'),
	'saves.write': tx('сохранить, загрузить, удалить сохранение', 'save, load and delete saves'),
	'game.control': tx('новая игра, выход', 'new game, quit'),
};
// Lua sends an empty list as {}: lists are arrays here
const arr = (v) => (Array.isArray(v) ? v : []);
const STATE_LABEL = { ask: tx('Спрашивать', 'Ask'), on: tx('Разрешено', 'Allowed'), off: tx('Запрещено', 'Denied') };

const data = signal(null);      // the answer of addons.list
const pending = new Map();      // folder -> bool: switched here, sent all at once by "Apply" (one reload of the engine)
const dirty = signal(false);    // something waits for "Apply"
const q = signal('');

const call = (type, args = {}, timeout = 4000) => kit.bridge.rpc({ type, ...args }, { what: type, timeout });
async function load() {
	try { data.value = await call('addons.list'); }
	catch (e) { data.value = { addons: [], conflicts: [], error: e.message }; }
}
kit.bridge.on('addons.changed', () => load());

function chips(a) {
	const out = [];
	const chip = (label, list) => list.length && out.push(h('span', { class: 'am-chip', title: list.join(', ') }, `${label}: `, h('b', { text: String(list.length) })));
	chip(tx('окна', 'windows'), arr(a.windows));
	chip('HUD', arr(a.hud));
	chip(tx('дополнения окон', 'window extensions'), arr(a.extends));
	if (a.module) out.push(h('span', { class: 'am-chip', title: arr(a.pages).join(', ') || tx('все страницы', 'all pages') }, tx('модуль страниц', 'page module')));
	if (a.theme) out.push(h('span', { class: 'am-chip' }, tx('тема', 'theme')));
	if (!out.length) out.push(h('span', { class: 'am-chip' }, tx('ничего не объявлено', 'nothing declared')));
	return out;
}

// the lessons (kit/js/tutorial.js): anchors data-tut="addons.*" and the events the steps wait for
const tut = (what) => document.dispatchEvent(new CustomEvent('kit:tut', { detail: what }));

function permRow(a, p, canPerm) {
	const state = signal(p.state);
	const set = async (st) => {
		if (st === state.peek()) return;
		const was = state.peek();
		state.value = st; // at once; back on an error
		try { const r = await call('addons.perm', { folder: a.folder, perm: p.name, state: st }, p.name === 'network' ? 600000 : 4000); // (the network: the question of the game first)
			 if (r?.state) state.value = r.state; tut('addons.perm'); }
		catch (e) { state.value = was; toast({ kind: 'bad', title: p.name, text: e.message }); }
	};
	const seg = h('div', { class: 'am-seg', role: 'radiogroup', 'aria-label': p.name },
		...(p.toggled ? ['on', 'off'] : ['ask', 'on', 'off']).map((st) => ui.button({ label: STATE_LABEL[st], size: 'sm', disabled: !canPerm,
			active: computed(() => state.value === st), onClick: () => set(st) })));
	return h('div', { class: 'am-perm' },
		h('span', { class: 'am-perm__name', text: p.name }),
		h('span', { class: 'am-perm__doc', text: p.name === 'network' ? tx(`сайты: ${[...arr(a.hosts), ...arr(a.embeds).map((e) => (e === 'youtube' ? 'плеер YouTube' : e)), ...arr(a.sites).map((s) => ({ youtube: 'YouTube', google: 'поиск Google' })[s] || s)].join(', ') || 'не указаны'}`, `sites: ${[...arr(a.hosts), ...arr(a.embeds).map((e) => (e === 'youtube' ? 'YouTube player' : e)), ...arr(a.sites).map((s) => ({ youtube: 'YouTube', google: 'Google search' })[s] || s)].join(', ') || 'none given'}`) : PERM_DOC[p.name] || '' }),
		seg);
}

function card(a, info) {
	const enabled = signal(pending.has(a.folder) ? pending.get(a.folder) : a.enabled);
	const cardEl = h('div', { class: ['kit-panel', 'am-card'] });
	effect(() => cardEl.classList.toggle('am-card--off', !enabled.value));
	const toggle = ui.toggle({ label: computed(() => (enabled.value ? tx('Включён', 'On') : tx('Выключен', 'Off'))), checked: enabled, disabled: !info.can_toggle,
		onChange: (on) => {
			// kept here till "Apply": every switch would otherwise reload every page of the game
			if (on === a.enabled) pending.delete(a.folder); else pending.set(a.folder, on);
			dirty.value = pending.size > 0;
			tut('addons.toggle');
		} });
	const danger = arr(a.permissions).filter((p) => p.dangerous && !p.builtin);
	toggle.dataset.tutToggle = '';
	const toggled = arr(a.permissions).filter((p) => p.toggled && !p.dangerous && !p.builtin);
	const other = arr(a.permissions).filter((p) => !p.dangerous && !p.toggled && !p.builtin).map((p) => p.name);
	// the permissions of the built-in addons: given with the addon, the player does not decide them
	const own = arr(a.permissions).filter((p) => p.builtin).map((p) => p.name);
	// (native append would print false / '' of the conditional parts as text)
	cardEl.append(...[
		h('div', { class: 'am-head' },
			h('span', { class: 'am-name', text: a.name }),
			a.builtin && h('span', { class: 'am-badge', title: tx('Часть WebUI: можно выключить, удалить нельзя', 'A part of WebUI: it can be switched off, not removed'), text: tx('встроенный', 'built-in') }),
			a.version && h('span', { class: 'am-meta', text: `v${a.version}` }),
			a.author && h('span', { class: 'am-meta', text: a.author }),
			h('span', { class: 'am-folder', text: `addons\\${a.folder}` })),
		a.settings ? h('div', { class: 'am-row' }, toggle, h('span', { class: 'kit-grow' }),
			ui.button({ label: a.settings === 'lua:open' ? tx('Открыть', 'Open') : tx('Настроить', 'Settings'), size: 'sm', disabled: computed(() => !enabled.value || pending.has(a.folder)),
				tip: tx('Настройки аддона', 'The settings of the addon'), onClick: () => call('addons.settings', { folder: a.folder }).catch((e) => toast(/E_NO_LEVEL/.test(e.message) ? { kind: 'info', title: a.name, text: tx('Это открывается в игре: сначала загрузите сохранение.', 'This opens in the game: load a save first.') } : { kind: 'bad', title: a.name, text: e.message })) })) : toggle,
		a.builtin && h('div', { class: 'am-note-off', hidden: computed(() => enabled.value), text: tx('Выключен: откроется родное окно игры.', 'Off: the native window of the game opens instead.') }),
		a.description && h('div', { class: 'am-desc' }, kit.gameText(a.description)),
		h('div', { class: 'am-what' }, ...chips(a), other.length > 0 && h('span', { class: 'am-chip', title: other.join(', ') }, tx('права: ', 'rights: '), h('b', { text: other.join(', ') })),
			own.length > 0 && h('span', { class: ['am-chip', 'am-chip--builtin'], title: own.map((p) => `${p} — ${PERM_DOC[p] || ''}`).join('\n') }, tx('права встроенного: ', 'built-in rights: '), h('b', { text: own.join(', ') }))),
		a.error && h('div', { class: 'am-error', text: tx(`Ошибка: ${a.error}`, `Error: ${a.error}`) }),
		...arr(a.conflicts).map((c) => h('div', { class: 'am-warn', text: tx(`Конфликт: ${c}`, `Conflict: ${c}`) })),
		danger.length > 0 && h('div', { class: 'am-perms' },
			h('div', { class: 'kit-section-title', text: tx('Опасные права', 'Dangerous rights') }),
			...danger.map((p) => permRow(a, p, info.can_perm))),
		toggled.length > 0 && h('div', { class: 'am-perms' },
			h('div', { class: 'kit-section-title', text: tx('Эффекты', 'Effects') }),
			...toggled.map((p) => permRow(a, p, info.can_perm))),
	].filter((x) => x instanceof Node));
	return cardEl;
}

const list = h('div', { class: 'am-list' });
effect(() => {
	const info = data.value;
	const s = q.value.trim().toLowerCase();
	if (!info) { list.replaceChildren(h('div', { class: 'am-empty' }, ui.spinner())); return; }
	const shown = arr(info.addons).filter((a) => !s || `${a.name} ${a.folder} ${a.author}`.toLowerCase().includes(s));
	list.replaceChildren(...(shown.length ? shown.map((a) => card(a, info))
		: [h('div', { class: 'am-empty', text: info.error ? tx(`Нет ответа игры: ${info.error}`, `The game does not answer: ${info.error}`) : (arr(info.addons).length ? tx('Ничего не найдено', 'Nothing found') : tx('Аддонов нет: папка gamedata\\webui\\addons\\ пуста', 'No addons: the folder gamedata\\webui\\addons\\ is empty')) })]));
	// anchors of the lessons: the first row, its switch, the permission controls of the first row that has any
	const first = list.querySelector('.am-card');
	if (first) {
		first.dataset.tut = 'addons.item';
		const sw = first.querySelector('[data-tut-toggle]');
		if (sw) sw.dataset.tut = 'addons.toggle';
	}
	const perms = list.querySelector('.am-perms');
	if (perms) perms.dataset.tut = 'addons.perms';
});
list.dataset.tut = 'addons.list';

const note = computed(() => {
	const info = data.value;
	if (!info) return '';
	if (!info.can_toggle) return tx('Движок пока не умеет выключать аддоны: переключатели только показывают состояние.', 'The engine cannot switch addons off yet: the switches only show the state.');
	return dirty.value ? tx('Включение и выключение — после «Применить»: игра перечитает аддоны и перезагрузит страницы. Права меняются сразу.', 'Switching on and off works after "Apply": the game reads the addons again and reloads the pages. Rights change at once.') : tx('Права меняются сразу.', 'Rights change at once.');
});

async function apply() {
	const name = (f) => arr(data.value?.addons).find((a) => a.folder === f)?.name || f;
	const lines = [...pending].map(([f, on]) => tx(`${on ? 'включить' : 'выключить'} «${name(f)}»`, `${on ? 'switch on' : 'switch off'} "${name(f)}"`)).join(', ');
	const list = lines.charAt(0).toUpperCase() + lines.slice(1);
	if (!(await confirm(tx(`${list}. Игра перечитает аддоны и перезагрузит все страницы WebUI.`, `${list}. The game will read the addons again and reload all WebUI pages.`), { title: tx('Применить', 'Apply'), ok: tx('Применить', 'Apply') }))) return;
	try {
		await call('addons.apply', { enabled: Object.fromEntries(pending) });
		pending.clear();
		dirty.value = false;
		tut('addons.apply');
		toast({ kind: 'good', text: tx('Применяется…', 'Applying…') }); // the engine reloads the pages (this one too) at its next update
		if (!kit.bridge.inGame) load();
	} catch (e) { toast({ kind: 'bad', title: tx('Применить', 'Apply'), text: e.message }); }
}

const applyBtn = ui.button({ label: tx('Применить', 'Apply'), variant: 'primary', disabled: computed(() => !dirty.value), onClick: apply });
applyBtn.dataset.tut = 'addons.apply';
const win = ui.window({
	title: tx('Аддоны WebUI', 'WebUI addons'), sub: computed(() => (data.value ? tx(`${arr(data.value.addons).length} шт.`, `${arr(data.value.addons).length} in total`) : '')), class: 'am-win',
	body: h('div', { class: 'am-body' },
		h('div', { class: 'am-top' },
			ui.input({ value: q, placeholder: tx('Найти аддон…', 'Find an addon…'), prefix: '⌕' }),
			h('span', { class: 'am-note', text: note })),
		list),
	footer: [
		h('span', { class: 'am-pending', text: computed(() => (dirty.value ? tx('Есть изменения', 'There are changes') : '')) }),
		h('span', { class: 'kit-grow' }),
		ui.button({ label: tx('Обучение', 'Tutorial'), variant: 'ghost', tip: tx('Все уроки и «показать всё заново»', 'All lessons and "show everything again"'), onClick: () => kit.tutorial?.help({ all: true }) }),
		ui.button({ label: tx('Обновить', 'Refresh'), onClick: load }),
		applyBtn,
	],
	onClose: () => { kit.bridge.send({ type: 'addons.close' }); return false; },
});
// the window is seen once the list is in it (an empty frame flashed before), a slow answer: with its spinner
win.style.visibility = 'hidden';
const seen = () => { win.style.visibility = ''; };
setTimeout(seen, 400);
document.body.append(win);
const closeBtn = win.querySelector('.kit-close');
if (closeBtn) closeBtn.dataset.tut = 'addons.close';
load().finally(seen);
