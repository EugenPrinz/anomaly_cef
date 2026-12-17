const out = document.getElementById("out");
const res = {};
function line(name, ok, text) {
	res[name] = text;
	const d = document.createElement("div");
	d.className = ok === true ? "ok" : ok === false ? "bad" : "info";
	d.textContent = (ok === true ? "[ok]  " : ok === false ? "[no]  " : "[--]  ") + name + ": " + text;
	out.appendChild(d);
}
// the page keeps counting frames while a worker is busy
let frames = 0, fpsShown = 0;
(function tick() { frames++; requestAnimationFrame(tick); })();
setInterval(() => { document.getElementById("fps").textContent = "page frames/s: " + (frames - fpsShown); fpsShown = frames; }, 1000);

function waitWorker(w, msg, ms) {
	return new Promise((resolve) => {
		const t = setTimeout(() => resolve({ timeout: true }), ms);
		w.onmessage = (e) => { clearTimeout(t); resolve(e.data); };
		w.onerror = (e) => { clearTimeout(t); resolve({ error: e.message || "error" }); };
		w.postMessage(msg);
	});
}

(async () => {
	line("bridge on the page", typeof window.webui === "object", typeof window.webui);
	line("cores", null, String(navigator.hardwareConcurrency));
	line("WebAssembly", typeof WebAssembly === "object", typeof WebAssembly);

	// 1. WASM from bytes
	try {
		const bytes = new Uint8Array([0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,7,1,3,97,100,100,0,0,10,9,1,7,0,32,0,32,1,106,11]);
		const m = await WebAssembly.instantiate(bytes);
		line("wasm from bytes, add(2,3)", m.instance.exports.add(2, 3) === 5, String(m.instance.exports.add(2, 3)));
	} catch (e) { line("wasm from bytes", false, String(e)); }

	// 2. .wasm served by the game: its MIME, then streaming compile
	try {
		const r = await fetch("add.wasm");
		const ct = r.headers.get("content-type");
		line("add.wasm content-type", ct === "application/wasm", String(ct));
		const m = await WebAssembly.instantiateStreaming(fetch("add.wasm"));
		line("instantiateStreaming, add(20,22)", m.instance.exports.add(20, 22) === 42, String(m.instance.exports.add(20, 22)));
	} catch (e) { line("instantiateStreaming", false, String(e)); }

	// 3. module MIME
	try {
		const r = await fetch("worker.mjs");
		line("worker.mjs content-type", /javascript/.test(r.headers.get("content-type") || ""), String(r.headers.get("content-type")));
	} catch (e) { line("worker.mjs fetch", false, String(e)); }

	// 4. classic worker: what it can reach, WASM in it, 1.5 s busy loop while the page draws
	try {
		const w = new Worker("worker.js");
		const f0 = frames, t0 = performance.now();
		const r = await waitWorker(w, { busy_ms: 1500 }, 8000);
		const fps = Math.round((frames - f0) * 1000 / (performance.now() - t0));
		if (r.timeout || r.error) line("classic worker", false, JSON.stringify(r));
		else {
			line("classic worker started", true, "yes");
			line("bridge inside the worker", r.webui === "undefined", r.webui + " (must be undefined)");
			line("wasm inside the worker, add(40,2)", r.wasm === 42, String(r.wasm));
			line("worker busy " + r.busy_ms + " ms, page frames/s meanwhile", fps > 20, String(fps));
			line("fetch / importScripts in worker", null, r.fetch + " / " + r.importScripts);
			line("SharedArrayBuffer (WASM threads)", null, r.sab + ", crossOriginIsolated=" + r.isolated);
		}
		w.terminate();
	} catch (e) { line("classic worker", false, String(e)); }

	// 5. module worker
	try {
		const w = new Worker("worker.mjs", { type: "module" });
		const r = await waitWorker(w, {}, 5000);
		line("module worker (import)", r.answer === 42, JSON.stringify(r));
		w.terminate();
	} catch (e) { line("module worker", false, String(e)); }

	// 6. a worker from a blob (code built at run time)
	try {
		const url = URL.createObjectURL(new Blob(["onmessage=()=>postMessage(7*6)"], { type: "text/javascript" }));
		const r = await waitWorker(new Worker(url), {}, 5000);
		line("blob worker (code made at run time)", null, JSON.stringify(r));
	} catch (e) { line("blob worker", null, String(e)); }

	// 7. dynamic code on the page (what a CSP would have to forbid)
	// the CSP of webui forbids it: blocked is the right answer
	try { line("new Function blocked by CSP", false, "ran: " + new Function("return 6*7")()); }
	catch (e) { line("new Function blocked by CSP", true, String(e)); }
	// the network filter: a request to the internet must fail (it never leaves the game)
	try { await fetch("https://example.com/", { mode: "no-cors" }); line("internet fetch blocked", false, "went through"); }
	catch (e) { line("internet fetch blocked", true, String(e)); }

	// WebRTC is removed by the core (it would reach any host through STUN, past the request filter)
	try { new RTCPeerConnection(); line("WebRTC removed", false, "RTCPeerConnection works"); }
	catch (e) { line("WebRTC removed", true, String(e)); }

	// 8. WebGL2 (for canvas/WebGL textures)
	try {
		const gl = document.createElement("canvas").getContext("webgl2");
		line("WebGL2", !!gl, gl ? String(gl.getParameter(gl.VERSION)) : "null");
	} catch (e) { line("WebGL2", false, String(e)); }

	console.log("WEBUI_LAB " + JSON.stringify(res));
	line("done", true, "all tests finished");
})();
