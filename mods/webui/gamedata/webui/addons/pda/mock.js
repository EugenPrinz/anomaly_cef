// The PDA in a plain browser: answers the pda.* messages like webui_pda.script, the rest goes to the kit's mock.
// The global rects are those of configs\game_maps_single.ltx; the level bounds are made up (meters in the same ratio).
import { mock as kitMock } from '/kit/js/mock.js';

const RECTS = {
	jupiter: [277, 783, 459, 965], k00_marsh: [22, 2113, 352, 2443], k01_darkscape: [701, 2071, 1020, 2392.3], k02_trucks_cemetery: [706, 1382, 1025, 1703.3],
	l01_escape: [358, 2022, 564, 2434], l02_garbage: [369, 1776, 573, 1980], l03_agroprom: [164, 1848, 332, 2016], l04_darkvalley: [728, 1705, 852, 1953],
	l05_bar: [407, 1414, 556, 1712], l06_rostok: [258, 1414, 407, 1712], l07_military: [425, 1231, 590, 1396], l08_yantar: [101, 1572, 249, 1720],
	l09_deadcity: [-6, 1220, 248, 1481], l10_limansk: [66, 874, 182, 1105], l10_radar: [527, 975, 769, 1218.7], l10_red_forest: [198, 1028, 380, 1210],
	l11_hospital: [194, 694, 246, 798], l11_pripyat: [607, 762, 740, 909], l12_stancia: [322, 298, 728, 495], l12_stancia_2: [322, 101, 728, 298],
	l13_generators: [195, -40, 414, 179], pripyat: [679, 718, 888, 927], zaton: [291, 574, 473, 756], y04_pole: [457, 1965, 699, 2205],
	l03u_agr_underground: [245, 1960, 246, 1961],
};
const NAMES = { l01_escape: 'Кордон', l02_garbage: 'Свалка', l03_agroprom: 'Агропром', l05_bar: 'Бар', l06_rostok: 'Росток', zaton: 'Затон', jupiter: 'Юпитер',
	pripyat: 'Припять', k00_marsh: 'Болота', l08_yantar: 'Янтарь', l10_red_forest: 'Рыжий лес', l11_pripyat: 'Припять (ЗП)', l07_military: 'Армейские склады' };
const levels = Object.entries(RECTS).map(([id, r]) => {
	const w = (r[2] - r[0]) * 2.5, h = (r[3] - r[1]) * 2.5;
	return { id, name: NAMES[id] || id, tex: `map/map_${id}`, bound: [-w, -h, w, h], rect: r };
});

const DECL = {
	storyline_task_location: { w: 19, h: 19, tex: 'ui_inGame2_PDA_icon_Primary_mission', border: { box: [-4, -5, 29, 29], tex: 'ui_pda2_stask_last_02', color: [242, 231, 11, 255], blink: true } },
	secondary_task_location: { w: 19, h: 19, tex: 'ui_inGame2_PDA_icon_Secondary_mission' },
	treasure: { w: 10, h: 10, tex: 'ui_inGame2_PDA_icon_secret', hint: 'st_ui_pda_secret' },
	ui_pda2_trader_location: { w: 19, h: 19, tex: 'ui_inGame2_PDA_icon_Stalker_Trader' },
	ui_pda2_mechanic_location: { w: 19, h: 19, tex: 'ui_inGame2_PDA_icon_Stalker_machanik' },
	primary_object: { w: 15, h: 15, tex: 'ui_inGame2_PDA_icon_location' },
	crlc_small: { w: 31, h: 31, tex: 'ui/ui_common', rect: [633, 789, 31, 31] },
	companion_spot: { w: 19, h: 19, tex: 'ui_inGame2_companion_hint', color: [255, 255, 128, 255] },
};
const ACTOR_DECL = { w: 49, h: 49, tex: 'ui_icons_newPDA_manArrow', heading: true };

const tasks = {
	active: 'esc_main',
	list: [
		{ id: 'esc_main', title: 'Найти Шустрого на Кордоне', descr: 'Сидорович просит найти %c[ui_gray_1]Шустрого%c[default]. Последний раз его видели у элеватора.\\nНаграда: 5000 RU.',
			icon: 'ui_iconsTotal_storyline', story: true, prior: 10, time: '12.05.2012 09:14', giver: 'Сидорович', target: 101, lvl: 'l01_escape', x: 120, z: 300 },
		{ id: 'bounty_1', title: 'Устранить бандита', descr: 'Найти и устранить главаря банды на Свалке.', icon: 'ui_iconsTotal_storyline', story: false, prior: 1,
			time: '12.05.2012 10:02', giver: 'Волк', target: 102, lvl: 'l02_garbage', x: -50, z: -80 },
		{ id: 'fetch_2', title: 'Принести 3 аптечки', descr: 'Принести три аптечки.', icon: '', story: false, prior: 0, time: '12.05.2012 11:40', giver: 'Петрович' },
	],
	finished: [{ id: 'old', title: 'Встретиться с Волком', state: 'completed', time: '11.05.2012 18:00' }],
};
let marks = [{ id: 1, lvl: 'l01_escape', x: -200, z: 150, text: 'Тайник у моста' }];
let markSeq = 1;
const spots = [
	{ k: '101:storyline_task_location', id: 101, type: 'storyline_task_location', lvl: 'l01_escape', x: 120, z: 300, hint: 'Найти Шустрого' },
	{ k: '102:secondary_task_location', id: 102, type: 'secondary_task_location', lvl: 'l02_garbage', x: -50, z: -80, hint: 'Устранить бандита' },
	{ k: '5:ui_pda2_trader_location', id: 5, type: 'ui_pda2_trader_location', lvl: 'l01_escape', x: -300, z: -500, hint: '%c[ui_gray_2]Торговец%c[default]\\nСидорович' },
	{ k: '6:ui_pda2_mechanic_location', id: 6, type: 'ui_pda2_mechanic_location', lvl: 'l01_escape', x: 40, z: -100, hint: 'Механик' },
	{ k: '7:treasure', id: 7, type: 'treasure', lvl: 'l01_escape', x: 250, z: -250, hint: 'Тайник' },
	{ k: '8:primary_object', id: 8, type: 'primary_object', lvl: 'l05_bar', x: 0, z: 0, hint: 'Бар «100 рентген»' },
	{ k: '9:companion_spot', id: 9, type: 'companion_spot', lvl: 'l01_escape', x: 20, z: 40, hint: 'Напарник' },
];
const actor = { lvl: 'l01_escape', x: 0, z: 0, h: 30 };

export function mock(m, emit) {
	const t = m.type || '';
	if (!t.startsWith('pda.')) return kitMock(m, emit);
	const push = (x) => setTimeout(() => emit(x), 10);
	switch (t) {
		case 'pda.hello':
			push({ type: 'pda.state', tab: 'eptTasks', battery: 0.83, time: '14:27', date: '12.05.2012', level: 'l01_escape', level_name: 'Кордон', tabs: [
				{ id: 'eptTasks', label: 'Задания', web: true }, { id: 'eptRanking', label: 'Рейтинг', web: true }, { id: 'eptRelations', label: 'Отношения', web: true },
				{ id: 'eptContacts', label: 'Контакты', web: true }, { id: 'eptEncyclopedia', label: 'Энциклопедия' }, { id: 'eptRadio', label: 'Радио' },
				{ id: 'eptLogs', label: 'Журнал', web: true }] });
			push({ type: 'pda.tasks', ...tasks });
			push({ type: 'pda.map', global: { tex: 'ui/ui_global_map', bound: [0, 0, 1024, 2634], max_zoom: 6 }, levels, level: 'l01_escape', actor_decl: ACTOR_DECL });
			push({ type: 'pda.marks', list: marks });
			break;
		case 'pda.map_on':
			if (m.on) {
				push({ type: 'pda.decl', types: DECL });
				push({ type: 'pda.spots', full: true, set: spots, del: [] });
				push({ type: 'pda.actor', ...actor });
			}
			break;
		case 'pda.pin': {
			const t = tasks.list.find((x) => x.id === m.id);
			if (t && m.on && tasks.list.filter((x) => x.pinned).length >= 3) { push({ type: 'pda.pin_failed', id: m.id, error: 'at most 3 pinned tasks' }); break; }
			if (t) t.pinned = !!m.on;
			push({ type: 'pda.tasks', ...tasks });
			break;
		}
		case 'pda.task_active':
			tasks.active = m.id;
			push({ type: 'pda.tasks', ...tasks });
			break;
		case 'pda.menu':
			push({ type: 'pda.menu', rid: m.rid, items: m.id ? [{ n: 1, label: 'Быстрое перемещение: ' + (m.hint || '?') }] : [{ n: 1, label: 'Вызвать вертолёт сюда' }] });
			break;
		case 'pda.mark_add':
			marks = [...marks, { id: ++markSeq, lvl: m.lvl, x: m.x, z: m.z, text: m.text }];
			push({ type: 'pda.marks', list: marks });
			break;
		case 'pda.mark_del':
			marks = marks.filter((x) => x.id !== m.id);
			push({ type: 'pda.marks', list: marks });
			break;
		case 'pda.mark_rename':
			marks = marks.map((x) => (x.id === m.id ? { ...x, text: m.text } : x));
			push({ type: 'pda.marks', list: marks });
			break;
		case 'pda.native':
			console.log('mock: the native PDA on', m.tab);
			break;
		case 'pda.get':
			push({ type: 'pda.data', what: m.what, data: (MOCK_DATA[m.what] || (() => null))() });
			break;
		default:
	}
}

// data of the other tabs (filled by tabs.js when it needs them)
export const MOCK_DATA = {
	ranking: () => ({ actor: { name: 'Меченый', icon: 'ui_inGame2_neutral_1', comm: 'Одиночки', rank: 1250, rank_name: 'Опытный', rep_name: 'Хорошая' },
		stats: [['Время в Зоне', '3 дн.'], ['Выбросы', '4'], ['Задания', '12'], ['Убито мутантов', '57'], ['Убито сталкеров', '21'], ['Ящики', '9'],
			['Тайники', '14'], ['Пси-штормы', '2'], ['КПК', '3'], ['Вертолёты', '0'], ['Артефакты', '18'], ['Раненые', '5'], ['Переходы', '30'],
			['Сдались', '1'], ['Перевязки', '7'], ['Энциклопедия', '40/120'], ['Достижения', '2/23'], ['Уровни', '9/33'], ['Деньги', '25400 RU']].map(([caption, value]) => ({ caption, value })),
		achievements: [{ id: 'tourist', name: 'Турист', desc: 'Посетить все уровни Зоны', hint: '', icon: 'ui_inGame2_Drug_stalkerov', on: true }, { id: 'x', name: 'X', on: false }],
		top: Array.from({ length: 12 }, (_, i) => ({ name: `${i + 1}. Сталкер ${i + 1}`, descr: 'Группировка: %c[255,255,255,1]Одиночки%c[default] \\n Ранг: Мастер', hint: 'Последний раз: Бар', icon: 'ui_inGame2_neutral_2' }))
			.concat([{ name: '57. Меченый', descr: 'Группировка: Одиночки', icon: 'ui_inGame2_neutral_1', actor: true }]) }),
	relations: () => {
		const f = ['stalker', 'dolg', 'freedom', 'csky', 'ecolog', 'killer', 'army', 'bandit', 'monolith'];
		const c = (v) => ({ value: v, c: v >= 1000 ? 'good' : v <= -1000 ? 'bad' : 'mid', text: v >= 1000 ? 'Друг' : v <= -1000 ? 'Враг' : 'Нейтрал' });
		return { factions: f.map((id) => ({ id, name: id })), goodwill: f.map((_, i) => ({ value: i * 300, text: 'Нейтральная', c: 'mid' })),
			matrix: f.map((a, i) => f.map((b, k) => c(i === k ? 5000 : ((i * 7 + k * 3) % 5 - 2) * 900))), labels: { goodwill: 'К вам' },
			squad: [{ id: 1, name: 'Сергей Петренко', icon: 'ui_inGame2_neutral_2', comm: 'Одиночки', rank: 'Опытный', dist: 4.2, hp: 88 }] };
	},
	contacts: () => ({ radius: 68, labels: ['Убито сталкеров', 'Убито мутантов', 'Артефакты', 'Раненые', 'Обыскано', 'Продано'], list: [
		{ id: 1, name: 'Волк', icon: 'ui_inGame2_neutral_2', comm: 'Одиночки', rel: 'good', rank: 'Опытный', rep: 'Отличная', rep_c: 'good', known: true, dist: 5, stats: [1, 2, 3, 4, 5, 6] },
		{ id: 2, name: 'Бандит Петя', icon: 'ui_inGame2_neutral_1', comm: 'Бандиты', rel: 'mid', rank: 'Новичок', rep: 'Плохая', rep_c: 'bad', dist: 30 }] }),
	logs: () => ({ list: [{ time: '14:20', caption: 'Сидорович', text: 'Зайди ко мне, есть работа.', at: '12.05.2012 14:20' }, { time: '13:02', caption: 'Общий канал', text: '%c[ui_gray_1]Выброс скоро!' }] }),
};
