// hud_fx: the displacement map the engine distorts the game image by (game.screen.displace, see engine.js).
// The kit opens this page in a small hidden view; the engine reads it as R,G = uv offset (0.5 = none), B = blur,
// A = mask. Straight alpha (premultipliedAlpha: false): the offsets must survive where the mask is weak.
// What it shows:
//   psy      - rings running in from the edges, the edge wobbling (a real ripple of the game image), blur at the edge
//   emission - heat shimmer in the upper part of the screen
// Data: the fx page sends { psy, em } over BroadcastChannel('hud_fx') (same origin, same browser profile); without it
// the CSS variables --psy / --emission that webui_bridge puts on every view.
const canvas = document.getElementById('map');
const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, preserveDrawingBuffer: false });

const VS = `#version 300 es
out vec2 v_uv;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); v_uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform float u_t, u_psy, u_em, u_asp;
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
void main() {
	vec2 q = (v_uv - 0.5) * 2.0;
	float r = length(q * vec2(0.85, 1.0));
	vec2 dir = r > 0.001 ? q / r : vec2(0.0);
	vec2 off = vec2(0.0);
	float blur = 0.0, mask = 0.0;
	if (u_psy > 0.001) {
		float edge = smoothstep(0.35, 1.2, r);
		float ring = sin(r * 14.0 - u_t * 2.6 + vn(q * 3.0 + u_t * 0.3) * 3.0);
		off += dir * ring * 0.035 * u_psy * edge;
		blur += edge * u_psy * 0.6;
		mask = max(mask, edge * u_psy);
	}
	if (u_em > 0.001) {
		float top = smoothstep(0.0, 0.9, q.y);
		vec2 n = vec2(vn(vec2(q.x * 6.0 * u_asp, q.y * 4.0 - u_t * 2.0)), vn(vec2(q.x * 6.0 * u_asp + 7.0, q.y * 4.0 - u_t * 2.3))) - 0.5;
		off += n * 0.02 * u_em * top;
		mask = max(mask, top * u_em);
	}
	o = vec4(0.5 + clamp(off, -0.5, 0.5), clamp(blur, 0.0, 1.0), clamp(mask, 0.0, 1.0));
}`;

function prog() {
	const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
	const p = gl.createProgram();
	gl.attachShader(p, mk(gl.VERTEX_SHADER, VS));
	gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS));
	gl.linkProgram(p);
	if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
	return p;
}

const want = { psy: 0, em: 0 };
let fromChannel = false;
try {
	const ch = new BroadcastChannel('hud_fx');
	ch.onmessage = (e) => { const d = e.data || {}; if (d.type !== 'map') return; fromChannel = true; want.psy = +d.psy || 0; want.em = +d.em || 0; wake(); };
} catch { /* no channel: the CSS variables */ }
const cssVar = (n) => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)); return Number.isFinite(v) ? v : 0; };
new MutationObserver(() => {
	if (fromChannel) return;
	want.psy = Math.min(1, cssVar('--psy') * 1.4);
	want.em = cssVar('--emission') > 0.5 ? 0.6 : 0;
	wake();
}).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

let p = null, u = {}, raf = 0, last = 0, t = 0;
const cur = { psy: 0, em: 0 };
if (gl) {
	try {
		p = prog();
		for (const n of ['u_t', 'u_psy', 'u_em', 'u_asp']) u[n] = gl.getUniformLocation(p, n);
		gl.disable(gl.BLEND);
		gl.clearColor(0.5, 0.5, 0, 0);
	} catch (e) { console.error(`hud_fx map: ${e.message || e}`); p = null; }
}
function wake() { if (!raf && p) { last = performance.now(); raf = requestAnimationFrame(frame); } }
function frame(now) {
	raf = 0;
	const dt = Math.min(0.1, (now - last) / 1000);
	last = now;
	t += dt;
	for (const k of ['psy', 'em']) cur[k] += (want[k] - cur[k]) * (1 - Math.exp(-dt * 2));
	const w = Math.round(innerWidth * (window.devicePixelRatio || 1)), h = Math.round(innerHeight * (window.devicePixelRatio || 1));
	if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
	gl.viewport(0, 0, canvas.width, canvas.height);
	gl.clear(gl.COLOR_BUFFER_BIT);
	const live = cur.psy > 0.003 || cur.em > 0.003 || want.psy > 0 || want.em > 0;
	if (live) {
		gl.useProgram(p);
		gl.uniform1f(u.u_t, t);
		gl.uniform1f(u.u_psy, cur.psy);
		gl.uniform1f(u.u_em, cur.em);
		gl.uniform1f(u.u_asp, canvas.width / canvas.height);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		raf = requestAnimationFrame(frame);
	}
}
wake();
// a plain browser: ?psy=0.8&em=0.5 shows the map as colours
const P = new URLSearchParams(location.search);
if (P.get('psy') || P.get('em')) { want.psy = +P.get('psy') || 0; want.em = +P.get('em') || 0; fromChannel = true; document.body.style.background = '#808000'; wake(); }
