// item_view: the hands on the model - the mouse, the inertia, the leader lines. One animation loop that runs only while
// something moves; each step sends the camera to Lua with the page frame that shows the lines for it.
import { bridge, h, clamp } from '/kit/js/kit.js';
import { look, bounds, outline, home, PITCH_MAX } from './camera.js';

const TURN = 0.24;        // degrees a px
const FRICTION = 10;      // of the inertia, 1/s
const COAST = 180;        // its speed at most, degrees/s: up to 18 degrees after the release (a gun must not turn over)
const FOLLOW = 16;        // how fast the camera comes to its target, 1/s
const BOX_FOLLOW = 12;    // the same for the boxes of the parts
const GAP = 26;           // between a box and the model, px

export class Stage {
	constructor() {
		this.el = h('div', { class: 'iv-stage' });
		this.lines = h('div', { class: 'iv-lines', 'aria-hidden': 'true' });
		this.info = null;       // the model: { size, anchors, tan, fill, backend }
		this.free = { x: 0, y: 0, w: 1, h: 1 };
		this.cam = null;        // what is on the screen
		this.goal = null;       // where it goes
		this.v = { yaw: 0, pitch: 0 };
		this.spin = false;
		this.view = null;
		this.callouts = new Map();  // id -> { box: element, line, dot, anchor }
		this.onboxes = null;    // the boxes of the parts moved
		this.onmove = null;     // after each step (the counter: the area of the model)
		this.raf = 0;
		this.last = 0;
		this.moved = true;
		this.hold = false;
		this.bind();
	}

	bind() {
		let drag = null;
		this.el.addEventListener('contextmenu', (e) => e.preventDefault());
		this.el.addEventListener('pointerdown', (e) => {
			if (!this.goal || (e.button !== 0 && e.button !== 1 && e.button !== 2)) return;
			e.preventDefault();
			this.el.setPointerCapture(e.pointerId);
			drag = { id: e.pointerId, pan: e.button !== 0, x: e.clientX, y: e.clientY, t: performance.now(), vx: 0, vy: 0 };
			this.v.yaw = this.v.pitch = 0;
			this.hold = true;
			this.el.classList.add(drag.pan ? 'is-pan' : 'is-turn');
		});
		this.el.addEventListener('pointermove', (e) => {
			if (!drag || e.pointerId !== drag.id) return;
			const dx = e.clientX - drag.x, dy = e.clientY - drag.y, now = performance.now();
			const dt = Math.max(1, now - drag.t) / 1000;
			drag.x = e.clientX; drag.y = e.clientY; drag.t = now;
			if (drag.pan) {
				this.goal.x = clamp(this.goal.x + dx, -innerWidth / 2, innerWidth / 2);
				this.goal.y = clamp(this.goal.y + dy, -innerHeight / 2, innerHeight / 2);
			} else {
				this.goal.yaw -= dx * TURN;
				this.goal.pitch = clamp(this.goal.pitch - dy * TURN, -PITCH_MAX, PITCH_MAX);
				const k = Math.min(1, dt * 20);
				drag.vx += (-dx * TURN / dt - drag.vx) * k;
				drag.vy += (-dy * TURN / dt - drag.vy) * k;
			}
			this.wake();
		});
		const up = (e) => {
			if (!drag || e.pointerId !== drag.id) return;
			// held still before the release: no inertia
			if (!drag.pan && performance.now() - drag.t < 70) this.v = { yaw: clamp(drag.vx, -COAST, COAST), pitch: clamp(drag.vy, -COAST / 2, COAST / 2) };
			drag = null;
			this.hold = false;
			this.el.classList.remove('is-pan', 'is-turn');
			this.wake();
		};
		this.el.addEventListener('pointerup', up);
		this.el.addEventListener('pointercancel', up);
		this.el.addEventListener('dblclick', () => this.reset());
		this.el.addEventListener('wheel', (e) => {
			if (!this.goal) return;
			e.preventDefault();
			this.zoom(Math.exp(clamp(e.deltaY, -240, 240) * 0.0016), e.clientX, e.clientY);
		}, { passive: false });
		addEventListener('resize', () => this.reset(true));
		document.addEventListener('visibilitychange', () => { if (document.hidden) this.sleep(); else { this.moved = true; this.wake(); } });
	}

	// k > 1: farther; the point under the mouse stays there
	zoom(k, cx = innerWidth / 2 + (this.goal?.x ?? 0), cy = innerHeight / 2 + (this.goal?.y ?? 0)) {
		const g = this.goal;
		if (!g) return;
		const dist = clamp(g.dist * k, this.near, this.far);
		const r = g.dist / dist;
		const px = cx - innerWidth / 2, py = cy - innerHeight / 2;
		g.x = clamp(px - (px - g.x) * r, -innerWidth, innerWidth);
		g.y = clamp(py - (py - g.y) * r, -innerHeight, innerHeight);
		g.dist = dist;
		this.wake();
	}

	lens() { return { tan: this.info.tan, fill: this.info.fill, fit: this.info.backend === 'fit' }; }

	// a new model or a new way to draw it; keep: the same thing with another part (its look stays)
	set(info, keep) {
		const tan = this.info?.tan;
		this.info = info && info.size && info.tan ? info : null;
		this.v.yaw = this.v.pitch = 0;
		if (!this.info) { this.cam = this.goal = this.view = null; this.place(); return; }
		const from = keep && this.goal ? { ...this.goal } : null;
		this.reset(true);
		if (from) { this.goal = tan === this.info.tan ? { ...from, dist: clamp(from.dist, this.near, this.far) } : { ...this.goal, yaw: from.yaw, pitch: from.pitch }; this.cam = { ...this.goal }; }
		// the first camera at once, not with a frame: the model never shows with the camera of the last one
		this.first = true;
		this.show();
	}

	reset(now) {
		if (!this.info) return;
		const g = home(this.lens(), this.info.size, this.free, innerWidth, innerHeight, this.info.gun);
		this.near = g.dist * 0.22;
		this.far = g.dist * 2.2;
		// the shortest way back
		if (this.cam) g.yaw += Math.round((this.cam.yaw - g.yaw) / 360) * 360;
		this.v.yaw = this.v.pitch = 0;
		this.goal = g;
		if (now || !this.cam) this.cam = { ...g };
		this.moved = true;
		this.wake();
	}

	setFree(rect) { this.free = rect; }

	setSpin(on) { this.spin = on; this.wake(); }

	wake() {
		if (this.raf || !this.info || document.hidden) return;
		this.last = 0;
		this.raf = requestAnimationFrame((t) => this.step(t));
	}

	sleep() { cancelAnimationFrame(this.raf); this.raf = 0; }

	step(t) {
		this.raf = 0;
		if (!this.info || !this.goal) return;
		const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 1 / 60;
		this.last = t;
		const g = this.goal, c = this.cam, v = this.v;
		if (!this.hold) {
			g.yaw += v.yaw * dt;
			g.pitch = clamp(g.pitch + v.pitch * dt, -PITCH_MAX, PITCH_MAX);
			const f = Math.exp(-FRICTION * dt);
			v.yaw *= f; v.pitch *= f;
			if (Math.abs(v.yaw) < 1.5) v.yaw = 0;
			if (Math.abs(v.pitch) < 1.5) v.pitch = 0;
			if (this.spin) g.yaw += 45 * dt;
		}
		const k = 1 - Math.exp(-FOLLOW * dt);
		const rest = Math.max(Math.abs(g.yaw - c.yaw), Math.abs(g.pitch - c.pitch), Math.abs(g.x - c.x) / 4, Math.abs(g.y - c.y) / 4, Math.abs(g.dist / c.dist - 1) * 100);
		const still = rest < 0.03 && !v.yaw && !v.pitch && !this.spin;
		if (still) Object.assign(c, g);
		else for (const n of ['yaw', 'pitch', 'dist', 'x', 'y']) c[n] += (g[n] - c[n]) * k;
		const moved = !still || rest > 0 || this.moved;
		if (moved) { this.moved = false; this.look(); }
		const boxes = this.follow(dt);
		if (moved || boxes) this.place();
		if (moved) this.tell();
		if (!still || boxes) this.raf = requestAnimationFrame((x) => this.step(x));
	}

	// the camera now: the boxes and the lines, then the message with this frame
	look() { this.view = look(this.cam, this.lens(), this.info.size, innerWidth, innerHeight); }
	show() { this.look(); this.aim(); this.place(); this.tell(); }
	tell() {
		const m = { type: 'item_view.cam', ...this.view.send };
		if (this.first) { this.first = false; bridge.send(m); } else bridge.sendFrame(m, { hold: true });
		this.onmove?.(bounds(this.view, this.info.size, innerWidth, innerHeight));
	}

	// ------------------------------------------------------------------------------------------- the leader lines
	setCallouts(list) {
		const old = new Map([...this.callouts].map(([id, c]) => [id, c.pos]));
		this.lines.replaceChildren();
		this.callouts.clear();
		for (const it of list) {
			const line = h('div', { class: 'iv-line' }), dot = h('div', { class: 'iv-dot' });
			this.lines.append(line, dot);
			this.callouts.set(it.id, { ...it, line, dot, pos: old.get(it.id) ?? null, to: null });
		}
		this.measure();
	}

	// the sizes of the boxes, and their places at once (a new list, a new size of the window)
	measure(again) {
		for (const c of this.callouts.values()) { c.w = c.box.offsetWidth; c.h = c.box.offsetHeight; }
		this.aim();
		for (const c of this.callouts.values()) if (again || !c.pos) c.pos = { ...c.to };
		this.place();
		this.wake();
	}

	// where the boxes go: each over (c.up) or under its part, just outside of the model, two never on one another
	aim() {
		const f = this.free, left = f.x + 8, right = f.x + f.w - 8, top = f.y - 12, bottom = f.y + f.h;
		const hull = this.view && this.info ? outline(this.view, this.info.size) : null;
		for (const up of [true, false]) {
			const row = [...this.callouts.values()].filter((c) => !!c.up === up);
			for (const c of row) {
				const a = this.view && this.info?.anchors?.[c.id];
				c.p = a ? this.view.project(a) : null;
				c.x = clamp((c.p ? c.p.x : f.x + f.w * c.at) - c.w / 2, left, right - c.w);
			}
			// their order changes only when one part is well past the other: no trembling at the crossing
			row.sort((a, b) => (Math.abs(a.x - b.x) < 40 && a.to && b.to ? a.to.x - b.to.x : a.x - b.x));
			for (let i = 1; i < row.length; i++) {
				const over = row[i - 1].x + row[i - 1].w + 12 - row[i].x;
				if (over > 0) { row[i - 1].x -= over / 2; row[i].x += over / 2; }
			}
			for (let i = 0, x = left; i < row.length; x = row[i].x + row[i].w + 12, i++) row[i].x = Math.max(row[i].x, x);
			for (let i = row.length - 1, x = right; i >= 0; x = row[i].x - 12, i--) row[i].x = Math.min(row[i].x, x - row[i].w);
			for (const c of row) {
				const edge = hull && hull(c.x, c.x + c.w, up);
				const y = up ? (edge ?? c.p?.y ?? top) - GAP - c.h : (edge ?? c.p?.y ?? bottom) + GAP;
				c.to = { x: c.x, y: clamp(c.p ? y : up ? top : bottom, top, bottom - c.h) };
			}
		}
	}

	// the boxes on their way; true - not there yet
	follow(dt) {
		this.aim();
		const k = 1 - Math.exp(-BOX_FOLLOW * dt);
		let moving = false;
		for (const c of this.callouts.values()) {
			const dx = c.to.x - c.pos.x, dy = c.to.y - c.pos.y;
			if (Math.abs(dx) < 0.4 && Math.abs(dy) < 0.4) { c.pos = { ...c.to }; continue; }
			c.pos.x += dx * k; c.pos.y += dy * k;
			moving = true;
		}
		return moving;
	}

	highlight(id) { for (const [k, c] of this.callouts) { c.line.classList.toggle('is-on', k === id); c.dot.classList.toggle('is-on', k === id); } }

	place() {
		for (const [id, c] of this.callouts) {
			if (!c.pos) continue;
			c.box.style.transform = `translate(${c.pos.x.toFixed(1)}px, ${c.pos.y.toFixed(1)}px)`;
			const a = this.view && this.info?.anchors?.[id];
			c.line.hidden = c.dot.hidden = !a;
			if (!a) continue;
			const p = this.view.project(a);
			const x = clamp(p.x, c.pos.x + 14, c.pos.x + c.w - 14), y = c.pos.y + (c.up ? c.h : 0);
			const dx = p.x - x, dy = p.y - y;
			c.line.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(4)}rad) scaleX(${Math.hypot(dx, dy).toFixed(1)})`;
			c.dot.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
		}
		this.onboxes?.();
	}
}
