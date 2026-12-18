// [ext:webui] loading_screen, theme "pda": a PDA boots up. The stage log types itself in, the camera shows the level,
// the Geiger counter clicks (a 2D canvas strip, louder on the hot levels), the signal bars flicker, the segments fill,
// tips arrive as messages. Behind the device: the WebGL sky before an emission.

import { swapCard, el, stamp } from '../ui.js';

const HTML = `
<div class="device">
	<div class="screw s1"></div><div class="screw s2"></div><div class="screw s3"></div><div class="screw s4"></div>
	<div class="screen"><div class="lcd">
		<div class="top"><span class="os"></span><span class="grow"></span><span class="net"></span>
			<span class="sig"><i></i><i></i><i></i><i></i></span><span class="clock"></span><span class="bat"><i></i></span></div>
		<div class="log"></div>
		<div class="side">
			<div class="cam"><img alt=""><div class="noimg"></div><div class="cross"></div><div class="rec">&#9679; REC</div></div>
			<div class="lv"><div class="kind"></div><div class="title"></div><div class="line"></div></div>
			<div class="geiger"><div class="gh"><span class="gl"></span><span class="gv"></span></div><canvas></canvas></div>
		</div>
		<div class="msgs"></div>
		<div class="press"></div>
		<div class="prog"><div class="what"><span class="sn"></span><span class="pct"></span></div><div class="segs"></div></div>
	</div></div>
	<div class="brand"></div><div class="btn b1"></div><div class="btn b2"></div><div class="btn b3"></div><div class="led"></div>
</div>`;

const SEGS = 32;
const HOT = { l10_red_forest: 3, l12_stancia: 4, l12_stancia_2: 4, l12u_sarcofag: 6, l13_generators: 3, k02_trucks_cemetery: 2.5,
	l11_pripyat: 2, pripyat: 1.8, l10_radar: 2.2, l02_garbage: 1.6, l08u_brainlab: 2 };
const TEXTS = {
	rus: { os: 'КПК · СИСТЕМА 3.12', net: 'СЕТЬ ЗОНЫ', boot: ['Самотестирование ........ норма', 'Память: 2048 К ......... норма', 'Подключение к сети сталкеров'],
		ok: 'ОК', cam: 'НЕТ СИГНАЛА', dose: 'Дозиметр', msg: 'Новое сообщение', unit: 'мкЗв/ч', brand: 'КПК-3М' },
	eng: { os: 'PDA · SYSTEM 3.12', net: 'ZONE NET', boot: ['Self test ............... OK', 'Memory: 2048 K .......... OK', 'Joining the stalker network'],
		ok: 'OK', cam: 'NO SIGNAL', dose: 'Dosimeter', msg: 'New message', unit: 'µSv/h', brand: 'PDA-3M' },
};

let q, ctx, X, segs = [], segOn = -1, pct = -1, cur = null, typing = null, clockAt = 0;
let geo = null, clicks = [], rate = 1, dose = 0.2, doseAt = 0;

function row(cls, ts, name, ok) {
	const r = el('div', `row ${cls || ''}`);
	r.append(el('span', 'ts', ts), el('span', 'nm', name), el('span', 'dots'), el('span', 'ok', ok || ''));
	const log = q('.log');
	log.appendChild(r);
	while (log.children.length > 18) log.firstChild.remove();
	return r;
}

// a line types itself in (the page's own thread: it does not wait for the game)
function typeInto(span, text) {
	typing = { span, text, i: 0, acc: 0 };
	span.textContent = '';
}

function setLevel(info) {
	q('.kind').textContent = info.kind + (info.save ? ` · ${info.save}` : '');
	q('.title').textContent = info.title || ctx.T().unknown_level;
	q('.line').textContent = info.line;
	rate = HOT[info.id] || 1;
}

function drawGeiger(t, dt) {
	if (!geo) return;
	const c = geo.canvas;
	const w = c.clientWidth | 0, h = c.clientHeight | 0;
	if (!w || !h) return;
	if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
	// new clicks: Poisson, a few a second, bursts now and then
	const burst = Math.sin(t / 1700) > 0.86 ? 4 : 1;
	let n = (dt / 1000) * 3.2 * rate * burst;
	while (n > 0) { if (Math.random() < Math.min(n, 1)) clicks.push({ x: w, a: 0.5 + Math.random() * 0.5 }); n -= 1; }
	const speed = w / 2600 * dt;
	clicks = clicks.filter((k) => (k.x -= speed) > -4);
	geo.clearRect(0, 0, w, h);
	geo.strokeStyle = 'rgba(167, 220, 162, 0.25)';
	geo.beginPath(); geo.moveTo(0, h - 3.5); geo.lineTo(w, h - 3.5); geo.stroke();
	geo.strokeStyle = '#a7dca2';
	geo.lineWidth = 1.5;
	geo.beginPath();
	for (const k of clicks) { geo.moveTo(k.x, h - 3); geo.lineTo(k.x + 1, h - 3 - (h - 8) * k.a); geo.lineTo(k.x + 2.5, h - 3); }
	geo.stroke();
	if (t - doseAt > 400) {
		doseAt = t;
		dose = 0.12 * rate + clicks.length * 0.004 * rate + Math.random() * 0.03;
		q('.gv').textContent = `${dose.toFixed(2)} ${X.unit}`;
	}
}

export default {
	tipMs: 9000,
	mount(root, c) {
		ctx = c;
		q = ctx.build(root, HTML);
		const segBox = q('.segs');
		for (let i = 0; i < SEGS; i++) segBox.appendChild(el('i'));
		segs = [...segBox.children];
		geo = q('.geiger canvas').getContext('2d');
		ctx.fx.attach(root, root.firstChild);
		ctx.fx.setMode('emission', { k: 0.5, tint: [0.55, 0.12, 0.05] });
	},
	begin(info) {
		X = TEXTS[ctx.lang] || TEXTS.eng;
		q('.os').textContent = X.os;
		q('.net').textContent = X.net;
		q('.brand').textContent = X.brand;
		q('.gl').textContent = X.dose;
		q('.noimg').textContent = X.cam;
		q('.press').textContent = '';
		q('.msgs').textContent = '';
		q('.log').textContent = '';
		const img = q('.cam img');
		img.classList.remove('on');
		segs.forEach((s) => s.className = '');
		segOn = -1; pct = -1; cur = null; typing = null; clicks = [];
		const lcd = q('.lcd');
		lcd.classList.remove('boot'); void lcd.offsetWidth; lcd.classList.add('boot');
		X.boot.forEach((b, i) => row('sys', stamp(i * 37), b));
		setLevel(info);
		ctx.fx.setMode('emission', { k: 0.5 });
	},
	level: setLevel,
	art(url) {
		const img = q('.cam img');
		img.src = url;
		img.classList.add('on');
		q('.noimg').textContent = '';
	},
	stage({ s, title, ms }) {
		if (cur) { cur.classList.remove('cur'); cur.querySelector('.ok').textContent = X.ok; }
		cur = row('cur', stamp(ms), '', s === 'ready' ? X.ok : '');
		typeInto(cur.querySelector('.nm'), title);
		if (s === 'ready') { cur.classList.remove('cur'); cur = null; }
		else cur.querySelector('.ok').appendChild(el('span', 'cursor'));
		q('.sn').textContent = title;
	},
	tip(tip) {
		swapCard(q('.msgs'), (card) => {
			const h = el('div', 'mh');
			h.append(el('span', 'env', '✉'), el('span', '', `${X ? X.msg : ''} · ${tip.head}`));
			card.append(h, el('div', 'mt', tip.text));
		});
	},
	wait(text) { q('.press').textContent = text; },
	frame(t, dt, p) {
		if (typing) {
			typing.acc += dt * 0.07;                     // ~70 characters a second
			const n = Math.min(typing.text.length, Math.floor(typing.acc));
			if (n !== typing.i) { typing.i = n; typing.span.textContent = typing.text.slice(0, n); }
			if (n >= typing.text.length) typing = null;
		}
		const on = Math.floor(p * SEGS + 1e-6);
		if (on !== segOn) {
			segOn = on;
			segs.forEach((s, i) => { s.className = i < on ? 'on' : i === on && p < 1 ? 'cur' : ''; });
		}
		const v = Math.floor(p * 100 + 1e-6);
		if (v !== pct) { pct = v; q('.pct').textContent = `${v}%`; }
		if (t - clockAt > 500) {
			clockAt = t;
			q('.clock').textContent = new Date().toTimeString().slice(0, 8);
		}
		drawGeiger(t, dt);
	},
	outro() { return 700; },
};
