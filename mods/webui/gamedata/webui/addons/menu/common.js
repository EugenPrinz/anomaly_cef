// webui menu: what the pages of the main menu, the options and the saves share - the texts (ru/en), the calls to
// Lua (scripts/webui_menu*.script), the background of the game's main menu, a pretend game for the browser preview.
import kit, { h, signal } from '/kit/js/kit.js';

const TEXTS = {
	ru: {
		quit_q: 'Выйти из игры в Windows?', quit_t: 'Выход', disconnect_q: 'Выйти в главное меню? Несохранённый прогресс будет потерян.',
		disconnect_t: 'Выход в меню', load_q: 'Загрузить сохранение? Несохранённый прогресс будет потерян.', load_t: 'Загрузка',
		yes: 'Да', no: 'Нет', ok: 'OK', cancel: 'Отмена', close: 'Закрыть', back: 'Назад',
		about: 'Об игре', originals: 'Оригинальные игры', native_ui: 'Старые интерфейсы',
		native_ui_q: 'Вернуться к старым интерфейсам игры? Новые можно включить снова: Настройки - WebUI.',
		load_title: 'Загрузить игру', save_title: 'Сохранить игру', search: 'Поиск по имени, уровню, персонажу',
		sort_date: 'Сначала новые', sort_old: 'Сначала старые', sort_name: 'По имени', sort_level: 'По уровню',
		all: 'Все', manual: 'Обычные', quick: 'Быстрые', auto: 'Авто', hard: 'Hardsave',
		load: 'Загрузить', save: 'Сохранить', del: 'Удалить', del_q: 'Удалить сохранение «{0}»? Это нельзя отменить.', del_t: 'Удаление',
		name: 'Имя сохранения', overwrite_q: 'Сохранение «{0}» уже есть. Перезаписать?', overwrite_t: 'Перезапись',
		illegal: 'В имени нельзя: / \\ . % ? * : | " < >', empty_name: 'Введите имя сохранения',
		level: 'Уровень', game_time: 'Время в игре', health: 'Здоровье', date: 'Сохранено', character: 'Персонаж', kind: 'Тип',
		invalid: 'Сохранение повреждено или от другой версии игры', no_saves: 'Сохранений нет', nothing_found: 'Ничего не найдено',
		quick_info: 'Быстрое сохранение: {0}  ·  быстрая загрузка: {1}', saved: 'Игра сохранена', refused: 'Сейчас сохраняться нельзя',
		count: '{0} из {1}', reading: 'чтение…', hint_load: 'Enter - загрузить  ·  Del - удалить  ·  Esc - назад',
		hint_save: 'Enter - сохранить  ·  Del - удалить  ·  Esc - назад',
		options: 'Настройки', apply: 'Применить', reset: 'Сбросить', defaults: 'По умолчанию', preset: 'Набор',
		pending: 'Изменений: {0}', discard_q: 'Отменить несохранённые изменения?', discard_t: 'Настройки',
		restart_q: 'Часть изменений заработает после перезапуска игры.', restart_t: 'Нужен перезапуск',
		vid_restart: 'Видео перезапускается…', applied: 'Настройки применены', native_only: 'Только в старом окне настроек',
		press_key: 'Нажмите клавишу или кнопку мыши… (Esc - отмена)', key_none: '—', primary: 'Основная', secondary: 'Дополнительная',
		key_clear: 'Убрать', conflict: 'Эта клавиша уже у: {0}', keys_default_q: 'Вернуть все клавиши по умолчанию?',
		restart_mark: 'нужен перезапуск игры', vid_mark: 'перезапуск видео', error: 'Ошибка: {0}', loading: 'Загрузка…',
		search_opt: 'Поиск настройки',
	},
	en: {
		quit_q: 'Quit to Windows?', quit_t: 'Quit', disconnect_q: 'Quit to the main menu? Unsaved progress will be lost.',
		disconnect_t: 'Quit to menu', load_q: 'Load the save? Unsaved progress will be lost.', load_t: 'Load',
		yes: 'Yes', no: 'No', ok: 'OK', cancel: 'Cancel', close: 'Close', back: 'Back',
		about: 'About', originals: 'Original games', native_ui: 'Old interfaces',
		native_ui_q: 'Go back to the old interfaces of the game? You can turn the new ones on again: Options - WebUI.',
		load_title: 'Load game', save_title: 'Save game', search: 'Search by name, level, character',
		sort_date: 'Newest first', sort_old: 'Oldest first', sort_name: 'By name', sort_level: 'By level',
		all: 'All', manual: 'Manual', quick: 'Quick', auto: 'Auto', hard: 'Hardsave',
		load: 'Load', save: 'Save', del: 'Delete', del_q: 'Delete the save "{0}"? This cannot be undone.', del_t: 'Delete',
		name: 'Save name', overwrite_q: 'The save "{0}" exists. Overwrite it?', overwrite_t: 'Overwrite',
		illegal: 'A name may not have: / \\ . % ? * : | " < >', empty_name: 'Type a name for the save',
		level: 'Level', game_time: 'Game time', health: 'Health', date: 'Saved', character: 'Character', kind: 'Kind',
		invalid: 'The save is broken or of another version of the game', no_saves: 'No saves', nothing_found: 'Nothing found',
		quick_info: 'Quick save: {0}  ·  quick load: {1}', saved: 'Game saved', refused: 'You cannot save now',
		count: '{0} of {1}', reading: 'reading…', hint_load: 'Enter - load  ·  Del - delete  ·  Esc - back',
		hint_save: 'Enter - save  ·  Del - delete  ·  Esc - back',
		options: 'Options', apply: 'Apply', reset: 'Reset', defaults: 'Defaults', preset: 'Preset',
		pending: 'Changes: {0}', discard_q: 'Discard the unsaved changes?', discard_t: 'Options',
		restart_q: 'Some changes work after the game restarts.', restart_t: 'Restart needed',
		vid_restart: 'Restarting the video…', applied: 'Options applied', native_only: 'Only in the old options window',
		press_key: 'Press a key or a mouse button… (Esc - cancel)', key_none: '—', primary: 'Primary', secondary: 'Secondary',
		key_clear: 'Clear', conflict: 'This key is also used by: {0}', keys_default_q: 'Reset all the keys to the defaults?',
		restart_mark: 'needs a game restart', vid_mark: 'restarts the video', error: 'Error: {0}', loading: 'Loading…',
		search_opt: 'Find an option',
	},
};

export const lang = signal(kit.lang); // Lua says it once more
export function t(key, ...args) {
	const s = (TEXTS[lang.peek()] || TEXTS.ru)[key] ?? TEXTS.ru[key] ?? key;
	return args.length ? s.replace(/\{(\d)\}/g, (_, i) => String(args[i] ?? '')) : s;
}

// a request to Lua (webui_menu.script answers with kit.res)
export const call = (type, args = {}, timeout = 8000) => kit.bridge.rpc({ type, ...args }, { timeout, what: type });

// the names of keys as the engine gives them (kF5, kLCONTROL, mouse1) -> as the native windows show them
const KEY_NAMES = {
	kLCONTROL: 'Left Ctrl', kRCONTROL: 'Right Ctrl', kLSHIFT: 'Left Shift', kRSHIFT: 'Right Shift', kLMENU: 'Left Alt',
	kRMENU: 'Right Alt', kRETURN: 'Enter', kBACK: 'Backspace', kSPACE: 'Space', kESCAPE: 'Esc', kCAPITAL: 'Caps Lock',
	kPRIOR: 'Page Up', kNEXT: 'Page Down', kGRAVE: '~', kMINUS: '-', kEQUALS: '=', kLBRACKET: '[', kRBRACKET: ']',
	kSEMICOLON: ';', kAPOSTROPHE: "'", kBACKSLASH: '\\', kCOMMA: ',', kPERIOD: '.', kSLASH: '/', kMULTIPLY: 'Num *',
	kSUBTRACT: 'Num -', kADD: 'Num +', kDECIMAL: 'Num .', kDIVIDE: 'Num /', kNUMPADENTER: 'Num Enter', kSYSRQ: 'Print Screen',
	kSCROLL: 'Scroll Lock', kNUMLOCK: 'Num Lock', kLWIN: 'Left Win', kRWIN: 'Right Win', kAPPS: 'Menu',
	mouse1: 'Mouse 1', mouse2: 'Mouse 2', mouse3: 'Mouse 3', mouse4: 'Mouse 4', mouse5: 'Mouse 5',
	mouse6: 'Mouse 6', mouse7: 'Mouse 7', mouse8: 'Mouse 8',
};
export function keyName(k) {
	if (!k) return '';
	if (KEY_NAMES[k]) return KEY_NAMES[k];
	const m = /^kNUMPAD(\d)$/.exec(k);
	if (m) return `Num ${m[1]}`;
	return k.startsWith('k') ? k.slice(1) : k;
}

// the background of the game's main menu: ui\ui_actor_main_menu, the rect 0,0,1280,768 of the file stretched over
// the screen (ui_mm_main.xml); the size of the file is learned from the image.
// An <img decoding="sync">, not a CSS background: Chromium paints without a big CSS picture while it decodes it again
// (the menu opened, its buttons changed), and the grey under it flashed for some frames
// -> a promise: the picture is there (or will not come)
export function menuBackground(el) {
	const img = new Image();
	const there = new Promise((done) => { img.addEventListener('load', done); img.addEventListener('error', done); setTimeout(done, 3000); });
	img.decoding = 'sync';
	img.alt = '';
	img.onload = () => {
		img.style.width = `${(img.naturalWidth / 1280) * 100}%`;
		img.style.height = `${(img.naturalHeight / 768) * 100}%`;
		el.replaceChildren(img);
		el.classList.add('mm-bg--tex');
	};
	img.src = '/tex/ui/ui_actor_main_menu.png';
	return there;
}

// the thumbnail of a save (the engine: /save-thumb/<name>.png, the .dds of the save as PNG); the date of the file in
// the query, so a save overwritten under the same name is not shown from the page's image cache
export const thumbUrl = (name, date = '') => `/save-thumb/${encodeURIComponent(name)}.png${date ? `?t=${encodeURIComponent(date)}` : ''}`;

// a pretend game for the browser preview (python -m http.server -d mods\webui\gamedata\webui)
const NOW = Date.now();
const SAVES = [
	['Меченый - quicksave_1', 'quick'], ['Меченый - autosave', 'auto'], ['Меченый - Кордон - 12-05-2012 08-14', 'manual'],
	['Меченый - Свалка - hardsave - 13.5.2012 21-03', 'hard'], ['Стрелок - Затон - вечер', 'manual'],
].map(([name, kind], i) => ({ name, kind, date: new Date(NOW - i * 86400000 * 1.3).toLocaleString('ru-RU').slice(0, 17), order: i, size: 3e6, thumb: false, character: name.split(' - ')[0] }));
export function mock(msg, emit) {
	const res = (data) => emit({ type: 'kit.res', rid: msg.rid, ok: true, data });
	const state = {
		in_level: /level/.test(location.search), alive: true, has_last_save: true, last_save: SAVES[0].name,
		version: 'S.T.A.L.K.E.R. Anomaly 1.5.3 (preview)', disclaimer: 'S.T.A.L.K.E.R.: Anomaly is a fan-made modification…', lang: 'ru',
		mode: 'web', keys: { quick_save: 'kF5', quick_load: 'kF9' }, addons: true, windows: { options: true, saves: true },
		buttons: [['new_game', 'Новая игра'], ['last_save', 'Последнее сохранение'], ['load', 'Загрузить игру'], ['options', 'Настройки'], ['addons', 'Аддоны'], ['credits', 'Об игре'], ['quit', 'Выход в Windows']].map(([id, label]) => ({ id, label })),
	};
	switch (msg.type) {
		case 'menu.state': return res(state);
		case 'menu.action': return res({ done: true });
		case 'saves.list': return res({ saves: SAVES });
		case 'saves.info': return res(Object.fromEntries((msg.names || []).map((n, i) => [n, { valid: !n.includes('вечер'), level: ['Кордон', 'Свалка', 'Затон'][i % 3], time: '08:14 12.05.2012', health: 87 }])));
		case 'saves.default_name': return res({ name: 'Меченый - Кордон - 17-12-2012 10-00' });
		case 'saves.save': return res(SAVES.some((s) => s.name === msg.name) && !msg.overwrite ? { exists: true } : { saved: true });
		case 'options.tree': return import('./mock_options.js').then((m) => res(m.tree)).catch(() => res({ tabs: [] }));
		case 'options.keys': case 'options.keys_default': return res({ groups: [{ id: 'g', label: 'Движение', actions: [{ id: 'forward', label: 'Вперёд', keys: ['kW', 'kUP'] }, { id: 'back', label: 'Назад', keys: ['kS', ''] }, { id: 'jump', label: 'Прыжок', keys: ['kSPACE', ''] }] }] });
		default: if (msg.rid) res({});
	}
	if (msg.type === 'kit.ready' && /saves/.test(location.pathname)) setTimeout(() => emit({ type: 'menu.open', id: 'saves', mode: /save=1/.test(location.search) ? 'save' : 'load', state }), 50);
	if (msg.type === 'kit.ready' && /options/.test(location.pathname)) setTimeout(() => emit({ type: 'menu.open', id: 'options', state }), 50);
}

// the state of the menu, pushed by Lua and asked at start
export const menuState = signal(null);
kit.bridge.on('menu.state', (m) => { if (m.state) setState(m.state); });
export function setState(s) {
	if (s.lang) lang.value = s.lang;
	menuState.value = s;
}
// "menu.open" that came before the page was built waits for it
let openFn = null;
let openMsg = null;
kit.bridge.on('menu.open', (m) => { if (m.state) setState(m.state); if (openFn) openFn(m); else openMsg = m; });
export function onOpen(fn) {
	openFn = fn;
	const m = openMsg;
	openMsg = null;
	if (m) fn(m);
}
export async function loadState() {
	try { setState(await call('menu.state')); } catch (e) { console.error('menu.state', e); }
}

// the page is painted (2 frames after it changed; a hidden page has no frames, so this comes when it is shown): Lua
// gives it the input only after this (until then the native menu works) and logs the time from the request.
// extra.data_ms: how long the page waited for its data
export function shown(extra = {}) {
	requestAnimationFrame(() => requestAnimationFrame(() => kit.bridge.send({ type: 'menu.shown', ...extra })));
}
export const ready = () => shown();

export { h };
