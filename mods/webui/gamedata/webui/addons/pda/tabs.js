// The other tabs of the PDA: ranking (CUIRankingWnd, pda_ranking_16.xml), relations (ui_pda_relations_tab), contacts
// (ui_pda_contacts_tab), logs (CUILogsWnd). Each asks Lua for its data when shown (pda.get {what} -> pda.data) and again
// every few seconds while it is on the screen; until the first answer it shows the last data it had.
import kit, { h, signal, effect, bridge } from '/kit/js/kit.js';
import { at, frame9, line, pic, url, fileUrl, UX, U, onPda } from './skin.js';

const ICON = (s) => (!s ? '' : /[\\/]/.test(s) ? `url("${fileUrl(s)}")` : url(s));
const COL = { good: 'rgb(90, 220, 90)', mid: 'rgb(230, 220, 80)', bad: 'rgb(235, 70, 60)' };

// the data of a tab: a signal, refreshed while the tab is seen
function tabData(pda, what, tabId, every = 5000) {
	const data = signal(null);
	onPda('pda.data', (m) => { if (m.what === what && m.data) data.value = m.data; });
	let timer = 0;
	const ask = () => pda.send('pda.get', { what });
	effect(() => {
		const on = pda.S.visible.value && pda.S.tab.value === tabId;
		clearInterval(timer);
		if (on) { ask(); timer = setInterval(ask, every); }
	});
	return data;
}

// a panel in the frame of the header (pda_buttons_background); one that starts at the top (y 41) leaves the tab row free
const panel = (x, y, w, hh, ...kids) => at(x, y, w, hh, { class: `pda-panel${y < 60 ? ' pda-panel--top' : ''}` }, frame9('ui_inGame2_pda_buttons_background'), ...kids);
const portrait = (icon, cls = '') => h('div', { class: `pda-portrait ${cls}`, style: icon ? `background-image:${ICON(icon)}` : '' });

// ----------------------------------------------------------------------------------------------------------- ranking
export function rankingTab(pda) {
	const d = tabData(pda, 'ranking', 'eptRanking');
	const root = h('div');
	const actorPic = portrait('');
	const actorName = h('div', { class: 'pda-rk-name' });
	const actorInfo = h('div', { class: 'pda-rk-info' });
	const stats = h('div', { class: 'pda-rk-stats' });
	root.append(panel(28, 41, 764, 198,
		h('div', { class: 'pda-rk-top' },
			h('div', { class: 'pda-rk-actor' }, frame9('ui_inGame2_pda_ranking_icon_over'), actorPic, actorName),
			h('div', { class: 'pda-rk-right' }, actorInfo, stats))));
	const achList = h('div', { class: 'pda-list' });
	const topList = h('div', { class: 'pda-list' });
	const meRow = h('div', { class: 'pda-rk-me' });
	root.append(panel(28, 245, 764, 463,
		line('ui_inGame2_pda_ranking_center_caption', { style: `position:absolute;left:${UX(6)};top:${U(15)};width:${UX(753)};height:${U(23)}` }),
		h('div', { class: 'pda-rk-caps' }, h('span', { text: 'Достижения' }), h('span', { text: 'Рейтинг сталкеров' })),
		h('div', { class: 'pda-rk-bottom' },
			h('div', { class: 'pda-rk-box' }, frame9('ui_inGame2_pda_ranking_icon_over'), achList),
			h('div', { class: 'pda-rk-box' }, frame9('ui_inGame2_pda_ranking_icon_over'), topList, meRow))));

	effect(() => {
		const v = d.value;
		if (!v) return;
		const a = v.actor || {};
		actorPic.style.backgroundImage = ICON(a.icon);
		actorName.textContent = a.name || '';
		actorInfo.replaceChildren(
			h('span', { text: a.comm || '' }), h('span', { text: `${a.rank_name || ''} (${a.rank ?? ''})` }), h('span', { text: a.rep_name || '' }));
		stats.replaceChildren(...(v.stats || []).map((s) => h('div', { class: 'pda-rk-stat' },
			h('span', { class: 'pda-rk-cap' }, kit.gameText(s.caption)), h('b', { text: s.value }))));
		const ach = (v.achievements || []).filter((x) => x.on);
		achList.replaceChildren(...(ach.length ? ach.map((x) => h('div', { class: 'pda-ach', 'data-tip': kit.gameTextPlain(x.hint || '') },
			h('div', { class: 'pda-ach-icon', style: `background-image:${ICON(x.icon)}` }),
			h('div', {}, h('div', { class: 'pda-ach-name' }, kit.gameText(x.name)), h('div', { class: 'pda-ach-desc' }, kit.gameText(x.desc))))) :
			[h('div', { class: 'pda-empty', text: `Нет достижений (0 / ${(v.achievements || []).length})` })]));
		const top = v.top || [];
		const row = (t) => h('div', { class: ['pda-top', t.actor && 'me'], 'data-hint': t.hint || '' },
			portrait(t.icon, 'small'), h('div', {}, h('div', { class: 'pda-ach-name' }, kit.gameText(t.name)), h('div', { class: 'pda-ach-desc' }, kit.gameText(t.descr))));
		const me = top.find((t) => t.actor);
		topList.replaceChildren(...top.filter((t) => t !== me || top.indexOf(t) < top.length - 1).map(row));
		meRow.replaceChildren(me ? row(me) : '');
	});
	kit.tooltip.attach(root, '.pda-top[data-hint]', (el) => (el.dataset.hint ? h('div', { style: 'max-width:420px' }, kit.gameText(el.dataset.hint)) : null));
	return root;
}

// ----------------------------------------------------------------------------------------------------------- relations
export function relationsTab(pda) {
	const d = tabData(pda, 'relations', 'eptRelations', 2000);
	const root = h('div');
	let numbers = false;
	const table = h('div', { class: 'pda-rel' });
	const toggle = h('button', { type: 'button', class: 'kit-btn', onclick: () => { numbers = !numbers; draw(); } });
	const squad = h('div', { class: 'pda-squad' });
	root.append(panel(28, 41, 764, 380, h('div', { class: 'pda-panel-head pda-row' }, h('span', { text: 'Отношения группировок' }), toggle), h('div', { class: 'pda-panel-body' }, table)));
	root.append(panel(28, 427, 764, 281, h('div', { class: 'pda-panel-head', text: 'Отряд' }), h('div', { class: 'pda-panel-body' }, squad)));
	function draw() {
		const v = d.peek();
		toggle.textContent = numbers ? 'Текстом' : 'Числами';
		if (!v) return;
		const f = v.factions || [];
		table.style.gridTemplateColumns = `minmax(140px, 1.3fr) repeat(${f.length + 1}, 1fr)`;
		const cell = (x) => h('div', { class: 'pda-rel-cell', style: `color:${COL[x.c] || ''}`, text: numbers ? String(x.value) : x.text });
		const head = [h('div'), h('div', { class: 'pda-rel-head', text: v.labels?.goodwill || 'К вам' }),
			...f.map((x) => h('div', { class: 'pda-rel-head', 'data-tip': x.name }, h('i', { class: 'pda-rel-logo', style: `background-image:${url('ui_mm_faction_' + x.id)}` })))];
		const rows = f.flatMap((x, i) => [h('div', { class: 'pda-rel-name', text: x.name }), cell(v.goodwill[i]), ...v.matrix[i].map(cell)]);
		table.replaceChildren(...head, ...rows);
		const sq = v.squad || [];
		squad.replaceChildren(...(sq.length ? sq.map((s) => h('div', { class: 'pda-card-npc', 'data-tip': s.lvl || '' }, portrait(s.icon, 'small'),
			h('div', {}, h('div', { class: 'pda-ach-name', text: s.name }), h('div', { class: 'pda-ach-desc', text: `${s.comm} · ${s.rank}` }),
				h('div', { class: 'pda-ach-desc', text: `${s.hp != null ? s.hp + '% · ' : ''}${s.dist} м` })))) :
			[h('div', { class: 'pda-empty', text: 'Нет спутников' })]));
	}
	effect(() => { d.value; draw(); });
	return root;
}

// ----------------------------------------------------------------------------------------------------------- contacts
export function contactsTab(pda) {
	const d = tabData(pda, 'contacts', 'eptContacts', 5000);
	const root = h('div');
	const onlyKnown = signal(localStorage.getItem('pda.contacts.known') === '1');
	const grid = h('div', { class: 'pda-contacts' });
	const head = h('span');
	root.append(panel(28, 41, 764, 667,
		h('div', { class: 'pda-panel-head pda-row' }, head,
			kit.ui.checkbox({ label: 'Только знакомые', checked: onlyKnown, onChange: (v) => { onlyKnown.value = v; localStorage.setItem('pda.contacts.known', v ? '1' : '0'); } })),
		h('div', { class: 'pda-panel-body' }, grid)));
	effect(() => {
		const v = d.value;
		if (!v) return;
		const list = (v.list || []).filter((c) => !onlyKnown.value || c.known);
		head.textContent = `Контакты в радиусе ${v.radius || ''} м: ${list.length}`;
		grid.replaceChildren(...(list.length ? list.map((c) => {
			const el = h('div', { class: 'pda-card-npc' }, portrait(c.icon, 'small'),
				h('div', {}, h('div', { class: 'pda-ach-name', text: c.name }),
					h('div', { class: 'pda-ach-desc' }, h('span', { style: `color:${COL[c.rel]}`, text: c.comm })),
					h('div', { class: 'pda-ach-desc', text: c.rank }),
					h('div', { class: 'pda-ach-desc' }, h('span', { style: `color:${COL[c.rep_c]}`, text: c.rep }), ` · ${c.dist} м`)));
			el._c = c;
			return el;
		}) : [h('div', { class: 'pda-empty', text: 'Рядом никого' })]));
	});
	kit.tooltip.attach(grid, '.pda-card-npc', (el) => {
		const c = el._c;
		if (!c || !c.stats) return null;
		const labels = d.peek()?.labels || [];
		return h('div', { class: 'kit-col', style: 'gap:2px' }, h('b', { text: c.name }), ...c.stats.map((n, i) => h('div', { text: `${labels[i] || ''}: ${n}` })));
	});
	return root;
}

// ----------------------------------------------------------------------------------------------------------- logs
export function logsTab(pda) {
	const d = tabData(pda, 'logs', 'eptLogs', 3000);
	const root = h('div');
	const list = h('div', { class: 'pda-logs' });
	const note = h('div', { class: 'pda-empty' });
	root.append(panel(28, 41, 764, 667, h('div', { class: 'pda-panel-head', text: 'Журнал сообщений' }), h('div', { class: 'pda-panel-body' }, note, list)));
	effect(() => {
		const v = d.value;
		if (!v) return;
		const items = v.list || [];
		note.textContent = v.engine ? (v.total > items.length ? `Последние ${items.length} из ${v.total}` : '') : 'Сообщения, полученные с момента загрузки игры с web-КПК.';
		list.replaceChildren(...(items.length ? items.map((n) => h('div', { class: ['pda-log', n.type === 'talk' && 'pda-log--talk'] },
			n.texture ? h('i', { class: 'pda-log-icon', style: `background-image:${ICON(n.texture)}` }) : null,
			h('div', {}, h('div', { class: 'pda-log-head' }, h('span', { class: 'pda-log-time', text: n.time || n.at || '' }), kit.gameText(n.caption || '')),
				h('div', { class: 'pda-log-text' }, kit.gameText(n.text || ''))))) : [h('div', { class: 'pda-empty', text: 'Сообщений нет' })]));
	});
	return root;
}
