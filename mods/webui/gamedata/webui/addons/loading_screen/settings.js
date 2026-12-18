// [ext:webui] loading_screen: the settings window. Writes the settings (store.js) at each change; the preview frame
// plays a made-up load of the chosen theme (index.html?demo: no window.webui in a frame). Esc gives the input back to
// the game (the engine), the cross closes the view.

import { THEME_LIST, readSettings, writeSettings } from './store.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const lang = params.get('lang') === 'eng' || (!params.get('lang') && !/^(ru|uk)/i.test(navigator.language || 'ru')) ? 'eng' : 'rus';
const X = {
	rus: { h: 'Экран загрузки', theme: 'Тема', fx: 'Эффекты WebGL (туман, помехи, небо, горизонтали)', tips: 'Советы аддона (кроме совета игры)',
		preview: 'Предпросмотр', random: ['Случайная', 'Каждая загрузка — другая тема.'],
		note: 'Применяется со следующей загрузки. Родной экран: консоль «webui_window loading native».' },
	eng: { h: 'Loading screen', theme: 'Theme', fx: 'WebGL effects (fog, static, sky, contour lines)', tips: 'The addon\'s tips (besides the game\'s)',
		preview: 'Preview', random: ['Random', 'A different theme for each load.'],
		note: 'Applies from the next load. The native screen: console "webui_window loading native".' },
}[lang];

let s = readSettings();

function preview() {
	const theme = s.theme === 'random' ? 'zone' : s.theme;
	const q = new URLSearchParams({ theme, lang, level: 'l01_escape', from: 'level', prev: 'k00_marsh' });
	q.set('demo', ''); q.set('fast', '');
	if (s.fx === false) q.set('nofx', '');
	$('preview').src = `index.html?${q.toString()}`;
}

function render() {
	const box = $('themes');
	box.textContent = '';
	const items = [...THEME_LIST.map((t) => ({ id: t.id, name: (t[lang] || t.eng)[0], desc: (t[lang] || t.eng)[1] })),
		{ id: 'random', name: X.random[0], desc: X.random[1] }];
	for (const t of items) {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = `theme${s.theme === t.id ? ' on' : ''}`;
		const n = document.createElement('b'); n.textContent = t.name;
		const d = document.createElement('span'); d.textContent = t.desc;
		b.append(n, d);
		b.addEventListener('click', () => { s.theme = t.id; writeSettings({ theme: t.id }); render(); preview(); });
		box.appendChild(b);
	}
}

$('h').textContent = X.h;
$('l-theme').textContent = X.theme;
$('l-fx').textContent = X.fx;
$('l-tips').textContent = X.tips;
$('l-preview').textContent = X.preview;
$('note').textContent = X.note;
$('fx').checked = s.fx !== false;
$('tips').checked = s.own_tips !== false;
$('fx').addEventListener('change', (e) => { s.fx = e.target.checked; writeSettings({ fx: s.fx }); preview(); });
$('tips').addEventListener('change', (e) => { s.own_tips = e.target.checked; writeSettings({ own_tips: s.own_tips }); });
$('close').addEventListener('click', () => { if (window.webui) window.webui.close(); else history.back(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && window.webui) window.webui.close(); });
render();
preview();
