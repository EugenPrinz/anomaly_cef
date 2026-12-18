// [ext:webui] loading_screen, theme "zone": the game's own frame, the level picture with a slow camera push, WebGL
// fog over the picture, dust, the bar in the groove of the frame, tip cards in the lower plate.

import { swapCard, el, dust } from '../ui.js';

const HTML = `
<div class="side side--l"></div><div class="side side--r"></div>
<div class="stage">
	<div class="bg"></div>
	<div class="win">
		<div class="glow"></div>
		<img class="art a" alt=""><img class="art b" alt="">
		<div class="scan"></div>
		<div class="shade"></div>
		<div class="level"><div class="kind"></div><div class="title"></div><div class="line"></div><div class="save"></div></div>
		<div class="press"></div>
	</div>
	<div class="status">
		<svg class="spinner" viewBox="-50 -50 100 100" aria-hidden="true">
			<circle r="46" class="ring"/>
			<path class="blade" d="M0,-9 L-17,-38 A40,40 0 0 1 17,-38 Z"/>
			<path class="blade" d="M0,-9 L-17,-38 A40,40 0 0 1 17,-38 Z" transform="rotate(120)"/>
			<path class="blade" d="M0,-9 L-17,-38 A40,40 0 0 1 17,-38 Z" transform="rotate(240)"/>
			<circle r="6" class="hub"/>
		</svg>
		<span class="stage-text"></span><span class="pct"></span>
	</div>
	<div class="bar"><div class="fill"></div><div class="head"></div></div>
	<div class="tips"></div>
	<div class="version"></div>
</div>
<div class="dust"></div>`;

let q, ctx, arts, front = 0, pct = -1;

function setLevel(info) {
	q('.kind').textContent = info.kind;
	q('.title').textContent = info.title || ctx.T().unknown_level;
	q('.line').textContent = info.line;
	q('.save').textContent = info.save ? `«${info.save}»` : '';
	q('.level').classList.add('on');
}

export default {
	tipMs: 10000,
	mount(root, c) {
		ctx = c;
		q = ctx.build(root, HTML);
		arts = [q('.art.a'), q('.art.b')];
		dust(q('.dust'), 18);
		ctx.fx.attach(q('.win'), q('.shade'));
		ctx.fx.setMode('fog', { k: 0.55, tint: [0.78, 0.74, 0.66] });
	},
	begin(info) {
		arts.forEach((a) => a.classList.remove('on'));
		q('.tips').textContent = '';
		q('.press').textContent = '';
		q('.version').textContent = '';
		pct = -1;
		ctx.fx.setMode('fog', { k: 0.55 });
		setLevel(info);
	},
	level: setLevel,
	art(url) {
		const img = arts[1 - front];
		img.src = url;
		img.classList.add('on');
		arts[front].classList.remove('on');
		front = 1 - front;
	},
	stage({ title }) {
		const s = q('.stage-text');
		s.textContent = title;
		s.classList.add('fresh');
		requestAnimationFrame(() => requestAnimationFrame(() => s.classList.remove('fresh')));
	},
	tip(tip) {
		swapCard(q('.tips'), (card) => {
			card.append(el('div', 'tip-head', tip.head), el('div', 'tip-text', tip.text));
		});
	},
	header(text) { q('.version').textContent = text; },
	wait(text) { q('.press').textContent = text; },
	frame(t, dt, p) {
		q('.bar').style.setProperty('--progress', p.toFixed(4));
		const v = Math.floor(p * 100 + 1e-6);
		if (v !== pct) { pct = v; q('.pct').textContent = `${v}%`; }
	},
	outro() { return 600; },
};
