// The page tests of the web PDA in a browser (run_tests.py: headless Chrome; or by hand:
// /addons/pda/index.html?fixture=/__test/fixture_rus.json&selftest=/__test/selftest.js).
// The page answers with the messages webui_pda.script gave in the pretend game (mock.js + the fixture). The result is a
// JSON in <pre id="pda-selftest"> and on the console: { ok, passed, failed, results: [[name, ok, detail]], times }.
import kit from '/kit/js/kit.js';
import { sent } from '/addons/pda/mock.js';

const results = [], times = {};
const check = (name, ok, detail = '') => { results.push([name, !!ok, ok ? '' : String(detail)]); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 2500) { const t0 = performance.now(); while (performance.now() - t0 < ms) { const v = fn(); if (v) return v; await wait(20); } return fn(); }
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
function mouse(el, type, x, y, button = 0, extra = {}) {
	const E = type.startsWith('pointer') ? PointerEvent : type === 'wheel' ? WheelEvent : MouseEvent;
	(el || document.elementFromPoint(x, y)).dispatchEvent(new E(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button, buttons: button === 0 ? 1 : 2, pointerId: 1, ...extra }));
}
function click(el) { const [x, y] = center(el); const t = document.elementFromPoint(x, y); for (const k of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) mouse(t, k, x, y); return t; }
const lastSent = (type) => [...sent].reverse().find((m) => m.type === type);
// the place of an element in the units of the native XML (1024 x 768 of the frame picture)
function unitsOf(el) {
	const root = $('.pda').getBoundingClientRect();
	const r = el.getBoundingClientRect();
	const ux = innerWidth / 1024, u = innerHeight / 768;
	return { x: (r.left - root.left) / ux, y: (r.top - root.top) / u, w: r.width / ux, h: r.height / u };
}
const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol;
function at(name, el, x, y, w, h) {
	if (!el) { check(name, false, 'no element'); return; }
	const p = unitsOf(el);
	const ok = near(p.x, x) && near(p.y, y) && (w == null || near(p.w, w)) && (h == null || near(p.h, h));
	check(name, ok, `at ${p.x.toFixed(1)},${p.y.toFixed(1)} ${p.w.toFixed(1)}x${p.h.toFixed(1)}, native ${x},${y} ${w ?? ''}x${h ?? ''}`);
}
async function tab(pda, id) {
	const t0 = performance.now();
	pda.showTab(id);
	await wait(0);
	times[`show ${id}`] = Math.round((performance.now() - t0) * 10) / 10;
	return document.querySelector('.pda-page:not([hidden]) > *') ? $$('.pda-page > .pda-page').find((p) => !p.hidden) : null;
}

export async function run(pda) {
	try { await body(pda); } catch (e) { check('the tests ran to the end', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e); }
	return finish();
}
let T0 = 0;
async function body(pda) {
	T0 = performance.now();
	await until(() => $$('.pda-tab').length >= 7, 4000);
	const tabs = $$('.pda-tab');
	check('7 tabs, all built here (none native)', tabs.length === 7 && !$('.pda-tab--native'), tabs.map((t) => t.dataset.tab).join());
	check('the tab names are the game strings', tabs[0].textContent.length > 1 && !/^ept/.test(tabs[0].textContent), tabs[0].textContent);
	at('the tab bar where pda_16.xml has it', $('.pda-tabs'), 142, 57, 550, 27);

	// ------------------------------------------------------------------ the map
	const map = await until(() => $('.pda-map'));
	const layer = $('.pda-map-layer');
	await until(() => $$('.pda-spot').length > 20, 3000);
	check('the map has its spots', $$('.pda-spot').length > 20, $$('.pda-spot').length);
	const sc = () => Number((layer.style.transform.match(/scale\(([\d.]+)\)/) || [])[1] || 0);
	let [mx, my] = center(map);
	const s0 = sc();
	mouse(map, 'wheel', mx, my, 0, { deltaY: -120 });
	let tw = performance.now();
	await until(() => sc() > s0, 2000);
	times['wheel: to the next frame'] = Math.round(performance.now() - tw);
	check('wheel up zooms in', sc() > s0, `${s0} -> ${sc()}`);
	const tr0 = layer.style.transform;
	mouse(map, 'mousedown', mx, my); mouse(null, 'mousemove', mx + 60, my + 40); mouse(null, 'mouseup', mx + 60, my + 40);
	await until(() => layer.style.transform !== tr0, 2000);
	check('drag moves the map', layer.style.transform !== tr0);
	// the right button: a context menu (own + the mods'); Esc closes it (Lua says pda.escape)
	mouse(null, 'contextmenu', mx, my, 2); mouse(null, 'mouseup', mx, my, 2);
	const menu = await until(() => $('.kit-menu'), 1500);
	check('right click: a menu with the mark and the mods items', menu && $$('.kit-menu__item', menu).length >= 2, menu && $$('.kit-menu__item', menu).length);
	check('the menu tells Lua: modal', (await until(() => lastSent('pda.modal')?.on === true)) === true);
	kit.bridge.emit({ type: 'pda.escape' });
	await wait(50);
	check('pda.escape closes the menu, not the PDA', !$('.kit-menu') && $('.pda'));
	check('... and modal is off again', (await until(() => lastSent('pda.modal')?.on === false)) === true);
	// a mark: put one, type a Russian text, Enter (a second right click within 200 ms is the same one: wait)
	await wait(250);
	let fx = mx, fy = my;
	for (let k = 0; k < 40; k++) { const t = document.elementFromPoint(fx, fy); if (t && !t.closest('.pda-spot') && t.closest('.pda-map')) break; fx = mx - 150 + (k % 8) * 40; fy = my - 100 + Math.floor(k / 8) * 45; }
	mouse(null, 'contextmenu', fx, fy, 2);
	const m2 = await until(() => $('.kit-menu'));
	const add = m2 && $$('.kit-menu__item', m2).find((b) => /метк|mark/i.test(b.textContent));
	if (add) click(add);
	const input = await until(() => $('.kit-dialog input'));
	check('"put a mark" asks for its text', !!input);
	if (input) {
		await wait(30);
		check('the text field tells Lua: typing', lastSent('pda.typing')?.on === true);
		input.value = 'Схрон у моста ёЁ';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await wait(50);
		const ma = lastSent('pda.mark_add');
		check('the mark goes to Lua with the Russian text', ma && ma.text === 'Схрон у моста ёЁ', JSON.stringify(ma));
		check('the dialog is gone, typing off', !$('.kit-dialog') && (await until(() => lastSent('pda.typing')?.on === false)) === true);
	}

	// ------------------------------------------------------------------ the tabs
	// statistics: the stats where pda_ranking_16.xml has them, the top in slices, me at its place
	let p = await tab(pda, 'eptRanking');
	await until(() => $$('.pda-stat').length >= 19 && $$('.pda-top').length > 20, 3000);
	check('statistics: 19 stats', $$('.pda-stat').length >= 19, $$('.pda-stat').length);
	at('statistics: "time in the Zone" at its <stat>', $$('.pda-stat')[0], 89, 103);
	check('statistics: the top (100) and my row', $$('.pda-top').length >= 50, $$('.pda-top').length);
	at('statistics: my row at coc_ranking_wnd_actor', $$('.pda-top').at(-1)?.parentElement, 463, 620, 300, 80);
	at('statistics: the top list at coc_ranking_wnd', $$('.pda-top')[0]?.parentElement, 463, 299, 309, 311);
	const topList = $$('.pda-top')[0]?.parentElement;
	if (topList) {
		const [x, y] = center(topList);
		mouse(topList, 'pointerdown', x, y); mouse(topList, 'pointermove', x, y - 120); mouse(topList, 'pointerup', x, y - 120);
		check('a list scrolls by dragging', topList.scrollTop > 50, topList.scrollTop);
	}
	// relations: 9 x 10 cells at their places, numbers on the arrow
	await tab(pda, 'eptRelations');
	await until(() => $$('.pda-cell').length >= 109);
	check('relations: 9 factions x (goodwill + 9) + names', $$('.pda-cell').length === 9 + 90 + 10, $$('.pda-cell').length);
	at('relations: the first faction name at (115,145)', $$('.pda-cell')[0], 115, 145, 45, 16);
	const arrow = $$('.pda-page > .pda-page').find((x) => !x.hidden).querySelector('.pda-btn');
	const t1 = $$('.pda-cell')[1].textContent;
	click(arrow);
	await until(() => $$('.pda-cell')[1]?.textContent !== t1);
	check('relations: the arrow shows numbers', /^-?\d+$/.test($$('.pda-cell')[1]?.textContent), $$('.pda-cell')[1]?.textContent);
	check('relations: the companions with a hint', $$('.pda-mate').length === 2);
	// contacts: the known ones; the check box shows all
	await tab(pda, 'eptContacts');
	await until(() => $$('.pda-contact').length > 0);
	check('contacts: the known ones by default', $$('.pda-contact').length === 4, $$('.pda-contact').length);
	at('contacts: the first one at (68,150)', $$('.pda-contact')[0], 68, 150);
	at('contacts: the second one 150 to the right', $$('.pda-contact')[1], 218, 150);
	const known = $$('.pda-check').find((b) => b.offsetParent && near(unitsOf(b).x, 60, 3));
	check('contacts: the check box at show_all (60,100)', !!known);
	if (known) click(known);
	await until(() => $$('.pda-contact').length > 4);
	check('contacts: all in the radius when unchecked', $$('.pda-contact').length === 14, $$('.pda-contact').length);
	check('... and the setting goes to Lua', lastSent('pda.opt')?.name === 'contacts_known' && lastSent('pda.opt')?.on === false);
	// messages: today's, filters, the days
	const tl = performance.now();
	await tab(pda, 'eptLogs');
	await until(() => $$('.pda-log').length > 0, 3000);
	times['messages: first rows'] = Math.round(performance.now() - tl);
	const nToday = pda.logs.news.length;
	check('messages: the whole registry read in parts (1200)', nToday === 1200, nToday);
	check('messages: today only (the date filter)', $$('.pda-log').length > 0 && $$('.pda-log').length <= 120, $$('.pda-log').length);
	const talkChk = $$('.pda-check').find((b) => b.offsetParent && near(unitsOf(b).x, 178, 3));
	check('messages: the check boxes at filter_news / filter_talk', !!talkChk && $$('.pda-check').some((b) => b.offsetParent && near(unitsOf(b).x, 50, 3)));
	check('messages: dialogues today', $$('.pda-log--talk').length > 0);
	if (talkChk) click(talkChk);
	await wait(30);
	check('messages: no dialogues when unchecked', $$('.pda-log--talk').length === 0 && $$('.pda-log').length > 0);
	if (talkChk) click(talkChk);
	const prevBtn = $$('.pda-btn').filter((b) => b.offsetParent && /arrow_left/.test(b.style.cssText))[0];
	const day0 = $('.pda-period').textContent;
	click(prevBtn);
	await wait(30);
	check('messages: the day before', $('.pda-period').textContent !== day0, `${day0} -> ${$('.pda-period').textContent}`);
	// the guide
	await tab(pda, 'eptEncyclopedia');
	await until(() => $$('.pda-ency-item.cat').length > 3);
	check('guide: categories', $$('.pda-ency-item.cat').length >= 8, $$('.pda-ency-item.cat').length);
	click($$('.pda-ency-item.cat').find((e) => e.dataset.id === 'encyclopedia_locations') || $$('.pda-ency-item.cat')[0]);
	await until(() => $$('.pda-ency-item.art').length > 0);
	check('guide: its articles', $$('.pda-ency-item.art').length > 0);
	const cordon = $$('.pda-ency-item.art').find((e) => e.dataset.id === 'encyclopedia_locations_cordon');
	if (cordon) click(cordon);
	await until(() => $('.pda-ency-text')?.textContent.length > 100);
	check('guide: the text of an article', $('.pda-ency-text')?.textContent.length > 100);
	check('guide: no raw markup in the text', !/%c\[|\\n/.test($('.pda-ency-text')?.textContent || ''));
	at('guide: the text at description:scrollbar (331,163)', $('.pda-ency-text'), 331, 163, 450, 519);
	// the radio
	await tab(pda, 'eptRadio');
	const ch2 = await until(() => $$('.pda-radio-btn').find((b) => b.dataset.act === 'ch2'));
	click(ch2);
	await until(() => lastSent('pda.radio')?.act === 'ch2');
	check('radio: a button sends its action', lastSent('pda.radio')?.act === 'ch2');
	at('radio: channel 1 at (204,206)', $$('.pda-radio-btn')[0], 204, 206, 200, 78);
	click($$('.pda-radio-btn').find((b) => b.dataset.act === 'p_start'));
	await until(() => /\S/.test($('.pda-radio-blue.big')?.textContent || ''));
	check('player: what plays is shown', /\S/.test($('.pda-radio-blue.big')?.textContent || ''));

	// two tab clicks at once: the last one wins
	click($$('.pda-tab').find((b) => b.dataset.tab === 'eptRanking'));
	click($$('.pda-tab').find((b) => b.dataset.tab === 'eptContacts'));
	await wait(20);
	check('two quick tab clicks: the second is shown', pda.S.tab.peek() === 'eptContacts' && $$('.pda-tab.on')[0]?.dataset.tab === 'eptContacts');
	// all the tabs again, timed (built already: only the switch)
	for (const id of pda.tabIds()) await tab(pda, id);
}

function finish() {
	times.total = Math.round(performance.now() - T0);
	const failed = results.filter((r) => !r[1]);
	const out = { ok: failed.length === 0, passed: results.length - failed.length, failed: failed.length, results, times, size: `${innerWidth}x${innerHeight}` };
	const pre = document.createElement('pre');
	pre.id = 'pda-selftest';
	pre.style.cssText = 'position:fixed;left:0;bottom:0;max-height:40vh;overflow:auto;background:#000c;color:#8f8;font:11px monospace;z-index:99999;margin:0;padding:4px';
	pre.textContent = JSON.stringify(out);
	document.body.append(pre);
	console.info('pda selftest', out.ok ? 'OK' : 'FAILED', out);
	return out;
}
