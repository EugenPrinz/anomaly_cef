// The main menu of the game as a page (window "main_menu"). It looks like Anomaly's: the menu background of the game,
// the column of buttons with the slider of the game under the selected one, the version at the bottom. What the
// buttons are comes from Lua (scripts/webui_menu.script, menu.state: the same sets as ui_mm_main.xml - no level / in a
// level / dead) plus "Addons" and "About"; each button is a menu.action that runs the game's own code.
// Keys: arrows / gamepad move, Enter / A press, Esc / B - back to the game (in a level); F5 / F9 - quick save / load.
import kit, { h, effect, ui } from '/kit/js/kit.js';
import { t, call, mock, menuBackground, menuState, loadState, keyName, ready } from './common.js';

await kit.boot({ page: 'menu.main', mock });

const bg = h('div', { class: 'mm-bg' });
const picture = menuBackground(bg);
const badges = h('div', { class: 'mm-badges' }, ['moty2018', 'moty2019', 'moty2022'].map((n) =>
	h('img', { src: `/tex/ui/${n}.png`, alt: '', onerror: (e) => e.target.remove() })));
const column = h('nav', { class: 'mm-column', 'aria-label': 'menu' });
const version = h('div', { class: 'mm-version' });
const quick = h('div', { class: 'mm-quick' });
document.body.append(bg, badges, column, version, quick);

let busy = false;
async function act(id) {
	if (busy) return;
	const s = menuState.peek() || {};
	if (id === 'quit' && !(await kit.confirm(t('quit_q'), { title: t('quit_t'), ok: t('yes'), cancel: t('no') }))) return;
	if (id === 'disconnect' && !(await kit.confirm(t('disconnect_q'), { title: t('disconnect_t'), ok: t('yes'), cancel: t('no'), danger: true }))) return;
	if (id === 'last_save' && s.in_level && s.alive && !(await kit.confirm(t('load_q'), { title: t('load_t'), ok: t('yes'), cancel: t('no') }))) return;
	if (id === 'credits') return about();
	busy = true;
	try { await call('menu.action', { id }); }
	catch (e) { kit.toast({ kind: 'bad', text: t('error', e.message) }); }
	finally { busy = false; }
}

function about() {
	const s = menuState.peek() || {};
	kit.modal({
		title: t('about'), width: 820,
		body: h('div', { class: 'mm-about' },
			h('div', { class: 'mm-about__ver', text: s.version || '' }),
			h('div', { class: 'mm-about__text', text: kit.gameTextPlain ? kit.gameTextPlain(s.disclaimer || '') : (s.disclaimer || '') })),
		buttons: [
			{ label: t('native_ui'), value: 'native' },
			{ label: t('originals'), value: 'originals' },
			{ label: t('close'), value: null, variant: 'primary' },
		],
	}).then(async (v) => {
		if (v === 'originals') call('menu.action', { id: 'originals' }).catch(() => {});
		if (v === 'native' && await kit.confirm(t('native_ui_q'), { title: t('native_ui'), ok: t('yes'), cancel: t('no') })) call('menu.action', { id: 'native_ui' }).catch(() => {});
	});
}

let lastIds = '';
effect(() => {
	const s = menuState.value;
	if (!s) return;
	version.textContent = s.version || '';
	quick.textContent = s.in_level && s.keys ? t('quick_info', keyName(s.keys.quick_save), keyName(s.keys.quick_load)) : '';
	document.body.classList.toggle('mm-in-level', !!s.in_level);
	const ids = (s.buttons || []).map((b) => `${b.id}:${b.label}`).join('|');
	if (ids === lastIds) return;
	lastIds = ids;
	const had = column.contains(document.activeElement) ? document.activeElement.dataset.id : null;
	column.replaceChildren(...(s.buttons || []).map((b) => h('button', {
		type: 'button', class: 'mm-btn', 'data-id': b.id, text: b.label, onclick: () => act(b.id),
		onmouseenter: (e) => e.currentTarget.focus({ preventScroll: true }),
	})));
	const first = (had && column.querySelector(`[data-id="${had}"]`)) || column.querySelector('.mm-btn');
	first?.focus({ preventScroll: true });
});

// up / down wrap around the column (the kit moves by the nearest element; at the ends it would stop)
column.addEventListener('keydown', (e) => {
	if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
	const list = [...column.querySelectorAll('.mm-btn')];
	const i = list.indexOf(document.activeElement);
	if (i < 0) return;
	const n = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
	n.focus();
	e.preventDefault();
	e.stopPropagation();
}, true);

// Esc (and B of a gamepad): back to the game, as the native menu does in a level with a living actor
document.addEventListener('kit:escape', (e) => {
	const s = menuState.peek();
	if (s?.in_level && s.alive) { e.preventDefault(); act('return'); }
});
document.addEventListener('keydown', (e) => {
	if (e.defaultPrevented) return;
	const s = menuState.peek();
	if (!s?.in_level) return;
	if (e.key === 'F5') { e.preventDefault(); act('quick_save'); }
	if (e.key === 'F9') { e.preventDefault(); act('quick_load'); }
});
// the page kept loaded while the menu is away: back with the focus on the first button
document.addEventListener('kit:visible', (e) => { if (e.detail) { column.querySelector('.mm-btn')?.focus({ preventScroll: true }); ready(); } });

// nothing is seen of the page (the menu of the game under it draws the same picture and "loading") until it has its
// picture and its buttons; then it comes up at once, without a grey frame (menu.css, mm-up)
Promise.all([loadState(), picture]).finally(() => { document.body.classList.add('mm-up'); ready(); });
