// [ext:webui] loading_screen: one WebGL2 pass at half resolution behind / over a theme (fog, radio static, an emission
// swirl, contour lines of a map). It runs on the page's own thread in its own process: it keeps moving while the game
// blocks a load stage, which is the point. No WebGL2 (or the player switched effects off) - nothing is drawn.

const VS = `#version 300 es
in vec2 p;
out vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;
uniform float t, k, reveal;
uniform vec2 res, focus;
uniform int mode;
uniform vec3 tint;

float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p) {
	vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
	return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
	float s = 0.0, a = 0.5;
	for (int i = 0; i < 5; i++) { s += a * n(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
	return s;
}

void main() {
	vec2 asp = vec2(res.x / res.y, 1.0);
	vec2 p = uv * asp;
	vec3 c = tint;
	float a = 0.0;
	if (mode == 1) {            // fog: two layers drifting apart, thicker low
		float f = fbm(p * 2.2 + vec2(t * 0.025, t * 0.006));
		float g = fbm(p * 4.6 - vec2(t * 0.045, -t * 0.012) + f);
		a = smoothstep(0.42, 0.95, f * 0.62 + g * 0.55) * (1.15 - uv.y);
	} else if (mode == 2) {     // radio static: grain per scan line, a rolling bright band, faint interference
		float line = floor(uv.y * res.y);
		float s = h(vec2(floor(uv.x * res.x * 0.5), line) + floor(t * 24.0) * 1.37);
		float band = exp(-pow((fract(uv.y * 0.6 - t * 0.09) - 0.5) * 9.0, 2.0));
		float wave = 0.5 + 0.5 * sin(uv.y * 340.0 + t * 7.0);
		a = s * 0.42 + band * 0.25 + wave * 0.05;
		c = tint * (0.5 + 0.7 * s);
	} else if (mode == 3) {     // the sky before an emission: a warped swirl that pulses
		vec2 q = p * 1.5;
		float w = fbm(q + 1.8 * vec2(fbm(q + t * 0.05), fbm(q - t * 0.04 + 3.1)));
		float pulse = 0.65 + 0.35 * sin(t * 1.1) * sin(t * 0.37 + 1.0);
		a = smoothstep(0.38, 1.0, w) * pulse * (0.35 + 0.65 * uv.y);
		c = mix(tint, vec3(1.0, 0.82, 0.55), w * w);
	} else if (mode == 4) {     // contour lines of a made-up terrain, drawn out from the focus as 'reveal' grows
		vec2 d = (uv - focus) * asp;
		float r = length(d);
		float e = fbm(p * 2.6 + 4.0) * 14.0;
		float fw = max(fwidth(e), 1e-4);
		float line = 1.0 - min(abs(fract(e - 0.5) - 0.5) / fw, 1.0);
		float major = 1.0 - min(abs(fract(e / 5.0 - 0.5) - 0.5) * 5.0 / fw, 1.0);
		float inside = smoothstep(reveal, reveal - 0.04, r);
		float ring = exp(-pow((r - reveal) * 70.0, 2.0));
		a = (line * 0.28 + major * 0.35) * inside + ring * 0.55;
	}
	a = clamp(a * k, 0.0, 1.0);
	o = vec4(c * a, a);   // premultiplied
}`;

const MODES = { none: 0, fog: 1, static: 2, emission: 3, contour: 4 };

export class FX {
	constructor(canvas, { scale = 0.5, fps = 30 } = {}) {
		this.canvas = canvas;
		this.scale = scale;
		this.step = 1000 / fps;
		this.mode = 0;
		this.u = { k: 1, reveal: 0, focus: [0.5, 0.5], tint: [0.7, 0.68, 0.6] };
		this.last = 0;
		this.ok = false;
		this.enabled = true;
		try { this.init(); } catch (e) { console.log(`loading_screen: no WebGL effects (${e.message})`); }
	}

	init() {
		const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, alpha: true,
			powerPreference: 'low-power', preserveDrawingBuffer: false });
		if (!gl) throw new Error('no webgl2');
		const sh = (type, src) => {
			const s = gl.createShader(type);
			gl.shaderSource(s, src);
			gl.compileShader(s);
			if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
			return s;
		};
		const prog = gl.createProgram();
		gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
		gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
		gl.bindAttribLocation(prog, 0, 'p');
		gl.linkProgram(prog);
		if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
		gl.useProgram(prog);
		const buf = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buf);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		this.loc = {};
		for (const n of ['t', 'k', 'reveal', 'res', 'focus', 'mode', 'tint']) this.loc[n] = gl.getUniformLocation(prog, n);
		this.gl = gl;
		this.ok = true;
	}

	// the canvas goes into a part of the theme (behind its text, over its picture)
	attach(parent, before = null) { if (parent) parent.insertBefore(this.canvas, before); }

	setMode(name, opts = {}) {
		this.mode = MODES[name] || 0;
		Object.assign(this.u, opts);
		this.canvas.style.display = this.mode && this.enabled && this.ok ? '' : 'none';
		this.last = 0;
	}

	set(opts) { Object.assign(this.u, opts); }

	setEnabled(on) { this.enabled = !!on; this.setMode(Object.keys(MODES).find((k) => MODES[k] === this.mode)); }

	render(t) {
		if (!this.ok || !this.mode || !this.enabled) return;
		if (this.last && t - this.last < this.step - 2) return;
		this.last = t;
		const gl = this.gl, c = this.canvas;
		const w = Math.max(1, Math.round(c.clientWidth * this.scale)), hgt = Math.max(1, Math.round(c.clientHeight * this.scale));
		if (c.width !== w || c.height !== hgt) { c.width = w; c.height = hgt; }
		gl.viewport(0, 0, w, hgt);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		const u = this.u, L = this.loc;
		gl.uniform1f(L.t, t / 1000);
		gl.uniform1f(L.k, u.k);
		gl.uniform1f(L.reveal, u.reveal);
		gl.uniform2f(L.res, w, hgt);
		gl.uniform2f(L.focus, u.focus[0], 1 - u.focus[1]);
		gl.uniform1i(L.mode, this.mode);
		gl.uniform3f(L.tint, u.tint[0], u.tint[1], u.tint[2]);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}
}
