// [ext:webui] loading_screen, theme "terminal": an amber CRT terminal. The log types itself in (the page's own
// thread), the active line turns a |/-\ spinner, the bar is made of characters, tips arrive as transmissions that
// type themselves too. Behind: the WebGL radio static.

import { swapCard, el, stamp } from '../ui.js';

const HTML = `
<div class="crt"><div class="text">
	<pre class="banner"></pre>
	<div class="info"></div>
	<div class="log"></div>
	<pre class="bar"></pre>
	<div class="msg"></div>
	<div class="press"></div>
</div></div>`;

const W = 46; // the characters of the bar
const SPIN = '|/-\\';
const TEXTS = {
	rus: { title: 'ЗОНА :: УДАЛЁННЫЙ ТЕРМИНАЛ', node: 'УЗЕЛ 07 · КАНАЛ ЗАЩИЩЁН', target: 'ЦЕЛЬ', route: 'МАРШРУТ', save: 'ЗАПИСЬ',
		mode: 'РЕЖИМ', ok: '[ ГОТОВО ]', boot: ['инициализация канала связи', 'проверка целостности данных', 'синхронизация с сервером'],
		stage: 'этап', msg: 'ПЕРЕДАЧА', pre: 'прогрев кэша' },
	eng: { title: 'ZONE :: REMOTE TERMINAL', node: 'NODE 07 · SECURE CHANNEL', target: 'TARGET', route: 'ROUTE', save: 'RECORD',
		mode: 'MODE', ok: '[  DONE  ]', boot: ['opening the link', 'checking the data', 'syncing with the server'],
		stage: 'stage', msg: 'TRANSMISSION', pre: 'warming the cache' },
};

let q, ctx, X, info = null, cur = null, typers = [], pct = -1, stageLabel = '', spinAt = 0, spin = 0;

function banner() {
	const inner = 58;
	const line = (s) => `║  ${s}${' '.repeat(Math.max(0, inner - 2 - s.length))}║`;
	return [`╔${'═'.repeat(inner)}╗`, line(X.title), line(X.node), `╚${'═'.repeat(inner)}╝`].join('\n');
}

function type(span, text, cps = 80) { span.textContent = ''; typers.push({ span, text, i: 0, acc: 0, cps }); }

function infoLine(k, v, d) {
	const r = el('div');
	r.append(el('span', 'k', `${k.padEnd(10, '.')} `), el('span', 'v', v));
	if (d) r.append(el('span', 'd', `   ${d}`));
	return r;
}

function showInfo() {
	const box = q('.info');
	box.textContent = '';
	box.append(infoLine(X.mode, info.kind.toUpperCase()));
	box.append(infoLine(X.target, `${(info.title || ctx.T().unknown_level).toUpperCase()}${info.id ? `  [${info.id}]` : ''}`, info.line));
	if (info.prevTitle) box.append(infoLine(X.route, `${info.prevTitle} -> ${info.title || '?'}`));
	if (info.save) box.append(infoLine(X.save, `«${info.save}»`));
}

function row(cls, ms, text, res) {
	const r = el('div', `row ${cls || ''}`);
	r.append(el('span', 'ts', `[${stamp(ms)}]`), el('span', 'nm'), el('span', 'dots'), el('span', 'res', res || ''));
	const log = q('.log');
	log.appendChild(r);
	while (log.children.length > 16) log.firstChild.remove();
	type(r.querySelector('.nm'), text);
	return r;
}

export default {
	tipMs: 11000,
	mount(root, c) {
		ctx = c;
		q = ctx.build(root, HTML);
		ctx.fx.attach(root, root.firstChild);
		ctx.fx.setMode('static', { k: 0.16, tint: [1.0, 0.62, 0.2] });
	},
	begin(i) {
		X = TEXTS[ctx.lang] || TEXTS.eng;
		info = i;
		typers = []; cur = null; pct = -1;
		q('.banner').textContent = banner();
		showInfo();
		q('.log').textContent = '';
		q('.msg').textContent = '';
		q('.press').textContent = '';
		X.boot.forEach((b, k) => row('sys', k * 41, b, X.ok));
		ctx.fx.setMode('static', { k: 0.16 });
	},
	level(i) { info = i; showInfo(); },
	stage({ s, n: total, title, ms }) {
		if (cur) cur.querySelector('.res').textContent = X.ok;
		stageLabel = s === 'pre' ? X.pre : s === 'ready' || !s ? '' : `${X.stage} ${s}/${total}`;
		pct = -1; // the bar line again, with the new label
		cur = row('', ms, title.toLowerCase(), s === 'ready' ? X.ok : '[   ]');
		if (s === 'ready') cur = null;
	},
	tip(tip) {
		swapCard(q('.msg'), (card) => {
			card.append(el('div', 'mh', `>> ${X ? X.msg : ''} :: ${tip.head.toUpperCase()}`));
			const t = el('div', 'mt');
			card.append(t);
			type(t, tip.text, 140);
		});
	},
	wait(text) {
		const p = q('.press');
		p.textContent = '';
		p.append(el('span', '', `> ${text} `), el('span', 'cursor'));
	},
	frame(t, dt, p) {
		for (const ty of typers) {
			ty.acc += dt * ty.cps / 1000;
			const k = Math.min(ty.text.length, Math.floor(ty.acc));
			if (k !== ty.i) { ty.i = k; ty.span.textContent = ty.text.slice(0, k); }
		}
		typers = typers.filter((ty) => ty.i < ty.text.length && ty.span.isConnected);
		if (cur && t - spinAt > 110) {
			spinAt = t; spin = (spin + 1) % 4;
			cur.querySelector('.res').textContent = `[ ${SPIN[spin]} ]`;
		}
		const v = Math.floor(p * 100 + 1e-6);
		if (v !== pct) {
			pct = v;
			const full = Math.round(p * W);
			const bar = q('.bar');
			bar.textContent = '';
			bar.append(document.createTextNode(`[${'█'.repeat(full)}`), el('span', 'rest', '░'.repeat(W - full)),
				document.createTextNode(`] ${String(v).padStart(3, ' ')}%  `), el('span', 'sub', stageLabel));
		}
	},
	outro() { return 700; },
};
