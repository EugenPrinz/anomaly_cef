// The guide (ui_pda_encyclopedia_tab, configs\ui\pda_encyclopedia_16.xml): the categories and the unlocked articles of
// plugins\encyclopedia.ltx, the text of an article with its picture above or below it (the check box of the native tab,
// the same saved setting). Lua gives the lists (pda.get encyclopedia) and an article (pda.get article {id}).
import kit, { h, effect } from '/kit/js/kit.js';
import { at, frame9, line, url, UX, U, onPda, T, gtext, same, checkbox, dragScroll } from './skin.js';
import { tabData } from './tabs.js';

const hline = (x, y, w) => line('ui_inGame2_pda_line_horizontal', { class: 'pda-at pda-deco', style: `left:${UX(x)};top:${U(y)};width:${UX(w)};height:${U(1)}` });
const vline = (x, y, hh) => line('ui_inGame2_pda_line_vertical', { class: 'pda-at pda-deco', style: `left:${UX(x)};top:${U(y)};width:${UX(1)};height:${U(hh)}` }, true);
const frame = (x, y, w, hh) => at(x, y, w, hh, { class: 'pda-frame' }, frame9('ui_inGame2_pda_buttons_background'));

export function encyclopediaTab(pda) {
	const { data } = tabData(pda, 'encyclopedia', 'eptEncyclopedia', 0);
	const root = h('div', { 'data-tut': 'pda.encyclopedia' });
	// frame1 (28,41 764x90) with its caption, frame2 (28,137 764x571), the border (42,162 738x520) with two inner lines
	root.append(frame(28, 41, 764, 90), at(28, 100, 764, 30, { class: 'pda-text pda-caption-c' }, T('pda_encyclopedia_title')), frame(28, 137, 764, 571),
		hline(42, 162, 738), hline(42, 682, 738), vline(42, 163, 519), vline(781, 163, 519), vline(151, 163, 519), vline(329, 163, 519));
	let top = true;
	const imgTop = checkbox(60, 100, () => T('st_pda_encyclopedia_image_checkbox'), true, (v) => { top = v; pda.send('pda.opt', { name: 'ency_top', on: v }); if (cur) show(cur); });
	const msgs = checkbox(660, 100, () => T('st_pda_encyclopedia_message_checkbox'), true, (v) => pda.send('pda.opt', { name: 'ency_msg', on: v }));
	const cats = dragScroll(at(43, 163, 108, 519, { class: 'pda-scroll pda-ency-list' }));
	const arts = dragScroll(at(152, 163, 178, 519, { class: 'pda-scroll pda-ency-list' }));
	const body = dragScroll(at(331, 163, 450, 519, { class: 'pda-scroll pda-ency-text' }));
	root.append(...imgTop.els, ...msgs.els, cats, arts, body);

	let list = [], cat = null, art = null, cur = null, first = true;
	const entry = (e, on, cls) => h('div', { class: ['pda-ency-item', e.w && 'white', on && 'on', cls], 'data-id': e.id, title: '' }, gtext(e.name));
	function drawCats() { cats.replaceChildren(...list.map((c) => entry(c, c.id === cat, 'cat'))); }
	function drawArts() {
		const c = list.find((x) => x.id === cat);
		arts.replaceChildren(...(c ? c.articles.map((a) => entry(a, a.id === art, 'art')) : []));
	}
	function pickCat(id, keepArt) {
		cat = id;
		if (!keepArt) { art = null; body.replaceChildren(); cur = null; }
		drawCats(); drawArts();
	}
	function pickArt(id) {
		art = id;
		drawArts();
		pda.send('pda.get', { what: 'article', id });
	}
	cats.addEventListener('click', (e) => { const el = e.target.closest('.pda-ency-item'); if (el) pickCat(el.dataset.id); });
	arts.addEventListener('click', (e) => { const el = e.target.closest('.pda-ency-item'); if (el) pickArt(el.dataset.id); });

	effect(() => {
		const v = data.value;
		if (!v) return;
		if (first) { top = v.top !== false; imgTop.set(top); msgs.set(v.msg !== false); first = false; }
		if (!same(cats, v.cats)) {
			list = v.cats || [];
			if (cat && !list.find((c) => c.id === cat)) cat = null;
			drawCats(); drawArts();
		}
		// an article just unlocked: the guide opens on it, as the native tab does
		if (v.last) {
			const c = list.find((x) => x.articles.some((a) => a.id === v.last));
			if (c) { pickCat(c.id, true); pickArt(v.last); }
		}
	});

	// the text (color ui_6 of <information>; its own markup) and the picture <id>_image at its size, above or below
	function show(a) {
		cur = a;
		const reg = kit.tex.region(a.image);
		const pic = reg ? h('div', { class: 'pda-ency-pic', style: `background-image:${url(a.image)};width:${U(reg.w)};height:${U(reg.h)}` }) : null;
		const texts = [h('div', { class: 'pda-ency-par' }, gtext(a.text)), a.text2 ? h('div', { class: 'pda-ency-par' }, gtext(a.text2)) : null];
		body.replaceChildren(...(top ? [pic, ...texts] : [...texts, pic]).filter(Boolean));
		body.scrollTop = 0;
	}
	onPda('pda.data', (m) => { if (m.what === 'article' && m.data && m.data.id === art) show(m.data); });
	pda.encyclopedia = { pickCat, pickArt, list: () => list };
	return root;
}
