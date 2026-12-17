// hud_fx: the WebGL2 part - one full-screen pass for the screen effects (all of them in one shader, each skipped by
// its uniform when off) and one instanced pass for the drops (blood, rain on the visor). Premultiplied alpha all the
// way: the canvas is composited by Chromium over a transparent page, the engine draws the page over the game.

const VS_FULL = `#version 300 es
out vec2 v_uv;
void main() {
	vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));   // one triangle over the screen
	v_uv = p;
	gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS_FULL = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform vec2 u_res;
uniform float u_t;
uniform vec2 u_shake;
uniform float u_vig, u_heart;                 // damage vignette, heartbeat 0..1
uniform vec4 u_hit[4];                         // x: direction (rad), y: strength, z: has a direction
uniform vec3 u_hitc[4];                        // the colour of each hit
uniform float u_rad, u_click;                  // radiation grain, the Geiger click (1 -> 0)
uniform float u_psy, u_psyFlash, u_psySeed;
uniform float u_stam, u_breath;                // low stamina, the breath 0..1
uniform float u_em, u_emFlash;                 // emission glow, its flash
uniform float u_cond, u_condBreath;            // gas mask condensation, the exhale 0..1

float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
void over(inout vec4 d, vec4 s) { d = s + d * (1.0 - s.a); }

void main() {
	vec2 uv = v_uv + u_shake;
	float asp = u_res.x / u_res.y;
	vec2 q = (uv - 0.5) * 2.0;                 // -1..1, y up
	vec2 qa = vec2(q.x * asp, q.y);            // the same in square units
	float r = length(q * vec2(0.85, 1.0));     // ~1 at the middle of the edges, ~1.3 in the corners
	vec4 c = vec4(0.0);
	// one slow noise for all the effects that want ragged edges or clouds (it was one per effect: 5x the cost)
	bool wantN = u_em > 0.001 || u_cond > 0.001 || u_vig > 0.001 || u_psy > 0.001;
	float n = wantN ? fbm(qa * 2.2 + vec2(u_t * 0.05, -u_t * 0.12)) : 0.5;

	// emission: a red glow of the sky from the top, clouds moving in it, pulses and flashes
	if (u_em > 0.001 || u_emFlash > 0.001) {
		float top = smoothstep(-0.3, 1.0, q.y);
		float cl = n;
		float a = u_em * (top * (0.45 + 0.75 * cl) + 0.35 * smoothstep(0.7, 1.4, r)) * (0.7 + 0.3 * sin(u_t * 2.3)) + u_emFlash * (0.2 + 0.6 * top);
		a = clamp(a, 0.0, 0.85);
		over(c, vec4(vec3(1.0, 0.12, 0.04) * a, a * 0.8));
	}
	// gas mask condensation: fog from below (the breath) and on the rim of the glass
	if (u_cond > 0.001) {
		float d = length((uv - vec2(0.5, -0.12)) * vec2(asp * 0.55, 1.0));
		float fog = (1.0 - smoothstep(0.15, 0.75, d + 0.25 * (n - 0.5))) * (0.25 + 0.75 * u_condBreath);
		fog += smoothstep(0.95, 1.45, r + 0.3 * (n - 0.5)) * 0.55;
		float a = clamp(u_cond * fog, 0.0, 0.85);
		over(c, vec4(vec3(0.82, 0.86, 0.9) * a, a));
	}
	// low stamina: the edges darken with each breath
	if (u_stam > 0.001) {
		float a = u_stam * smoothstep(0.55, 1.35, r) * (0.35 + 0.65 * u_breath);
		over(c, vec4(0.0, 0.0, 0.0, clamp(a * 0.85, 0.0, 0.9)));
	}
	// damage: dark red edges, ragged, beating with the heart
	if (u_vig > 0.001) {
		float e = smoothstep(0.4, 1.35, r + 0.12 * (n - 0.5));
		float a = clamp(u_vig * (0.75 + 0.25 * u_heart) * e, 0.0, 0.95);
		over(c, vec4(vec3(0.3, 0.0, 0.0) * a, a));
	}
	// hits: a flash at the edge on the side the hit came from (0 = ahead = the top of the screen)
	float ang = atan(q.x, q.y);
	for (int i = 0; i < 4; i++) {
		float w = u_hit[i].y;
		if (w < 0.002) continue;
		float side = u_hit[i].z > 0.5 ? pow(max(0.0, cos(ang - u_hit[i].x)), 3.0) : 0.7;
		float e = smoothstep(0.25, 1.25, r);
		float a = clamp(w * side * e, 0.0, 0.9);
		over(c, vec4(u_hitc[i] * a, a * 0.85));
	}
	// radiation: film grain (bigger and brighter with the dose), specks on each Geiger click
	if (u_rad > 0.001) {
		vec2 cell = floor(gl_FragCoord.xy / max(1.0, u_res.y / 720.0));
		float fr = floor(u_t * 30.0);
		float g = h12(cell + fr * vec2(13.1, 7.7)) - 0.5;
		float a = u_rad * (0.07 + 0.2 * u_click) * abs(g) * 2.0;
		vec3 col = g > 0.0 ? vec3(0.85, 1.0, 0.75) : vec3(0.0);
		float speck = step(1.0 - 0.002 * u_rad * (1.0 + 6.0 * u_click), h12(cell * 1.37 + fr));
		over(c, vec4(col * a, a));
		over(c, vec4(vec3(0.9, 1.0, 0.85) * speck * 0.8, speck * 0.8));
		float edge = smoothstep(0.7, 1.4, r) * u_rad * 0.25;
		over(c, vec4(vec3(0.25, 0.3, 0.0) * edge, edge * 0.6));
	}
	// psy: chromatic fringes at the edges (the vignette split in R and B), rings running in, hallucination flashes
	if (u_psy > 0.001 || u_psyFlash > 0.001) {
		float k = 0.05 * (0.4 + u_psy) * (0.7 + 0.3 * sin(u_t * 1.7));
		float base = r + 0.15 * (n - 0.5);
		float eR = smoothstep(0.6, 1.3, base + k);
		float eG = smoothstep(0.6, 1.3, base);
		float eB = smoothstep(0.6, 1.3, base - k);
		float ring = 0.55 + 0.45 * sin(r * 16.0 - u_t * 3.0 + n * 5.0);
		vec3 col = vec3(eR * 0.75, eG * 0.15, eB * 0.95) * ring;
		float a = clamp(u_psy * max(eR, eB) * ring * 0.8, 0.0, 0.85);
		over(c, vec4(col * u_psy * 0.8, a));
		if (u_psyFlash > 0.001) {
			float f = u_psyFlash;
			// shadows of things that are not there: dark shapes creeping in from the edges, the centre stays clear
			float shapes = smoothstep(0.56, 0.62, fbm(qa * 2.2 + u_psySeed * 13.0 + vec2(0.0, u_t * 0.2))) * smoothstep(0.45, 1.15, r);
			over(c, vec4(vec3(0.75, 0.65, 1.0) * f * 0.3, f * 0.3));
			over(c, vec4(0.0, 0.0, 0.0, shapes * f * 0.6));
		}
	}
	o = c;
}`;

// the drops: a quad per drop (6 vertices from gl_VertexID), per instance: rect (centre uv, half size in screen
// heights) and params (type, alpha, dryness, seed). Types: 0 a blood drop, 1 a blood streak (the head at the bottom),
// 2 a rain drop, 3 a rain drop sliding down with its trail.
const VS_DROP = `#version 300 es
layout(location = 0) in vec4 a_rect;
layout(location = 1) in vec4 a_p;
uniform float u_asp;
out vec2 v_l;
out vec4 v_p;
out vec2 v_wh;
void main() {
	int id = gl_VertexID;
	vec2 cr = vec2((id == 1 || id == 2 || id == 4) ? 1.0 : -1.0, (id == 2 || id == 4 || id == 5) ? 1.0 : -1.0);
	v_l = cr;
	v_p = a_p;
	v_wh = a_rect.zw;
	vec2 pos = a_rect.xy + cr * vec2(a_rect.z / u_asp, a_rect.w);
	gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS_DROP = `#version 300 es
precision highp float;
in vec2 v_l;
in vec4 v_p;
in vec2 v_wh;
out vec4 o;
void main() {
	float type = v_p.x, al = v_p.y, dry = v_p.z, seed = v_p.w;
	vec2 l = v_l;
	float hw = v_wh.y / max(v_wh.x, 1e-4);      // the quad's height in its widths
	if (type < 1.5) {
		float d;
		if (type < 0.5) {
			float an = atan(l.y, l.x);
			d = length(l) / (0.8 + 0.1 * sin(an * 3.0 + seed * 20.0) + 0.07 * sin(an * 7.0 + seed * 9.0));
		} else {
			float y = l.y * 0.5 + 0.5;              // 0 bottom .. 1 top
			float wdt = mix(0.75, 0.3, y) * (0.85 + 0.15 * sin(y * 11.0 + seed * 30.0));
			float py = (l.y + 1.0) * hw - 1.0;      // in widths from the bottom, the head round at py = 0
			d = min(abs(l.x) / wdt + smoothstep(0.75, 1.0, y), length(vec2(l.x, py)) / 0.95);
		}
		float a = (1.0 - smoothstep(0.82, 1.0, d)) * al * mix(0.92, 0.55, dry);
		vec3 col = mix(vec3(0.42, 0.0, 0.0), vec3(0.15, 0.02, 0.01), dry);
		col *= mix(1.0, 0.5, smoothstep(0.45, 1.0, d));                    // the rim darker
		float hl = (1.0 - dry) * (1.0 - smoothstep(0.0, 0.22, length(l - vec2(-0.3, 0.35)))) * 0.55;
		o = vec4(col * a + vec3(hl) * a, a);
	} else {
		float d, trail = 0.0;
		if (type < 2.5) {
			d = length(l * vec2(1.0, 0.92));
		} else {
			float py = (l.y + 1.0) * hw - 1.0;
			d = length(vec2(l.x, py));
			trail = (1.0 - smoothstep(0.15, 0.35, abs(l.x))) * step(1.0, py) * (1.0 - (l.y * 0.5 + 0.5)) * 0.6;
		}
		float body = 1.0 - smoothstep(0.85, 1.0, d);
		float rim = smoothstep(0.55, 0.92, d) * body;
		float lit = (1.0 - smoothstep(0.0, 0.3, length(l - vec2(-0.28, 0.32)))) * body;
		float low = smoothstep(0.0, -0.8, l.y) * body;                         // light gathers at the bottom
		float a = clamp((0.1 * body + 0.35 * rim + 0.15 * trail) * al, 0.0, 1.0);
		vec3 col = vec3(0.05, 0.06, 0.07) * rim + vec3(0.7, 0.75, 0.8) * (0.08 * body + 0.25 * low) + vec3(0.8, 0.85, 0.9) * 0.15 * trail;
		float sp = lit * 0.7 * al;
		o = vec4(col * al + vec3(sp), a + sp * 0.5);
	}
}`;

export const MAX_DROPS = 384;

function shader(gl, type, src) {
	const s = gl.createShader(type);
	gl.shaderSource(s, src);
	gl.compileShader(s);
	if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`hud_fx: shader: ${gl.getShaderInfoLog(s)}`);
	return s;
}
function program(gl, vs, fs) {
	const p = gl.createProgram();
	gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, vs));
	gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fs));
	gl.linkProgram(p);
	if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`hud_fx: link: ${gl.getProgramInfoLog(p)}`);
	const u = {};
	const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
	for (let i = 0; i < n; i++) {
		const info = gl.getActiveUniform(p, i);
		const name = info.name.replace(/\[0\]$/, '');
		u[name] = gl.getUniformLocation(p, info.name);
	}
	return { p, u };
}

// -> { draw(frame), clear(), resize(w, h), gpuMs(), info } | throws when WebGL2 is not there
export function createRenderer(canvas) {
	const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
		preserveDrawingBuffer: false, powerPreference: 'high-performance', desynchronized: false });
	if (!gl) throw new Error('hud_fx: no WebGL2');
	const full = program(gl, VS_FULL, FS_FULL);
	const drop = program(gl, VS_DROP, FS_DROP);
	const vaoFull = gl.createVertexArray();
	const vaoDrop = gl.createVertexArray();
	const buf = gl.createBuffer();
	const inst = new Float32Array(MAX_DROPS * 8);
	gl.bindVertexArray(vaoDrop);
	gl.bindBuffer(gl.ARRAY_BUFFER, buf);
	gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
	gl.vertexAttribDivisor(0, 1);
	gl.enableVertexAttribArray(1);
	gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
	gl.vertexAttribDivisor(1, 1);
	gl.bindVertexArray(null);
	gl.disable(gl.DEPTH_TEST);
	gl.enable(gl.BLEND);
	gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
	gl.clearColor(0, 0, 0, 0);

	// GPU time when Chromium gives it (usually not: the timer query is off for pages); the result comes frames later
	const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
	const queries = [];
	let gpuSum = 0, gpuN = 0;
	function pollQueries() {
		while (queries.length) {
			const q = queries[0];
			if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
			if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) { gpuSum += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gpuN++; }
			gl.deleteQuery(q);
			queries.shift();
		}
	}

	const hitDir = new Float32Array(16);
	const hitCol = new Float32Array(12);

	function draw(f) {
		let q = null;
		if (tq && queries.length < 8) { q = gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT, q); }
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.clear(gl.COLOR_BUFFER_BIT);
		if (f.drops.n > 0) {
			const n = Math.min(MAX_DROPS, f.drops.n);
			gl.useProgram(drop.p);
			gl.uniform1f(drop.u.u_asp, canvas.width / canvas.height);
			gl.bindBuffer(gl.ARRAY_BUFFER, buf);
			gl.bufferSubData(gl.ARRAY_BUFFER, 0, f.drops.data, 0, n * 8);
			gl.bindVertexArray(vaoDrop);
			gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
		}
		if (f.screen) {
			const u = full.u;
			gl.useProgram(full.p);
			gl.bindVertexArray(vaoFull);
			gl.uniform2f(u.u_res, canvas.width, canvas.height);
			gl.uniform1f(u.u_t, f.t);
			gl.uniform2f(u.u_shake, f.shake[0], f.shake[1]);
			gl.uniform1f(u.u_vig, f.vig);
			gl.uniform1f(u.u_heart, f.heart);
			for (let i = 0; i < 4; i++) {
				const h = f.hits[i];
				hitDir.set(h ? [h.dir, h.w, h.hasDir ? 1 : 0, 0] : [0, 0, 0, 0], i * 4);
				hitCol.set(h ? h.col : [0, 0, 0], i * 3);
			}
			gl.uniform4fv(u.u_hit, hitDir);
			gl.uniform3fv(u.u_hitc, hitCol);
			gl.uniform1f(u.u_rad, f.rad);
			gl.uniform1f(u.u_click, f.click);
			gl.uniform1f(u.u_psy, f.psy);
			gl.uniform1f(u.u_psyFlash, f.psyFlash);
			gl.uniform1f(u.u_psySeed, f.psySeed);
			gl.uniform1f(u.u_stam, f.stam);
			gl.uniform1f(u.u_breath, f.breath);
			gl.uniform1f(u.u_em, f.em);
			gl.uniform1f(u.u_emFlash, f.emFlash);
			gl.uniform1f(u.u_cond, f.cond);
			gl.uniform1f(u.u_condBreath, f.condBreath);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		}
		if (q) { gl.endQuery(tq.TIME_ELAPSED_EXT); queries.push(q); }
		if (tq) pollQueries();
	}
	function clear() {
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.clear(gl.COLOR_BUFFER_BIT);
	}
	function gpuMs(reset) {
		const v = gpuN ? gpuSum / gpuN : null;
		if (reset) { gpuSum = 0; gpuN = 0; }
		return v;
	}
	const dbg = gl.getExtension('WEBGL_debug_renderer_info');
	const info = {
		renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
		gpuTimer: !!tq,
	};
	return { draw, clear, gpuMs, info, gl };
}
