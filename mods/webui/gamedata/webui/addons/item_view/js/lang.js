// item_view: the words of the page (the names of things come from the game). The language: the string
// ui_st_webui_item_view_lang of the game, sent by Lua; ?lang=en in a browser.
const RU = {
	title: 'Осмотр предметов',
	k_all: 'Все', k_weapon: 'Оружие', k_armor: 'Броня', k_artefact: 'Артефакты', k_grenade: 'Гранаты', k_ammo: 'Патроны', k_addon: 'Обвес', k_food: 'Еда и медицина', k_device: 'Устройства', k_part: 'Детали', k_other: 'Прочее',
	k1_weapon: 'Оружие', k1_armor: 'Снаряжение', k1_artefact: 'Артефакт', k1_grenade: 'Взрывчатка', k1_ammo: 'Боеприпасы', k1_addon: 'Обвес', k1_food: 'Еда и медицина', k1_device: 'Устройство', k1_part: 'Детали и инструменты', k1_other: 'Прочее',
	search: 'Поиск по названию', not_found: 'Ничего не найдено', about: 'Описание', no_desc: 'У предмета нет описания',
	cost_base: 'Базовая цена', count: 'Количество', rounds: 'Патронов', where: 'Где лежит', worn: 'Надето', belt: 'На поясе', uses: 'Заряды', u_uses: '',
	accuracy: 'Точность (разброс)', recoil: 'Отдача', rpm: 'Скорострельность', damage: 'Урон', ergonomics: 'Эргономика',
	speed: 'Скорость пули', mag: 'Магазин', weight: 'Вес', condition: 'Состояние',
	u_accuracy: '°', u_recoil: '°', u_rpm: '/мин', u_damage: '', u_ergonomics: '', u_speed: ' м/с', u_mag: '', u_weight: ' кг', u_condition: '%',
	sc: 'Прицел', sl: 'Глушитель', gl: 'Подствольник', magazine: 'Магазин',
	empty: 'Пусто', fixed: 'Несъёмный', fits: 'Подходит', have: 'в рюкзаке', none: 'нет в рюкзаке', take_off: 'Снять', put_on: 'Поставить',
	take_first: 'Сначала снимите установленное', nothing_fits: 'К этому месту ничего не подходит',
	fixed_hint: 'Часть оружия, снять нельзя', swap_hint: 'Игра заменит оружие на вариант с прицелом: оно окажется в рюкзаке',
	unload: 'Разрядить', in_mag: 'В магазине', loaded_type: 'выбраны', ammo: 'Патроны', empty_mag: 'Магазин пуст',
	upgrades: 'Улучшения', test: 'Тест рендера',
	view_only: 'Только просмотр. Улучшения ставит механик: откройте это окно во время разговора с ним.',
	mechanic: 'Механик', money: 'Деньги', price: 'Цена', tool: 'Инструмент для верстака', tool_yes: 'есть', tool_no: 'нет',
	pick_upgrade: 'Наведите на улучшение, чтобы увидеть, что изменится. Нажмите, чтобы закрепить.',
	install: 'Поставить', installing: 'Ставим…', install_q: 'Поставить «%s» за %s RU? Отменить это нельзя.', unload_note: 'Магазин будет разряжен.',
	lend: 'Механик заберёт вещь на работу и вернёт его позже.',
	s_installed: 'Установлено', s_ready: 'Можно поставить', s_view: 'Доступно у механика', s_blocked: 'Закрыто: выбрана другая ветка',
	s_parents: 'Нужно предыдущее улучшение ветки', s_refused: 'Механик не может поставить',
	no_change: 'Показатели в этом списке не меняются',
	reset: 'Сброс вида', close: 'Закрыть', light: 'Свет', spin: 'Вращение',
	hint: 'ЛКМ — вращать, ПКМ — двигать, колесо — приблизить, двойной щелчок — сброс',
	no_items: 'У вас нет предметов',
	loading: 'Загрузка модели…', no_model: 'У этого предмета нет 3D-модели, показана иконка', no_way: 'Показать модель нечем: движок этого не умеет. Показана иконка', slot: 'Слот', backpack: 'Рюкзак',
	all_bones: 'Способ «студия без новых функций»: движок рисует весь обвес сразу, ближе общего вида не приблизить.',
	both: 'Модель + страница', only_model: 'Только модель', only_page: 'Только страница', nothing: 'Ничего',
	counter: 'Счётчик', fps: 'кадр/с', ms: 'мс', worst: 'худший', model: 'модель', of_screen: 'экрана', screen: 'Экран',
	way: 'Как рисуется модель', studio: 'Студия', fit: 'Студия (старая)', hud: 'Слой рук',
	way_studio: 'Отдельная картинка под страницей: свой свет и объектив, части скрываются.',
	way_fit: 'То же без новых функций движка: весь обвес виден сразу, вблизь нельзя.',
	way_hud: 'Модель в слое оружия игрока: части скрываются, приближение есть, но широкий объектив искажает.',
	compare: 'Сравнить стоимость', comparing: 'Измеряем', compare_hint: '16 секунд: ничего, страница, модель, вместе. Страница на время пропадает, модель вращается. Отключите вертикальную синхронизацию и ограничение кадров, иначе числа совпадут.',
	avg: 'среднее', p95: '95%', paints: 'перерисовок', cost: 'сверх пустого', page_paint: 'Отрисовка страницы', per_frame: 'за кадр',
	r_busy: 'Подождите: идёт предыдущее действие', r_permission: 'Нет разрешения менять вещи', r_gone: 'Этого предмета уже нет',
	r_occupied: 'Место занято', r_unfit: 'Не подходит к этому оружию', r_empty: 'Магазин уже пуст', r_refused: 'Игра отказала',
	r_mechanic: 'Нужен разговор с механиком', r_error: 'Ошибка, подробности в логе игры',
	ok_attach: 'Установлено', ok_detach: 'Снято', ok_unload: 'Разряжено', ok_upgrade: 'Улучшение поставлено',
};
const EN = {
	title: 'Item inspection',
	k_all: 'All', k_weapon: 'Weapons', k_armor: 'Armor', k_artefact: 'Artefacts', k_grenade: 'Grenades', k_ammo: 'Ammo', k_addon: 'Addons', k_food: 'Food and medicine', k_device: 'Devices', k_part: 'Parts', k_other: 'Other',
	k1_weapon: 'Weapon', k1_armor: 'Gear', k1_artefact: 'Artefact', k1_grenade: 'Explosive', k1_ammo: 'Ammunition', k1_addon: 'Addon', k1_food: 'Food and medicine', k1_device: 'Device', k1_part: 'Parts and tools', k1_other: 'Other',
	search: 'Search by name', not_found: 'Nothing found', about: 'Description', no_desc: 'The item has no description',
	cost_base: 'Base price', count: 'Count', rounds: 'Rounds', where: 'Where it is', worn: 'Worn', belt: 'On the belt', uses: 'Uses left', u_uses: '',
	accuracy: 'Accuracy (spread)', recoil: 'Recoil', rpm: 'Rate of fire', damage: 'Damage', ergonomics: 'Ergonomics',
	speed: 'Bullet speed', mag: 'Magazine', weight: 'Weight', condition: 'Condition',
	u_accuracy: '°', u_recoil: '°', u_rpm: ' rpm', u_damage: '', u_ergonomics: '', u_speed: ' m/s', u_mag: '', u_weight: ' kg', u_condition: '%',
	sc: 'Scope', sl: 'Silencer', gl: 'Grenade launcher', magazine: 'Magazine',
	empty: 'Empty', fixed: 'Built in', fits: 'Fits', have: 'in the backpack', none: 'not in the backpack', take_off: 'Take off', put_on: 'Attach',
	take_first: 'Take off the current one first', nothing_fits: 'Nothing fits here',
	fixed_hint: 'A part of the weapon, it can not be removed', swap_hint: 'The game replaces the weapon by its version with the scope: it lands in the backpack',
	unload: 'Unload', in_mag: 'In the magazine', loaded_type: 'selected', ammo: 'Ammo', empty_mag: 'The magazine is empty',
	upgrades: 'Upgrades', test: 'Render test',
	view_only: 'View only. A mechanic installs upgrades: open this window while you talk to one.',
	mechanic: 'Mechanic', money: 'Money', price: 'Price', tool: 'Tool for the workbench', tool_yes: 'you have it', tool_no: 'missing',
	pick_upgrade: 'Point at an upgrade to see what it changes. Click to keep it.',
	install: 'Install', installing: 'Installing…', install_q: 'Install “%s” for %s RU? This can not be undone.', unload_note: 'The magazine will be unloaded.',
	lend: 'The mechanic keeps the item for the work and returns it later.',
	s_installed: 'Installed', s_ready: 'Can be installed', s_view: 'Available at a mechanic', s_blocked: 'Closed: the other branch is taken',
	s_parents: 'Needs the previous upgrade of the branch', s_refused: 'The mechanic can not install it',
	no_change: 'The numbers of this list stay the same',
	reset: 'Reset view', close: 'Close', light: 'Light', spin: 'Spin',
	hint: 'Left button: turn, right button: move, wheel: zoom, double click: reset',
	no_items: 'You have no items',
	loading: 'Loading the model…', no_model: 'This item has no 3D model, its icon is shown', no_way: 'This engine can not show models. The icon is shown', slot: 'Slot', backpack: 'Backpack',
	all_bones: 'The old studio way: the engine draws all addons at once and can not go closer than the whole model.',
	both: 'Model + page', only_model: 'Model only', only_page: 'Page only', nothing: 'Nothing',
	counter: 'Counter', fps: 'fps', ms: 'ms', worst: 'worst', model: 'model', of_screen: 'of the screen', screen: 'Screen',
	way: 'How the model is drawn', studio: 'Studio', fit: 'Studio (old)', hud: 'Hands layer',
	way_studio: 'A picture of its own under the page: its own light and lens, parts can be hidden.',
	way_fit: 'The same without the new functions of the engine: all addons at once, no closer zoom.',
	way_hud: 'In the layer of the weapon in the hands: parts can be hidden, zoom works, but the wide lens distorts.',
	compare: 'Compare the costs', comparing: 'Measuring', compare_hint: '16 seconds: nothing, the page, the model, both. The page disappears for a while, the model turns. Switch off vertical sync and the frame limit, or the numbers will be equal.',
	avg: 'average', p95: '95%', paints: 'repaints', cost: 'over nothing', page_paint: 'Painting the page', per_frame: 'a frame',
	r_busy: 'Wait: the last action is not done yet', r_permission: 'No permission to change items', r_gone: 'This item is gone',
	r_occupied: 'The place is taken', r_unfit: 'Does not fit this weapon', r_empty: 'The magazine is already empty', r_refused: 'The game refused',
	r_mechanic: 'Talk to a mechanic first', r_error: 'An error, see the log of the game',
	ok_attach: 'Attached', ok_detach: 'Taken off', ok_unload: 'Unloaded', ok_upgrade: 'Upgrade installed',
};
let table = RU;
let code = 'ru';
// -> true when the language changed
export function setLang(lang) {
	const next = String(lang || '').toLowerCase().startsWith('en') ? 'en' : 'ru';
	if (next === code) return false;
	code = next;
	table = next === 'en' ? EN : RU;
	document.documentElement.lang = next;
	return true;
}
setLang(navigator.language); // the language of the game (kit/js/lang.js); Lua says it once more
export const t = (key, ...args) => { let i = 0; return (table[key] ?? key).replace(/%s/g, () => args[i++] ?? ''); };
export const tables = { RU, EN };
