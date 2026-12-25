// [ext:webui] the question of a dangerous permission of an addon (see consent.html). The buttons wake up after a moment,
// so a click that was meant for the page under it does not answer. All text of the addon goes in as text, never as HTML.
'use strict';
const T = {
	ru: {
		title: 'Разрешение для аддона', asks: ['Аддон ', ' просит разрешение:'], right: 'право', folder: 'папка',
		always: 'Разрешить всегда', once: 'Только сейчас', deny: 'Запретить',
		hint: 'Esc или 60 секунд без ответа — запрет. Изменить потом: список аддонов в главном меню.',
		perm: {
			'inventory.write': 'использовать, выбрасывать, перекладывать и надевать ваши предметы',
			'money.write': 'давать вам деньги и забирать их',
			'actor.write': 'менять ваше здоровье, выносливость и радиацию',
			'spawn': 'создавать предметы в вашем инвентаре',
			'world.write': 'менять мир игры (например, время суток)',
			'relations.write': 'менять отношение персонажей к вам',
		},
		net: {
			title: 'Выход в интернет', asks: ['Аддон ', ' хочет выйти в интернет'], author: 'автор', no_author: 'автор не указан',
			sites: 'Он сможет связаться только с этими сайтами:', youtube: 'плеер YouTube', youtube_sub: 'видео с youtube.com, без входа в аккаунт',
			site: { youtube: ['YouTube', '(весь сайт, без входа в аккаунт)'], google: ['Поиск Google', '(без входа в аккаунт)'] },
			site_risk: 'Сайты откроются целиком и будут хранить свои cookie, как в обычном браузере. К игре у них доступа нет.',
			sub: 'и его поддомены', risk: 'Что это значит:',
			risks: ['Эти сайты увидят ваш IP-адрес.',
				'Аддон может отправить им данные из игры: имя персонажа, предметы, место, задания.',
				'Игра не проверяет, что присылают сайты. Разрешайте, только если доверяете автору.'],
			trust: 'Я доверяю этому аддону и его сайтам', always: 'Разрешить всегда', once: 'До выхода из игры',
			hint: 'Esc или 60 секунд без ответа — запрет. Если список сайтов изменится, игра спросит снова.',
		},
	},
	en: {
		title: 'Permission for an addon', asks: ['The addon ', ' asks for a permission:'], right: 'permission', folder: 'folder',
		always: 'Always allow', once: 'Only now', deny: 'Deny',
		hint: 'Esc or 60 seconds without an answer: denied. Change it later in the list of addons (main menu).',
		perm: {
			'inventory.write': 'use, drop, move and equip your items',
			'money.write': 'give you money and take it',
			'actor.write': 'change your health, stamina and radiation',
			'spawn': 'create items in your inventory',
			'world.write': 'change the game world (the time of day, for example)',
			'relations.write': 'change how characters feel about you',
		},
		net: {
			title: 'Internet access', asks: ['The addon ', ' wants to go online'], author: 'by', no_author: 'no author given',
			sites: 'It will be able to reach only these sites:', youtube: 'YouTube player', youtube_sub: 'videos from youtube.com, without signing in',
			site: { youtube: ['YouTube', '(the whole site, without signing in)'], google: ['Google Search', '(without signing in)'] },
			site_risk: 'The sites open in full and keep their own cookies, as in a normal browser. They have no access to the game.',
			sub: 'and its subdomains', risk: 'What this means:',
			risks: ['These sites will see your IP address.',
				'The addon can send them data from the game: character name, items, location, tasks.',
				'The game does not check what the sites send back. Allow this only if you trust the author.'],
			trust: 'I trust this addon and its sites', always: 'Always allow', once: 'Until I quit the game',
			hint: 'Esc or 60 seconds without an answer: denied. If the list of sites changes, the game asks again.',
		},
	},
};
const WAIT_MS = 700;
const NET_WAIT_S = 5;
const $ = (id) => document.getElementById(id);
const bridge = window.webui;
const arr = (v) => (Array.isArray(v) ? v : []); // (Lua sends an empty list as {})
let current = null;
let timer = 0;

function item(list, main, sub) {
	const li = document.createElement('li');
	const b = document.createElement('b');
	b.textContent = main;
	li.append(b);
	if (sub) li.append(` ${sub}`);
	list.append(li);
}

function show(q) {
	clearInterval(timer);
	current = q;
	const t = T[q.lang] || T.ru;
	const net = q.perm === 'network';
	const w = net ? t.net : t;
	document.documentElement.lang = q.lang === 'en' ? 'en' : 'ru';
	$('box').classList.toggle('net', net);
	$('net').hidden = !net;
	$('title').textContent = w.title;
	const b = document.createElement('b');
	b.textContent = `«${q.addon || q.folder}»`;
	$('who').replaceChildren(w.asks[0], b, w.asks[1]);
	$('what').textContent = net ? '' : t.perm[q.perm] || `${t.right} «${q.perm}»`;
	$('perm').textContent = net
		? `${q.author ? `${w.author} ${q.author}` : w.no_author} · ${t.folder} addons/${q.folder}`
		: `${q.perm} · ${t.folder} addons/${q.folder}`;
	for (const id of ['always', 'once', 'deny']) { $(id).textContent = w[id] || t[id]; $(id).disabled = true; }
	$('hint').textContent = w.hint;
	if (net) {
		$('sites-cap').textContent = w.sites;
		$('sites').replaceChildren();
		for (const s of arr(q.hosts)) item($('sites'), s, w.sub);
		for (const s of arr(q.embeds)) item($('sites'), s === 'youtube' ? w.youtube : s, s === 'youtube' ? `(${w.youtube_sub})` : '');
		for (const s of arr(q.sites)) item($('sites'), ...(Object.hasOwn(w.site, s) ? w.site[s] : [s, '']));
		$('risk-cap').textContent = w.risk;
		$('risk').replaceChildren(...[...w.risks, ...(arr(q.sites).length ? [w.site_risk] : [])].map((r) => { const li = document.createElement('li'); li.textContent = r; return li; }));
		$('trust-text').textContent = w.trust;
		$('trusted').checked = false;
	}
	$('shade').hidden = false;
	if (!net) {
		setTimeout(() => { if (current === q) for (const id of ['always', 'once', 'deny']) $(id).disabled = false; }, WAIT_MS);
		return;
	}
	// "deny" as soon as a stray click is over, the allowing ones after there was time to read
	setTimeout(() => { if (current === q) { $('deny').disabled = false; $('deny').focus(); } }, WAIT_MS);
	let left = NET_WAIT_S;
	const tick = () => {
		$('once').textContent = left > 0 ? `${w.once} (${left})` : w.once;
		if (left-- > 0) return;
		clearInterval(timer);
		q.awake = true;
		wake();
	};
	tick();
	timer = setInterval(tick, 1000);
}

function wake() {
	if (!current || !current.awake) return;
	$('once').disabled = false;
	$('always').disabled = !$('trusted').checked;
}
$('trusted').addEventListener('change', wake);

function answer(a) {
	if (!current || !bridge || $(a).disabled) return;
	bridge.send({ type: 'consent.answer', id: current.id, answer: a });
	hide();
}
function hide() {
	clearInterval(timer);
	current = null;
	$('shade').hidden = true;
}

for (const id of ['always', 'once', 'deny']) $(id).addEventListener('click', (e) => { if (e.isTrusted) answer(id); });

if (bridge) {
	bridge.on((m) => {
		if (!m) return;
		if (m.type === 'consent.ask') show(m);
		else if (m.type === 'consent.hide') hide();
	});
	bridge.send({ type: 'consent.ready' });
}
