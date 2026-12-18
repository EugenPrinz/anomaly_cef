// The manager of the webui addons: turn addons off / on, set the dangerous permissions of each (ask / on / off).
// A page of the GAME (not under addons/): webui_kit_addons.script answers only this view and only a page of the game.
// It loads no addon modules (they would run here with the rights of the game) and no addon themes (see the html).
import kit, { ui, h, signal, computed, effect, toast, confirm } from '../js/kit.js';

await kit.boot({ page: 'kit.addons', addons: false });

const PERM_DOC = {
	'inventory.write': 'использовать, выбросить, переложить, надеть предметы',
	'money.write': 'давать и забирать деньги',
	'actor.write': 'менять здоровье, выносливость, радиацию',
	spawn: 'создавать предметы в инвентаре',
	'world.write': 'менять мир: время суток',
	network: 'связь с сайтами из своего списка',
	'ui.notify': 'сообщения и новости КПК',
	'ui.window': 'открывать свои окна',
	storage: 'своё хранилище в сохранении',
	'screen.fx': 'эффекты экрана: двоение, шум, размытие, цвет',
	'camera.fx': 'анимации и тряска камеры',
	'sound.play': 'звуки игры',
	'relations.write': 'менять отношение NPC к вам',
	'addons.manage': 'список аддонов, включение, права',
	'addons.host': 'принимать модули и дополнения других аддонов',
	'ui.windows': 'открывать и закрывать любые окна игры',
	'tasks.write': 'задания: закрепить, выбрать активное',
	'map.write': 'свои метки на карте',
	'map.actions': 'действия модов в меню точки на карте',
	'options.write': 'настройки игры',
	'saves.write': 'сохранить, загрузить, удалить сохранение',
	'game.control': 'новая игра, выход',
};
// Lua sends an empty list as {}: lists are arrays here
const arr = (v) => (Array.isArray(v) ? v : []);
const STATE_LABEL = { ask: 'Спрашивать', on: 'Разрешено', off: 'Запрещено' };

const data = signal(null);      // the answer of addons.list
const pending = new Map();      // folder -> bool: switched here, sent all at once by "Apply" (one reload of the engine)
const dirty = signal(false);    // something waits for "Apply"
const q = signal('');

const call = (type, args = {}) => kit.bridge.rpc({ type, ...args }, { what: type, timeout: 4000 });
async function load() {
	try { data.value = await call('addons.list'); }
	catch (e) { data.value = { addons: [], conflicts: [], error: e.message }; }
}
kit.bridge.on('addons.changed', () => load());

function chips(a) {
	const out = [];
	const chip = (label, list) => list.length && out.push(h('span', { class: 'am-chip', title: list.join(', ') }, `${label}: `, h('b', { text: String(list.length) })));
	chip('окна', arr(a.windows));
	chip('HUD', arr(a.hud));
	chip('дополнения окон', arr(a.extends));
	if (a.module) out.push(h('span', { class: 'am-chip', title: arr(a.pages).join(', ') || 'все страницы' }, 'модуль страниц'));
	if (a.theme) out.push(h('span', { class: 'am-chip' }, 'тема'));
	if (!out.length) out.push(h('span', { class: 'am-chip' }, 'ничего не объявлено'));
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
		try { const r = await call('addons.perm', { folder: a.folder, perm: p.name, state: st }); if (r?.state) state.value = r.state; tut('addons.perm'); }
		catch (e) { state.value = was; toast({ kind: 'bad', title: p.name, text: e.message }); }
	};
	const seg = h('div', { class: 'am-seg', role: 'radiogroup', 'aria-label': p.name },
		...(p.toggled ? ['on', 'off'] : ['ask', 'on', 'off']).map((st) => ui.button({ label: STATE_LABEL[st], size: 'sm', disabled: !canPerm,
			active: computed(() => state.value === st), onClick: () => set(st) })));
	return h('div', { class: 'am-perm' },
		h('span', { class: 'am-perm__name', text: p.name }),
		h('span', { class: 'am-perm__doc', text: PERM_DOC[p.name] || '' }),
		seg);
}

function card(a, info) {
	const enabled = signal(pending.has(a.folder) ? pending.get(a.folder) : a.enabled);
	const cardEl = h('div', { class: ['kit-panel', 'am-card'] });
	effect(() => cardEl.classList.toggle('am-card--off', !enabled.value));
	const toggle = ui.toggle({ label: computed(() => (enabled.value ? 'Включён' : 'Выключен')), checked: enabled, disabled: !info.can_toggle,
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
			a.builtin && h('span', { class: 'am-badge', title: 'Часть WebUI: можно выключить, удалить нельзя', text: 'встроенный' }),
			a.version && h('span', { class: 'am-meta', text: `v${a.version}` }),
			a.author && h('span', { class: 'am-meta', text: a.author }),
			h('span', { class: 'am-folder', text: `addons\\${a.folder}` })),
		a.settings ? h('div', { class: 'am-row' }, toggle, h('span', { class: 'kit-grow' }),
			ui.button({ label: 'Настроить', size: 'sm', disabled: computed(() => !enabled.value || pending.has(a.folder)),
				tip: 'Настройки аддона', onClick: () => call('addons.settings', { folder: a.folder }).catch((e) => toast({ kind: 'bad', title: a.name, text: e.message })) })) : toggle,
		a.builtin && h('div', { class: 'am-note-off', hidden: computed(() => enabled.value), text: 'Выключен: откроется родное окно игры.' }),
		a.description && h('div', { class: 'am-desc' }, kit.gameText(a.description)),
		h('div', { class: 'am-what' }, ...chips(a), other.length > 0 && h('span', { class: 'am-chip', title: other.join(', ') }, 'права: ', h('b', { text: other.join(', ') })),
			own.length > 0 && h('span', { class: ['am-chip', 'am-chip--builtin'], title: own.map((p) => `${p} — ${PERM_DOC[p] || ''}`).join('\n') }, 'права встроенного: ', h('b', { text: own.join(', ') }))),
		a.error && h('div', { class: 'am-error', text: `Ошибка: ${a.error}` }),
		...arr(a.conflicts).map((c) => h('div', { class: 'am-warn', text: `Конфликт: ${c}` })),
		danger.length > 0 && h('div', { class: 'am-perms' },
			h('div', { class: 'kit-section-title', text: 'Опасные права' }),
			...danger.map((p) => permRow(a, p, info.can_perm))),
		toggled.length > 0 && h('div', { class: 'am-perms' },
			h('div', { class: 'kit-section-title', text: 'Эффекты' }),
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
		: [h('div', { class: 'am-empty', text: info.error ? `Нет ответа игры: ${info.error}` : (arr(info.addons).length ? 'Ничего не найдено' : 'Аддонов нет: папка gamedata\\webui\\addons\\ пуста') })]));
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
	if (!info.can_toggle) return 'Движок пока не умеет выключать аддоны: переключатели только показывают состояние.';
	return dirty.value ? 'Включение и выключение — после «Применить»: игра перечитает аддоны и перезагрузит страницы. Права меняются сразу.' : 'Права меняются сразу.';
});

async function apply() {
	const name = (f) => arr(data.value?.addons).find((a) => a.folder === f)?.name || f;
	const lines = [...pending].map(([f, on]) => `${on ? 'включить' : 'выключить'} «${name(f)}»`).join(', ');
	const list = lines.charAt(0).toUpperCase() + lines.slice(1);
	if (!(await confirm(`${list}. Игра перечитает аддоны и перезагрузит все страницы WebUI.`, { title: 'Применить', ok: 'Применить' }))) return;
	try {
		await call('addons.apply', { enabled: Object.fromEntries(pending) });
		pending.clear();
		dirty.value = false;
		tut('addons.apply');
		toast({ kind: 'good', text: 'Применяется…' }); // the engine reloads the pages (this one too) at its next update
		if (!kit.bridge.inGame) load();
	} catch (e) { toast({ kind: 'bad', title: 'Применить', text: e.message }); }
}

const applyBtn = ui.button({ label: 'Применить', variant: 'primary', disabled: computed(() => !dirty.value), onClick: apply });
applyBtn.dataset.tut = 'addons.apply';
const win = ui.window({
	title: 'Аддоны WebUI', sub: computed(() => (data.value ? `${arr(data.value.addons).length} шт.` : '')), class: 'am-win',
	body: h('div', { class: 'am-body' },
		h('div', { class: 'am-top' },
			ui.input({ value: q, placeholder: 'Найти аддон…', prefix: '⌕' }),
			h('span', { class: 'am-note', text: note })),
		list),
	footer: [
		h('span', { class: 'am-pending', text: computed(() => (dirty.value ? 'Есть изменения' : '')) }),
		h('span', { class: 'kit-grow' }),
		ui.button({ label: 'Обучение', variant: 'ghost', tip: 'Все уроки и «показать всё заново»', onClick: () => kit.tutorial?.help({ all: true }) }),
		ui.button({ label: 'Обновить', onClick: load }),
		applyBtn,
	],
	onClose: () => { kit.bridge.send({ type: 'addons.close' }); return false; },
});
document.body.append(win);
const closeBtn = win.querySelector('.kit-close');
if (closeBtn) closeBtn.dataset.tut = 'addons.close';
load();
