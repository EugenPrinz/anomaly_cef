// The PDA in a plain browser: answers the pda.* messages as webui_pda.script does; the rest goes to the kit's mock.
// ?fixture=<url>: the answers webui_pda.script gave in the pretend game of tools\tests\webui_pda (lua\fixture.lua: the
// same messages the game would send); without it a small built-in set. Never used in the game.
import { mock as kitMock } from '/kit/js/mock.js';

const params = new URLSearchParams(location.search);
const fixtureUrl = params.get('fixture');
let fx = null;
const ready = (async () => {
	await null; // BUILT_IN is below
	if (fixtureUrl && fixtureUrl.startsWith('/')) {
		try { const r = await fetch(fixtureUrl); if (r.ok) fx = await r.json(); } catch { fx = null; }
	}
	if (!fx) fx = BUILT_IN;
})();

// what the page sent (the page tests read it)
export const sent = [];
const lastOf = (list, type) => [...(list || [])].reverse().find((m) => m.type === type);

export function mock(m, emit) {
	const t = m.type || '';
	if (!t.startsWith('pda.')) return kitMock(m, emit);
	sent.push(m);
	ready.then(() => answer(m, emit));
}

let pinned = new Set();
let active = null;
let marks = null;
function answer(m, emit) {
	const push = (list) => (list || []).forEach((x, i) => setTimeout(() => emit(structuredClone(x)), 5 + i));
	switch (m.type) {
		case 'pda.hello': {
			const hello = structuredClone(fx.hello || []);
			const st = hello.find((x) => x.type === 'pda.state');
			if (st && params.get('tab')) st.tab = params.get('tab');
			push(hello);
			marks = structuredClone((lastOf(fx.hello, 'pda.marks') || { list: [] }).list || []);
			if (!marks.length) marks = [{ id: 1, lvl: 'l01_escape', x: -40, z: 30, text: 'Схрон' }];
			setTimeout(() => emit({ type: 'pda.marks', list: marks }), 30);
			setTimeout(() => emit({ type: 'kit.visible', on: true }), 40);
			break;
		}
		case 'pda.map_on': if (m.on) push(fx.map_on); break;
		case 'pda.get': {
			const g = fx.get || {};
			const key = m.what === 'logs' ? `logs@${m.from | 0}` : m.what === 'article' ? `article@${m.id}` :
				m.what === 'relations' && m.numbers ? 'relations@numbers' : m.what === 'contacts' && contactsAll ? 'contacts@all' : m.what;
			if (m.what === 'logs' && !g[key]) { push([{ type: 'pda.news', from: m.from | 0, list: [] }]); break; }
			push(g[key]);
			break;
		}
		case 'pda.opt': if (m.name === 'contacts_known') contactsAll = !m.on; break;
		case 'pda.radio': push((fx.radio || {})[m.act]); break;
		case 'pda.menu': {
			const items = (lastOf(fx.menu, 'pda.menu') || {}).items;
			push([{ type: 'pda.menu', rid: m.rid, items: Array.isArray(items) && items.length ? items : [{ n: 1, label: m.id ? 'Быстрое перемещение' : 'Вызвать вертолёт сюда' }] }]);
			break;
		}
		case 'pda.task_active': case 'pda.pin': {
			const tk = structuredClone(lastOf(fx.hello, 'pda.tasks') || { list: [] });
			if (m.type === 'pda.task_active') active = m.id;
			if (m.type === 'pda.pin') { if (m.on && pinned.size >= 3) { push([{ type: 'pda.pin_failed', id: m.id, error: 'at most 3 pinned tasks' }]); break; } if (m.on) pinned.add(m.id); else pinned.delete(m.id); }
			if (active) tk.active = active;
			for (const x of tk.list || []) { x.pinned = pinned.has(x.id) || undefined; x.active = x.id === tk.active || undefined; }
			push([tk]);
			break;
		}
		case 'pda.mark_add': marks = [...marks, { id: Date.now(), lvl: m.lvl, x: m.x, z: m.z, text: m.text }]; push([{ type: 'pda.marks', list: marks }]); break;
		case 'pda.mark_del': marks = marks.filter((x) => x.id !== m.id); push([{ type: 'pda.marks', list: marks }]); break;
		case 'pda.mark_rename': marks = marks.map((x) => (x.id === m.id ? { ...x, text: m.text } : x)); push([{ type: 'pda.marks', list: marks }]); break;
		default:
	}
}
let contactsAll = false;

// a small set without a fixture (the shapes of webui_pda.script)
const RECTS = { l01_escape: [358, 2022, 564, 2434], l02_garbage: [369, 1776, 573, 1980], l05_bar: [407, 1414, 556, 1712], zaton: [291, 574, 473, 756] };
const BUILT_IN = {
	hello: [
		{ type: 'pda.state', tab: 'eptTasks', battery: 0.83, time: '14:27', date: '12.05.2012', level: 'l01_escape', level_name: 'Кордон',
			tabs: [['eptTasks', 'Карта'], ['eptRanking', 'Статистика'], ['eptRelations', 'Отношения'], ['eptContacts', 'Контакты'], ['eptEncyclopedia', 'Справочник'],
				['eptRadio', 'Радио'], ['eptLogs', 'Сообщения']].map(([id, label]) => ({ id, label, web: true })),
			tr: { month_may: 'Май', pda_relations_header: 'Отношения группировок', st_ui_goodwill_name: 'Отношение', pda_companions_header: 'Напарники',
				pda_companions_auto: 'Обновление', pda_show_known_contacts: 'Известные контакты', pda_encyclopedia_title: 'Справочник Зоны', pda_btn_radio_title: 'Радио',
				pda_btn_plyr_title: 'Плеер', pda_filter_news: 'Показать новости', pda_filter_talk: 'Показать диалоги', pda_date_filter: 'Фильтр даты',
				ui_logs_center_caption: 'История сообщений', st_pda_display_values: 'В цифрах', missions_list: 'Задания' } },
		{ type: 'pda.tasks', active: 't1', finished: [], list: [{ id: 't1', title: 'Найти Шустрого', descr: 'Описание', icon: 'ui_iconsTotal_storyline', story: true, lvl: 'l01_escape', x: 0, z: 0 }] },
		{ type: 'pda.map', global: { tex: 'ui/ui_global_map', bound: [0, 0, 1024, 2634] }, level: 'l01_escape',
			levels: Object.entries(RECTS).map(([id, r]) => ({ id, name: id, tex: `map/map_${id}`, bound: [-500, -500, 500, 500], rect: r })) },
		{ type: 'pda.actor', lvl: 'l01_escape', x: 0, z: 0, h: 30 },
	],
	map_on: [],
	get: {
		ranking: [{ type: 'pda.data', what: 'ranking', data: { stats: [{ x: 89, y: 103, caption: 'Время в Зоне:', value: '3 дн.' }], achievements: [] } }],
		'logs.days': [{ type: 'pda.data', what: 'logs.days', data: { first: [2012, 5, 1], today: [2012, 5, 12] } }],
	},
	radio: {},
	menu: [],
};
