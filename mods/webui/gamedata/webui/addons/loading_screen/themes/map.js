// [ext:webui] loading_screen, theme "map": the global map of the game. The camera hovers over where the player
// comes from (the last level on a transition, else the southern entry of the Zone), flies to the level once the engine
// names it, and keeps drifting; the route is drawn as the load goes, a dot rides its head; WebGL contour lines spread
// out from the screen center. The camera moves by a transform per frame of the page (its own thread).

import { swapCard, el } from '../ui.js';
import { LEVELS, MAP } from '../levels.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const HTML = `
<canvas class="ground"></canvas>
<div class="world"><svg class="route" viewBox="0 0 ${MAP.w} ${MAP.h}" preserveAspectRatio="none"></svg></div>
<div class="sweep"></div>
<div class="grid"></div>
<div class="cross"></div>
<div class="hud">
	<div class="lv"><div class="kind"></div><div class="title"></div><div class="line"></div><div class="route-txt"></div><div class="save"></div></div>
	<div class="coords"></div>
	<div class="tips"></div>
	<div class="press"></div>
	<div class="bottom"><div class="st"><span class="sn"></span><span class="pct"></span></div><div class="bar"><i></i></div></div>
</div>`;

const ENTRY = [470, 2600];          // the southern edge of the map: the way into the Zone
let q, ctx, world, svg, path, ghost, dot, rects = {}, info = null, pct = -1, coordsAt = 0;
let cam = { x: ENTRY[0], y: ENTRY[1], z: 1 }, from = null, to = null, flyT0 = 0, FLY = 5200, len = 0;
let start = ENTRY, end = null;

// the map with its toning, once for the life of the page; the camera takes its part of it for the canvas
let ground = null, groundCtx = null, mapPicture = null, mapAsked = false;
function loadMap() {
	if (mapAsked) return;
	mapAsked = true;
	const img = new Image();
	img.onload = () => {
		const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight), g = c.getContext('2d');
		g.filter = 'sepia(0.35) saturate(0.7) brightness(0.62) contrast(1.1)';
		g.drawImage(img, 0, 0);
		mapPicture = c;
		if (world) place();
	};
	img.onerror = () => { mapAsked = false; };
	img.src = '/tex/ui/ui_global_map.png';
}
function drawGround() {
	if (!mapPicture) return;
	const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio);
	if (ground.width !== w || ground.height !== h) { ground.width = w; ground.height = h; }
	const kx = mapPicture.width / MAP.w, ky = mapPicture.height / MAP.h;
	const vw = innerWidth / cam.z, vh = innerHeight / cam.z;
	groundCtx.fillStyle = '#080806';
	groundCtx.fillRect(0, 0, w, h);
	groundCtx.imageSmoothingQuality = 'medium';
	groundCtx.drawImage(mapPicture, (cam.x - vw / 2) * kx, (cam.y - vh / 2) * ky, vw * kx, vh * ky, 0, 0, w, h);
}

// the map always fills the width of the screen (it is narrow: 1024 x 2634)
const minZoom = () => innerWidth / MAP.w * 1.02;
const center = (r) => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function zoomFor(r) {
	const h = Math.max(140, r ? Math.max(r[3] - r[1], (r[2] - r[0]) * innerHeight / innerWidth) : 300);
	return Math.min(Math.max(innerHeight * 0.42 / h, minZoom()), 6);
}

function buildRects() {
	for (const id in LEVELS) {
		const L = LEVELS[id];
		if (!L.rect || id === 'fake_start') continue;
		const [x1, y1, x2, y2] = L.rect;
		const d = el('div', `rect${x2 - x1 < 4 ? ' pt' : ''}`);
		d.style.cssText = `left:${x1}px;top:${y1}px;width:${Math.max(0, x2 - x1)}px;height:${Math.max(0, y2 - y1)}px`;
		d.appendChild(el('div', 'nm', (L.name[ctx.lang] || L.name.eng)));
		world.appendChild(d);
		rects[id] = d;
	}
}

function setRoute() {
	const a = start, b = end || start;
	// a gentle bend, to the side of the straight line, like a path that keeps to the roads
	const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
	const dx = b[0] - a[0], dy = b[1] - a[1];
	const bend = 0.18;
	const d = `M${a[0]},${a[1]} Q${mx - dy * bend},${my + dx * bend} ${b[0]},${b[1]}`;
	path.setAttribute('d', d);
	ghost.setAttribute('d', d);
	len = path.getTotalLength() || 1;
	path.style.strokeDasharray = `${len}`;
}

function showLevel(i) {
	info = i;
	q('.kind').textContent = i.kind;
	q('.title').textContent = i.title || ctx.T().unknown_level;
	q('.line').textContent = i.line;
	q('.save').textContent = i.save ? `«${i.save}»` : '';
	q('.route-txt').textContent = i.prevTitle ? `${i.prevTitle}  →  ${i.title}` : '';
	for (const id in rects) rects[id].className = rects[id].className.replace(/ (target|prev)/g, '');
	if (rects[i.id]) rects[i.id].className += ' target';
	if (i.prev && rects[i.prev]) rects[i.prev].className += ' prev';
	start = i.prevRect ? center(i.prevRect) : ENTRY;
	if (i.rect) {
		const e = center(i.rect);
		if (!end || e[0] !== end[0] || e[1] !== end[1]) {
			end = e;
			from = { ...cam };
			to = { x: e[0], y: e[1], z: zoomFor(i.rect) };
			flyT0 = performance.now();
		}
	}
	setRoute();
}

function place() {
	const half = innerWidth / 2 / cam.z;
	cam.x = Math.min(Math.max(cam.x, half), MAP.w - half);
	drawGround();
	world.style.transform = `translate(${innerWidth / 2 - cam.x * cam.z}px, ${innerHeight / 2 - cam.y * cam.z}px) scale(${cam.z})`;
	world.style.setProperty('--iz', (1 / cam.z).toFixed(4));
}

export default {
	tipMs: 10000,
	mount(root, c) {
		ctx = c;
		q = ctx.build(root, HTML);
		world = q('.world');
		ground = q('canvas.ground');
		groundCtx = ground.getContext('2d', { alpha: false });
		loadMap();
		svg = q('svg.route');
		ghost = document.createElementNS(SVGNS, 'path'); ghost.setAttribute('class', 'ghost');
		path = document.createElementNS(SVGNS, 'path'); path.setAttribute('class', 'path');
		dot = document.createElementNS(SVGNS, 'circle'); dot.setAttribute('class', 'dot'); dot.setAttribute('r', '5');
		svg.append(ghost, path, dot);
		buildRects();
		ctx.fx.attach(root, q('.sweep'));
		ctx.fx.setMode('contour', { k: 0.75, tint: [0.91, 0.69, 0.29], focus: [0.5, 0.5], reveal: 0.1 });
	},
	begin(i) {
		pct = -1; end = null; to = null;
		q('.tips').textContent = '';
		q('.press').textContent = '';
		start = i.prevRect ? center(i.prevRect) : ENTRY;
		cam = { x: start[0], y: start[1] - 60, z: Math.max(zoomFor(i.prevRect || null) * 0.8, minZoom()) };
		showLevel(i);
		ctx.fx.setMode('contour', { k: 0.75, reveal: 0.1 });
		place();
	},
	level: showLevel,
	stage({ title }) { q('.sn').textContent = title; },
	tip(tip) {
		swapCard(q('.tips'), (card) => card.append(el('div', 'th', tip.head), el('div', 'tt', tip.text)));
	},
	wait(text) { q('.press').textContent = text; },
	frame(t, dt, p) {
		if (to) {
			const k = Math.min((t - flyT0) / FLY, 1), e = ease(k);
			const arc = Math.sin(Math.PI * k) * 0.45;     // zoom out mid-flight
			cam.x = from.x + (to.x - from.x) * e;
			cam.y = from.y + (to.y - from.y) * e;
			cam.z = Math.max((from.z + (to.z - from.z) * e) * (1 - arc), minZoom());
			if (k >= 1) { from = null; to = null; cam.drift = t; }
		} else {
			cam.z *= 1 + dt * 0.000006;                   // a slow push in
			cam.y -= dt * 0.002;
		}
		place();
		// the route: drawn up to the progress, a dot at its head
		const at = len * p;
		path.style.strokeDashoffset = `${len - at}`;
		if (len > 1) {
			const pt = path.getPointAtLength(at);
			dot.setAttribute('cx', pt.x.toFixed(1));
			dot.setAttribute('cy', pt.y.toFixed(1));
			dot.setAttribute('r', (5 / cam.z * 1.6).toFixed(2));
		}
		// the contour lines spread from where the target is on the screen (the camera may stop at the map's edge)
		const f = end || start;
		ctx.fx.set({ reveal: 0.08 + p * 0.95, focus: [
			(innerWidth / 2 + (f[0] - cam.x) * cam.z) / innerWidth, (innerHeight / 2 + (f[1] - cam.y) * cam.z) / innerHeight] });
		q('.bar').style.setProperty('--progress', p.toFixed(4));
		const v = Math.floor(p * 100 + 1e-6);
		if (v !== pct) { pct = v; q('.pct').textContent = `${v}%`; }
		if (t - coordsAt > 120) {
			coordsAt = t;
			// the map spans roughly 51.18..51.45 N, 29.95..30.20 E (the real Zone, near enough)
			const lat = 51.45 - (cam.y / MAP.h) * 0.27, lon = 29.95 + (cam.x / MAP.w) * 0.25;
			const box = q('.coords');
			box.textContent = '';
			const line = (k, v) => { const d = el('div', '', `${k} `); d.appendChild(el('b', '', v)); return d; };
			box.append(line('N', `${lat.toFixed(5)}°`), line('E', `${lon.toFixed(5)}°`), line('ZOOM', `×${cam.z.toFixed(2)}`));
		}
	},
	outro() { return 700; },
};
