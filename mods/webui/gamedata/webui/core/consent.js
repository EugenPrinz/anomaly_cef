// [ext:webui] the question of a dangerous permission of an addon (see consent.html). The buttons wake up after a moment,
// so a click that was meant for the page under it does not answer.
'use strict';
const TEXT = {
	'inventory.write': 'использовать, выбрасывать, перекладывать и надевать ваши предметы',
	'money.write': 'давать вам деньги и забирать их',
	'actor.write': 'менять ваше здоровье, выносливость и радиацию',
	'spawn': 'создавать предметы в вашем инвентаре',
	'world.write': 'менять мир игры (например, время суток)',
	'network': 'обращаться к сайтам в интернете',
};
const $ = (id) => document.getElementById(id);
const bridge = window.webui;
let current = null;

function show(q) {
	current = q;
	$('who').innerHTML = '';
	const b = document.createElement('b');
	b.textContent = `«${q.addon || q.folder}»`;
	$('who').append('Аддон ', b, ' просит разрешение:');
	$('what').textContent = TEXT[q.perm] || `право «${q.perm}»`;
	$('perm').textContent = `${q.perm} · папка addons/${q.folder}`;
	$('shade').hidden = false;
	for (const id of ['always', 'once', 'deny']) $(id).disabled = true;
	setTimeout(() => { if (current === q) for (const id of ['always', 'once', 'deny']) $(id).disabled = false; }, 700);
}

function answer(a) {
	if (!current || !bridge) return;
	bridge.send({ type: 'consent.answer', id: current.id, answer: a });
	current = null;
	$('shade').hidden = true;
}

for (const id of ['always', 'once', 'deny']) $(id).addEventListener('click', () => answer(id));

if (bridge) {
	bridge.on((m) => {
		if (!m) return;
		if (m.type === 'consent.ask') show(m);
		else if (m.type === 'consent.hide') { current = null; $('shade').hidden = true; }
	});
	bridge.send({ type: 'consent.ready' });
}
