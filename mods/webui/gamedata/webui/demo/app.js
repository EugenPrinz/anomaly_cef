// the demo page: listens to Lua (webui.on), talks to Lua (webui.send)
'use strict';

const $ = (id) => document.getElementById(id);
const bridge = window.webui; // the game gives it (webui_helper); a plain browser has none

function send(obj) {
	if (bridge) bridge.send(obj);
	else console.log('webui.send', obj);
}

function pad(n) { return String(n).padStart(2, '0'); }

function setStats(s) {
	$('time').textContent = `${pad(s.hours)}:${pad(s.minutes)}`;
	$('level').textContent = s.level;
	$('level2').textContent = s.level;
	$('name').textContent = s.name;
	$('hp').textContent = s.health;
	$('hp2').textContent = s.health;
	const money = Number(s.money).toLocaleString('ru-RU');
	$('money').textContent = money;
	$('money2').textContent = money;
	const fill = $('hp-fill');
	fill.style.width = `${Math.max(0, Math.min(100, s.health))}%`;
	fill.style.backgroundPosition = `${100 - s.health}% 0`;
}

function setFocused(on) {
	document.body.classList.toggle('focused', on);
	if (on) setTimeout(() => document.querySelector('.page.active textarea')?.focus(), 50);
}

if (bridge) {
	bridge.on((m) => {
		if (!m || typeof m !== 'object') return;
		if (m.type === 'stats') setStats(m);
		else if (m.type === 'focus') setFocused(!!m.on);
	});
}

// tabs
$('tabs').addEventListener('click', (e) => {
	const tab = e.target.closest('.tab');
	if (!tab) return;
	document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
	document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.dataset.page === tab.dataset.tab));
	document.querySelector('.page.active textarea')?.focus();
});

// the message to the game
const text = $('text');
text.addEventListener('input', () => { $('chars').textContent = `${[...text.value].length} символов`; });
function say() {
	const value = text.value.trim();
	if (!value) return;
	send({ type: 'say', text: value });
	text.value = '';
	$('chars').textContent = '0 символов';
}
$('say').addEventListener('click', say);
text.addEventListener('keydown', (e) => {
	if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); say(); }
});

// the widgets
$('range').addEventListener('input', (e) => { $('range-value').textContent = e.target.value; });
$('devtools').addEventListener('click', () => send({ type: 'devtools' }));
$('world').addEventListener('click', () => send({ type: 'world' }));
$('close').addEventListener('click', () => { if (bridge) bridge.blur(); setFocused(false); });

send({ type: 'ready' });
if (!bridge) {
	// opened in a plain browser: show some numbers
	setStats({ hours: 13, minutes: 37, level: 'Кордон', name: 'Меченый', health: 76, money: 12500 });
	setFocused(true);
}
