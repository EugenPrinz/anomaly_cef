// The other tabs of the PDA, where their native windows put things (coordinates of configs\ui\pda_*_16.xml, the frame
// picture's units): statistics (CUIRankingWnd, pda_ranking_16.xml), relations (ui_pda_relations_tab, pda_relations_16.xml),
// contacts (ui_pda_contacts_tab, pda_contacts_16.xml), messages (CUILogsWnd, pda_logs_16.xml).
// Each asks Lua for its data when it is shown (pda.get) and draws again only what changed.
import kit, { h, signal, effect } from '/kit/js/kit.js';
import { at, frame9, line, btn, pic, url, fileUrl, UX, U, onPda, T, L, gtext, gplain, same, checkbox, dragScroll } from './skin.js';

const ICON = (s) => (!s ? '' : /[\\/]/.test(s) ? `url("${fileUrl(s)}")` : url(s));
const COL = { good: 'rgb(1, 255, 1)', mid: 'rgb(255, 255, 1)', bad: 'rgb(255, 1, 1)' }; // utils_xml "green" / "yellow" / "red"

// the data of a tab: a signal; asked when the tab is shown, again every `every` ms while it is (0: once)
export function tabData(pda, what, tabId, every = 0, extra = () => ({})) {
	const data = signal(null);
	onPda('pda.data', (m) => { if (m.what === what && m.data) data.value = m.data; });
	let timer = 0;
	const ask = () => pda.send('pda.get', { what, ...extra() });
	effect(() => {
		const on = pda.S.visible.value && pda.S.tab.value === tabId;
		clearInterval(timer);
		if (on) { ask(); if (every) timer = setInterval(ask, every); }
	});
	return { data, ask };
}

const frame = (x, y, w, hh, ...kids) => at(x, y, w, hh, { class: 'pda-frame' }, frame9('ui_inGame2_pda_buttons_background'), ...kids);
const hline = (x, y, w) => line('ui_inGame2_pda_line_horizontal', { class: 'pda-at pda-deco', style: `left:${UX(x)};top:${U(y)};width:${UX(w)};height:${U(1)}` });
const vline = (x, y, hh) => line('ui_inGame2_pda_line_vertical', { class: 'pda-at pda-deco', style: `left:${UX(x)};top:${U(y)};width:${UX(1)};height:${U(hh)}` }, true);
const text = (x, y, w, hh, cls, content) => at(x, y, w, hh, { class: `pda-text ${cls || ''}` }, content ?? '');
const tip = (content, w) => h('div', { class: 'pda-tip', style: w ? `width:${UX(w)}` : '' }, gtext(content));

// ----------------------------------------------------------------------------------------------------------- statistics
export function rankingTab(pda) {
	const { data } = tabData(pda, 'ranking', 'eptRanking', 3000);
	const root = h('div');
	// background (28,41 764x198) with its lines; down_background (28,245 764x463) with its caption bar
	root.append(frame(28, 41, 764, 198), hline(53, 136, 715), hline(53, 171, 715), hline(53, 206, 715),
		vline(218, 136, 95), vline(408, 136, 95), vline(598, 136, 95),
		frame(28, 245, 764, 463), line('ui_inGame2_pda_ranking_center_caption', { class: 'pda-at pda-deco', style: `left:${UX(34)};top:${U(260)};width:${UX(753)};height:${U(23)}` }),
		frame9('ui_inGame2_pda_ranking_icon_over', { class: 'pda-at pda-deco', style: `left:${UX(42)};top:${U(294)};width:${UX(403)};height:${U(401)}` }),
		frame9('ui_inGame2_pda_ranking_icon_over', { class: 'pda-at pda-deco', style: `left:${UX(458)};top:${U(294)};width:${UX(319)};height:${U(401)}` }),
		hline(458, 617, 319));
	const stats = h('div', { class: 'pda-at', style: 'inset:0;pointer-events:none' });
	const ach = dragScroll(at(59, 304, 374, 381, { class: 'pda-scroll' }));
	const top = dragScroll(at(463, 299, 309, 311, { class: 'pda-scroll' }));
	const me = at(463, 620, 300, 80, {});
	root.append(stats, ach, top, me);

	effect(() => {
		const v = data.value;
		if (!v || same(stats, v.stats)) return;
		// a caption at the place of its <stat>, the value 5 units after it (CUIRankingWnd::Init)
		stats.replaceChildren(...(v.stats || []).map((s) => at(s.x, s.y, null, 16, { class: 'pda-stat' },
			h('span', { class: 'pda-stat-cap' }, gtext(s.caption)), h('span', { class: 'pda-stat-val' }, gtext(s.value)))));
	});
	effect(() => {
		const v = data.value;
		if (!v || same(ach, v.achievements)) return;
		ach.replaceChildren(...(v.achievements || []).map((a) => h('div', { class: 'pda-ach', 'data-h': a.hint },
			h('div', { class: 'pda-ach-icon', style: `background-image:${ICON(a.icon)}` }),
			h('div', { class: 'pda-ach-name' }, gtext(a.name)), h('div', { class: 'pda-ach-desc' }, gtext(a.desc)))));
	});

	// the top of the stalkers: slices of 20 (ranking.top), asked when the tab is shown
	const row = (t) => h('div', { class: 'pda-top', 'data-h': t.hint },
		h('div', { class: 'pda-top-icon', style: `background-image:${ICON(t.icon)}` }),
		h('div', { class: 'pda-top-name' }, gtext(t.name)), h('div', { class: 'pda-top-desc' }, gtext(t.descr)));
	let next = [];
	onPda('pda.data', (m) => {
		if (m.what !== 'ranking.top' || !m.data) return;
		const d = m.data;
		if (d.first) next = [];
		next.push(...(d.list || []));
		if (!d.done) return;
		if (!same(top, next)) top.replaceChildren(...next.map(row));
		if (!same(me, d.me || null)) me.replaceChildren(...(d.me ? [row(d.me)] : []));
	});
	effect(() => { if (pda.S.visible.value && pda.S.tab.value === 'eptRanking') pda.send('pda.get', { what: 'ranking.top' }); });
	kit.tooltip.attach(root, '.pda-ach, .pda-top', (el) => (el.dataset.h ? tip(el.dataset.h, el.classList.contains('pda-ach') ? 168 : 256) : null));
	return root;
}

// ----------------------------------------------------------------------------------------------------------- relations
export function relationsTab(pda) {
	let numbers = false;
	const { data, ask } = tabData(pda, 'relations', 'eptRelations', 0, () => ({ numbers }));
	const root = h('div');
	root.append(frame(28, 41, 764, 490), text(290, 105, 260, 27, 'pda-caption-c', T('pda_relations_header')));
	// the table of tab (0,80): lines at y 85..435 (step 35), x 100..775 (step 75)
	for (let i = 0; i <= 10; i++) root.append(hline(100, 165 + 35 * i, 675));
	for (let i = 0; i <= 9; i++) root.append(vline(100 + 75 * i, 165, 350));
	const toText = btn('ui_inGame2_pda_Filtr_arrow_right', { class: 'pda-at', style: `left:${UX(660)};top:${U(93)};width:${UX(24)};height:${U(30)}` });
	const toTextLabel = text(710, 97, 100, 16, 'pda-label', T('st_pda_display_values'));
	toText.onclick = () => { numbers = !numbers; toTextLabel.textContent = T(numbers ? 'pda_table_value_on' : 'pda_table_value_off'); ask(); };
	const table = h('div', { class: 'pda-at', style: 'inset:0;pointer-events:none' });
	root.append(toText, toTextLabel, table);
	// the companions: companion_frame (28,537 764x171), header, the list (40,567 740x136) of rows of 6
	root.append(frame(28, 537, 764, 171), text(40, 542, 740, 20, 'pda-caption-c', T('pda_companions_header')));
	let auto = false, autoTimer = 0;
	const chk = checkbox(660, 540, () => T('pda_companions_auto'), false, (v) => { auto = v; }, -30);
	root.append(...chk.els);
	const squad = dragScroll(at(40, 567, 740, 136, { class: 'pda-scroll' }));
	root.append(squad);
	effect(() => {
		const on = pda.S.visible.value && pda.S.tab.value === 'eptRelations';
		clearInterval(autoTimer);
		if (on) autoTimer = setInterval(() => { if (auto) ask(); }, 2000);
	});

	effect(() => {
		const v = data.value;
		if (!v) return;
		const cols = v.cols || [];
		if (!same(table, cols)) {
			const cells = [];
			// column i: the faction (x 40 + 75 i, y 145); its cells at y 175 + 35 k; the row names at x 40
			cols.forEach((c, i) => {
				const x = 40 + 75 * (i + 1);
				cells.push(text(x, 145, 45, 16, 'pda-cell', c.name));
				(c.cells || []).forEach((cell, k) => cells.push(text(x, 175 + 35 * k, 45, 16, 'pda-cell', h('span', { style: `color:${COL[cell.c] || ''}` }, cell.t))));
			});
			const rows = [T('st_ui_goodwill_name'), ...cols.map((c) => c.name)];
			rows.forEach((name, k) => cells.push(text(40, 175 + 35 * k, 45, 16, 'pda-cell', name)));
			table.replaceChildren(...cells);
		}
		if (!same(squad, v.squad)) {
			squad.replaceChildren(...(v.squad || []).map((s, i) => {
				const x = 20 + 125 * (i % 6), y = 140 * Math.floor(i / 6);
				const el = h('div', { class: 'pda-mate', style: `left:${UX(x)};top:${U(y)}`, 'data-h': s.hint },
					h('div', { class: 'pda-mate-icon', style: `background-image:${ICON(s.icon)}` }),
					s.lead ? h('div', { class: 'pda-mate-lead', style: `background-image:${url(s.lead)};${s.lead_c ? `background-color:${s.lead_c};-webkit-mask:${url(s.lead)} 0 0/100% 100%;background-blend-mode:multiply` : ''}` }) : null,
					h('div', { class: 'pda-mate-hp', style: s.hp_c ? `color:${s.hp_c}` : '' }, s.hp),
					h('div', { class: 'pda-mate-name' }, s.name), h('div', { class: 'pda-mate-comm' }, s.comm),
					h('div', { class: 'pda-mate-rank' }, s.rank), h('div', { class: 'pda-mate-dist' }, s.dist));
				return el;
			}));
			squad.style.setProperty('--rows', Math.ceil((v.squad || []).length / 6));
		}
	});
	kit.tooltip.attach(squad, '.pda-mate-icon', (el) => (el.parentElement.dataset.h ? tip(el.parentElement.dataset.h, 210) : null));
	return root;
}

// ----------------------------------------------------------------------------------------------------------- contacts
export function contactsTab(pda) {
	const { data, ask } = tabData(pda, 'contacts', 'eptContacts', 0);
	const root = h('div');
	root.append(frame(28, 41, 764, 90), frame(28, 137, 764, 571));
	let auto = false, autoTimer = 0, first = true;
	const known = checkbox(60, 100, () => T('pda_show_known_contacts'), true, (v) => { pda.send('pda.opt', { name: 'contacts_known', on: v }); ask(); });
	const autoChk = checkbox(660, 100, () => T('pda_companions_auto'), false, (v) => { auto = v; pda.send('pda.opt', { name: 'contacts_auto', on: v }); });
	const grid = dragScroll(at(28, 150, 764, 558, { class: 'pda-scroll' }));
	root.append(...known.els, ...autoChk.els, grid);
	effect(() => {
		const on = pda.S.visible.value && pda.S.tab.value === 'eptContacts';
		clearInterval(autoTimer);
		if (on) autoTimer = setInterval(() => { if (auto) ask(); }, 5000);
	});
	effect(() => {
		const v = data.value;
		if (!v) return;
		if (first) { known.set(v.known); autoChk.set(v.auto); auto = !!v.auto; first = false; }
		if (same(grid, v.list)) return;
		// 5 in a row (x 40 + 150 i of the list), rows of 140: the portrait 64x64, the name, rank, reputation, faction
		grid.replaceChildren(...(v.list || []).map((c, i) => {
			const x = 40 + 150 * (i % 5), y = 140 * Math.floor(i / 5);
			return h('div', { class: 'pda-contact', style: `left:${UX(x)};top:${U(y)}`, 'data-h': c.hint },
				h('div', { class: 'pda-contact-icon', style: `background-image:${ICON(c.icon)}` }),
				h('div', { class: 'pda-contact-line', style: `top:${U(65)}` }, c.name),
				h('div', { class: 'pda-contact-line', style: `top:${U(80)}` }, c.rank_l, h('span', { class: 'pda-contact-val' }, c.rank)),
				h('div', { class: 'pda-contact-line', style: `top:${U(95)}` }, c.rept_l, h('span', { style: `color:${COL[c.rept_c] || ''}` }, c.rept)),
				h('div', { class: 'pda-contact-line', style: `top:${U(110)}` }, c.comm_l, h('span', { style: `color:${COL[c.comm_c] || ''}` }, c.comm)));
		}));
	});
	kit.tooltip.attach(grid, '.pda-contact-icon', (el) => (el.parentElement.dataset.h ? tip(el.parentElement.dataset.h, 210) : null));
	return root;
}

// ----------------------------------------------------------------------------------------------------------- messages
// The registry of the engine comes from an index on (pda.news {from, list}): the page keeps the whole list and asks
// for what is new; the last entry it has must still be at its index with the same text, else it reads all again (another
// game, the registry trimmed). CUILogsWnd: the news of one day (the date filter), the news and the talks (two checks).
const MONTHS = ['month_january', 'month_february', 'month_march', 'month_april', 'month_may', 'month_june', 'month_july',
	'month_august', 'month_september', 'month_october', 'month_november', 'month_december'];
const dayName = (y, mo, d) => `${T(MONTHS[mo - 1])} ${d}, ${y}`;

export function logsTab(pda) {
	const root = h('div');
	root.append(frame(28, 41, 764, 90), frame(28, 137, 764, 571),
		line('ui_inGame2_pda_ranking_center_caption', { class: 'pda-at pda-deco', style: `left:${UX(34)};top:${U(152)};width:${UX(753)};height:${U(23)}` }),
		text(44, 157, 520, 16, 'pda-logs-caption', T('ui_logs_center_caption')));
	const filters = { news: true, talk: true };
	const fNews = checkbox(50, 100, () => T('pda_filter_news'), true, (v) => { filters.news = v; draw(); });
	const fTalk = checkbox(178, 100, () => T('pda_filter_talk'), true, (v) => { filters.talk = v; draw(); });
	const periodCap = text(531, 96, 80, 23, 'pda-period-cap', T('pda_date_filter'));
	const period = text(640, 96, 120, 23, 'pda-period', '');
	const prev = btn('ui_inGame2_pda_Filtr_arrow_left', { class: 'pda-at', style: `left:${UX(616)};top:${U(93)};width:${UX(24)};height:${U(30)}`, onclick: () => shift(-1) });
	const next = btn('ui_inGame2_pda_Filtr_arrow_right', { class: 'pda-at', style: `left:${UX(760)};top:${U(93)};width:${UX(24)};height:${U(30)}`, onclick: () => shift(1) });
	const list = dragScroll(at(36, 176, 749, 523, { class: 'pda-scroll pda-logs' }));
	root.append(...fNews.els, ...fTalk.els, periodCap, period, prev, next, list);

	const news = [];          // the registry: { i, type, caption, text, texture, time, day }
	let reading = false, days = null, sel = null; // sel: [y, mo, d]
	const dayKey = (a) => a[0] * 10000 + a[1] * 100 + a[2];
	const parseDay = (t) => { const m = /^(\d+)\.(\d+)\.(\d+)/.exec(t || ''); return m ? [+m[3], +m[2], +m[1]] : null; };
	function shift(n) {
		if (!sel || !days) return;
		const d = new Date(Date.UTC(sel[0], sel[1] - 1, sel[2] + n));
		const nd = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
		if (dayKey(nd) < dayKey(days.first) || dayKey(nd) > dayKey(days.today)) return;
		sel = nd;
		draw();
	}
	onPda('pda.data', (m) => {
		if (m.what !== 'logs.days' || !m.data) return;
		const was = days;
		days = m.data;
		if (!sel || (was && dayKey(sel) === dayKey(was.today))) sel = days.today; // the day of today follows the game
		draw();
	});
	onPda('pda.news', (m) => {
		const got = m.list || [];
		if (m.all) { news.length = 0; got.forEach((e) => news.push(e)); draw(); return; } // an older engine
		const from = m.from | 0;
		if (from > 0 && news.length) {
			const last = news[news.length - 1];
			const g = got[0];
			if (!g || g.i !== last.i || g.text !== last.text || g.caption !== last.caption) { news.length = 0; reading = true; pda.send('pda.get', { what: 'logs', from: 0 }); return; }
			got.shift();
		} else if (from === 0) news.length = 0;
		for (const e of got) { e.day = parseDay(e.time); news.push(e); }
		if (got.length >= 499) { pda.send('pda.get', { what: 'logs', from: news[news.length - 1].i }); return; }
		reading = false;
		draw();
	});
	const ask = () => {
		if (reading) return;
		reading = true;
		pda.send('pda.get', { what: 'logs', from: news.length ? news[news.length - 1].i : 0 });
		pda.send('pda.get', { what: 'logs.days' });
	};
	let timer = 0;
	effect(() => {
		const on = pda.S.visible.value && pda.S.tab.value === 'eptLogs';
		clearInterval(timer);
		reading = false;
		if (on) { ask(); timer = setInterval(ask, 3000); }
	});

	// the entries of the day, newest first; drawn 60 at a time as the list scrolls
	let shown = [], drawnTo = 0;
	const item = (n) => {
		const [y, mo, d] = n.day || [0, 1, 1];
		const hm = (n.time || '').split(' ')[1] || '';
		return h('div', { class: ['pda-log', n.type === 'talk' && 'pda-log--talk'] },
			n.texture ? h('i', { class: 'pda-log-icon', style: `background-image:${ICON(n.texture)}` }) : null,
			h('div', { class: 'pda-log-head' }, h('span', { class: 'pda-log-date', text: `${hm}, ${dayName(y, mo, d)} -` }), h('span', { class: 'pda-log-cap' }, gtext(n.caption))),
			h('div', { class: 'pda-log-text' }, gtext(n.text)));
	};
	function more() {
		const part = shown.slice(drawnTo, drawnTo + 60);
		drawnTo += part.length;
		list.append(...part.map(item));
	}
	list.addEventListener('scroll', () => { if (list.scrollTop + list.clientHeight > list.scrollHeight - 300 && drawnTo < shown.length) more(); });
	function draw() {
		if (sel) period.textContent = dayName(sel[0], sel[1], sel[2]);
		const k = sel ? dayKey(sel) : null;
		const pick = news.filter((n) => (n.type === 'talk' ? filters.talk : filters.news) && (k == null || (n.day && dayKey(n.day) === k))).reverse();
		const key = `${k}|${filters.news}|${filters.talk}|${pick.length}|${pick[0]?.i}`;
		if (list._key === key) return;
		list._key = key;
		shown = pick;
		drawnTo = 0;
		list.replaceChildren();
		list.scrollTop = 0;
		more();
	}
	pda.logs = { news, draw: () => draw(), count: () => list.children.length };
	return root;
}
