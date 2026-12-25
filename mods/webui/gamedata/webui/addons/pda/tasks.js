// The tasks tab (CUITaskWnd, configs\ui\pda_tasks_16.xml): the active task over the map, the button of the list of
// tasks, the four filters, the map with its nav buttons, the list of tasks (second_task_wnd) and the legend.
// Coordinates: those of pda_tasks_16.xml (relative to the frame picture, like the native window).
import kit, { h, effect, computed, game, bridge } from '/kit/js/kit.js';
import { at, frame9, line, btn, pic, url, tut, UX, U, onPda, T, L, gtext, gplain } from './skin.js';
import { createMap, FILTERS } from './map.js';

const Tf = (id, fb) => () => T(id, fb);

export function tasksTab(pda) {
	const { S, send } = pda;
	const root = h('div');

	// the header: frame, divider, active task, focus button
	root.append(
		frame9('ui_inGame2_pda_buttons_background', { class: 'pda-at', style: `left:${UX(28)};top:${U(41)};width:${UX(764)};height:${U(90)}` }),
		h('div', { class: 'pda-at', style: `left:${UX(34)};top:${U(90)};width:${UX(753)};height:${U(3)};display:flex` },
			line('ui_inGame2_pda_map_devider', { style: `width:${UX(208)}` }),
			pic('ui_inGame2_pda_map_devider_line', { style: 'flex:1' }),
			line('ui_inGame2_pda_map_devider', { style: `width:${UX(208)}` })),
	);
	const actIcon = h('div', { class: 'pda-task-icon' });
	const actCaption = h('div', { class: 'pda-task-caption' });
	const actItem = at(47, 98, 640, 26, { class: 'pda-task-item', 'data-tut': 'pda.tasks.active' }, actIcon, actCaption);
	const focusBtn = btn('ui_inGame2_pda_center_on_mission_button', { class: 'pda-at', style: `left:${UX(761)};top:${U(101)};width:${UX(15)};height:${U(19)}`,
		'data-tip': L('Показать задание на карте', 'Show the task on the map'), onclick: () => focusTask(S.tasks.peek().active) });
	root.append(actItem, focusBtn);

	// the bar under it: the list button and the filters
	root.append(
		h('div', { class: 'pda-at', style: `left:${UX(28)};top:${U(124)};width:${UX(764)};height:${U(30)}` },
			pic('ui_inGame2_pda_missionlist_button_leftside', { class: 'pda-at', style: `left:0;top:${U(1)};width:${UX(21)};height:${U(29)}` }),
			line('ui_inGame2_pda_missionlist_button_rightside', { class: 'pda-at', style: `left:${UX(102)};top:${U(8)};width:${UX(56)};height:${U(19)}` }),
			pic('ui_inGame2_pda_smallbuttons_rightside', { class: 'pda-at', style: `left:${UX(731)};top:0;width:${UX(33)};height:${U(27)}` })),
	);
	const listBtn = h('button', { type: 'button', class: 'pda-btn pda-at', style: `left:${UX(43)};top:${U(132)};width:${UX(95)};height:${U(19)};` +
		`--b-e:url("/tex-region/ui_inGame2_pda_missionlist_button_e_back.png");--b-h:url("/tex-region/ui_inGame2_pda_missionlist_button_ht_back.png");--b-t:var(--b-h)`,
		onclick: () => toggleList() });
	effect(() => { listBtn.textContent = T('missions_list'); });
	root.append(listBtn);

	// the four filters as one box for the tutorials
	root.append(at(186, 132, 573, 19, { 'data-tut': 'pda.tasks.filters', style: 'pointer-events:none' }));
	const map = createMap(pda);
	pda.map = map;
	FILTERS.forEach((f, i) => {
		const b = btn('ui_inGame2_pda_smallbutton', { class: 'pda-at pda-filter', style: `left:${UX([186, 329, 472, 616][i])};top:${U(132)};width:${UX(143)};height:${U(19)}`,
			onclick: () => { map.setFilter(f.id, !map.filter(f.id)); sync(); } });
		const sync = () => b.classList.toggle('on', map.filter(f.id));
		effect(() => { b.textContent = T(f.label); });
		sync();
		root.append(b);
	});

	// the map: main_wnd (28,149 764x555), level_frame (5,7 738x523), main_map_frame over it
	root.append(line('ui_inGame2_pda_map_background', { class: 'pda-at', style: `left:${UX(28)};top:${U(149)};width:${UX(764)};height:${U(555)}` }, true));
	map.el.classList.add('pda-at');
	map.el.style.cssText += `left:${UX(33)};top:${U(156)};width:${UX(738)};height:${U(523)}`;
	root.append(map.el);
	root.append(line('ui_inGame2_pda_map_frame', { class: 'pda-at pda-map-frame', style: `left:${UX(33)};top:${U(153)};width:${UX(739)};height:${U(526)}` }, true));

	// nav buttons (btn_nav_parent 684,458 in the map window)
	const NAV = [
		['legend', T('pda_legend_caption'), () => toggleLegend()], ['up', L('Вверх', 'Up'), () => map.pan(0, -0.25)], ['zin', L('Приблизить', 'Zoom in'), () => map.zoom(1.5)],
		['left', L('Влево', 'Left'), () => map.pan(-0.25, 0)], ['center', L('К игроку', 'To the actor'), () => map.centerActor()], ['right', L('Вправо', 'Right'), () => map.pan(0.25, 0)],
		['zout', L('Отдалить', 'Zoom out'), () => map.zoom(1 / 1.5)], ['down', L('Вниз', 'Down'), () => map.pan(0, 0.25)], ['reset', L('Весь уровень', 'The whole level'), () => map.resetZoom()],
	];
	const nav = h('div', { class: 'pda-at pda-nav', 'data-tut': 'pda.map.nav', style: `left:${UX(28 + 684)};top:${U(149 + 458)}` },
		...NAV.map(([, tip, fn], i) => btn(`ui_inGame2_pda_control_map_button_${i}`, { 'data-tip': tip, onclick: fn })));
	root.append(nav);
	const info = at(40, 685, 600, 16, { class: 'pda-map-info' });
	root.append(info);
	effect(() => { info.textContent = [S.levelName.value, S.date.value, S.time.value].filter(Boolean).join('   '); });

	// the list of tasks (second_task_wnd 8,10 280x523 in the map)
	const count = h('span', { class: 'pda-count' });
	const listBody = h('div', { class: 'pda-dlg-body' });
	const listWnd = at(33 + 8, 156 + 10, 300, 500, { class: 'pda-dlg', hidden: true, 'data-tut': 'pda.tasks.list' },
		frame9('ui_icons_PDA_dialog', {}, 0.5),
		h('div', { class: 'pda-dlg-head' }, h('span', { text: T('ui_pda_secondary_task') }), count,
			btn('ui_task_bt_close', { class: 'pda-dlg-close', onclick: () => toggleList(false) })),
		line('ui_inGame2_pda_map_devider', { class: 'pda-dlg-sep' }),
		listBody);
	root.append(listWnd);
	function toggleList(on = listWnd.hidden) {
		listWnd.hidden = !on;
		listBtn.classList.toggle('on', on);
		localStorage.setItem('pda.tasklist', on ? '1' : '0');
	}
	if (localStorage.getItem('pda.tasklist') === '1') toggleList(true);

	// the legend (map_legend_wnd 560,10 184x390)
	const LEGEND = [
		['ui_inGame2_PDA_icon_Primary_mission', 'st_ui_pda_legend_main_task'],
		['ui_inGame2_PDA_icon_Secondary_mission', 'st_ui_pda_legend_additional_task'],
		['ui_inGame2_PDA_icon_secret', 'st_ui_pda_legend_secrets'],
		['ui_inGame2_PDA_icon_Stalker_Trader', 'st_ui_pda_legend_trader'],
		['ui_inGame2_PDA_icon_Stalker_machanik', 'st_ui_pda_legend_mechanic'],
		['ui_inGame2_PDA_icon_Stalker_Medic', 'st_ui_pda_legend_medic'],
		['ui_inGame2_PDA_icon_Stalker_guide', 'st_ui_pda_legend_scout'],
		['ui_inGame2_PDA_icon_Stalker_Barman', 'st_ui_pda_legend_barman'],
		['ui_inGame2_PDA_icon_Stalker_VIP', 'st_ui_pda_legend_vip'],
		['ui_inGame2_PDA_icon_Actor_Box', 'st_ui_pda_legend_actor_box'],
		['ui_inGame2_PDA_icon_Place_to_rest', 'st_ui_pda_legend_place_to_rest'],
		['ui_inGame2_PDA_icon_location', 'st_ui_pda_legend_location'],
	];
	const legendWnd = at(33 + 545, 156 + 10, 190, 390, { class: 'pda-dlg', hidden: true },
		frame9('ui_icons_PDA_dialog', {}, 0.5),
		h('div', { class: 'pda-dlg-head' }, h('span', { text: T('pda_legend_caption') }),
			btn('ui_task_bt_close', { class: 'pda-dlg-close', onclick: () => toggleLegend(false) })),
		h('div', { class: 'pda-dlg-body' }, ...LEGEND.map(([tex, id]) => {
			return h('div', { class: 'pda-legend-row' }, h('i', { style: `background-image:${url(tex)}` }), h('span', { text: gplain(T(id)) }));
		})));
	root.append(legendWnd);
	function toggleLegend(on = legendWnd.hidden) { legendWnd.hidden = !on; }

	// ---------------------------------------------------------------------------------------------- the data
	const card = (t) => h('div', { class: 'pda-card' },
		h('div', { class: 'pda-card-icon', style: t.icon ? `background-image:${url(t.icon)}` : '' }),
		h('div', { class: 'pda-card-title' }, kit.gameText(t.title)),
		h('div', { class: 'pda-card-sub', text: [t.time, t.giver].filter(Boolean).join(' · ') }),
		h('div', { class: 'pda-card-sub', text: t.lvl ? kit.gameTextPlain(pda.map.st.byId.get(t.lvl)?.name || t.lvl) : '' }),
		t.descr ? h('div', { class: 'pda-card-text' }, kit.gameText(t.descr)) : null);

	function focusTask(id) {
		const t = S.tasks.peek().list.find((x) => x.id === id);
		if (t && t.lvl) map.focusOn(t.lvl, t.x, t.z);
		tut('pda.task.select');
	}

	effect(() => {
		const { list, active, finished } = S.tasks.value;
		const a = list.find((t) => t.id === active);
		actIcon.style.backgroundImage = a && a.icon ? url(a.icon) : '';
		actCaption.replaceChildren(a ? kit.gameText(a.title) : document.createTextNode(T('st_no_active_task', L('Нет активного задания', 'No active task'))));
		actCaption.classList.toggle('none', !a);
		actItem._task = a;
		focusBtn.disabled = !(a && a.lvl);
		count.textContent = list.length ? String(list.length) : '';
		listBody.replaceChildren(...rows(list, active, finished));
	});
	kit.tooltip.attach(actItem, '.pda-task-item', () => (actItem._task ? card(actItem._task) : null));

	const left = (sec) => { const hh = Math.floor(sec / 3600), mm = Math.floor(sec / 60) % 60; return hh ? L(`${hh} ч ${mm} мин`, `${hh} h ${mm} min`) : L(`${mm} мин`, `${mm} min`); };
	onPda('pda.pin_failed', (m) => kit.toast({ text: m.error === 'at most 3 pinned tasks' ? L('Закрепить можно не больше 3 заданий', 'At most 3 tasks can be pinned') : `${L('Не закреплено', 'Not pinned')}: ${m.error || ''}`, kind: 'warn' }));

	function rows(list, active, finished) {
		const out = [];
		if (!list.length) out.push(h('div', { class: 'pda-empty', text: T('st_no_active_task', L('Нет заданий', 'No tasks')) }));
		for (const t of list) {
			const row = h('div', { class: ['pda-tl-row', t.id === active && 'active'], 'data-id': t.id,
				onclick: () => { send('pda.task_active', { id: t.id }); tut('pda.task.active'); focusTask(t.id); } },
			h('i', { class: 'pda-tl-kind', style: `background-image:${url(t.story ? 'ui_inGame2_PDA_icon_Primary_mission' : 'ui_inGame2_PDA_icon_Secondary_mission')}` }),
			h('div', { class: 'pda-tl-name' }, kit.gameText(t.title), t.left ? h('span', { class: 'pda-tl-left', text: ' ' + left(t.left) }) : null),
			h('button', { type: 'button', class: ['pda-pin', t.pinned && 'on'], 'data-tip': t.pinned ? L('Открепить с HUD', 'Unpin from the HUD') : L('Закрепить на HUD', 'Pin to the HUD'),
				'data-tut': list.indexOf(t) === 0 ? 'pda.pin' : null,
				onclick: (e) => { e.stopPropagation(); send('pda.pin', { id: t.id, on: !t.pinned }); tut('pda.pin'); } }, '⚲'),
			t.lvl ? btn('ui_inGame2_pda_center_on_mission_button', { 'data-tip': L('Показать на карте', 'Show on the map'), onclick: (e) => { e.stopPropagation(); focusTask(t.id); } }) : null);
			row._task = t;
			out.push(row);
		}
		if (finished.length) {
			out.push(h('div', { class: 'pda-tl-group', text: L('Завершённые', 'Finished') }));
			for (const f of finished.slice(0, 30)) {
				out.push(h('div', { class: ['pda-tl-row', 'done', f.state === 'fail' && 'fail'], 'data-tip': `${f.state === 'fail' ? L('Провалено', 'Failed') : L('Выполнено', 'Completed')} · ${f.time || ''}` },
					h('i', { class: 'pda-tl-kind', text: f.state === 'fail' ? '✕' : '✓', style: 'font-style:normal;text-align:center' }),
					h('div', { class: 'pda-tl-name' }, kit.gameText(f.title))));
			}
		}
		return out;
	}
	kit.tooltip.attach(listBody, '.pda-tl-row[data-id]', (r) => (r._task ? card(r._task) : null));

	// the map is seen only on this tab and while the PDA is open
	const seen = () => map.setOn(S.visible.peek() && S.tab.peek() === 'eptTasks');
	effect(() => { S.visible.value; S.tab.value; seen(); });

	kit.hooks.run('pda.tasksTab', root, pda);
	return root;
}
