// labs: a classic worker. What it can reach, a busy loop, WASM inside a worker.
self.onmessage = async (e) => {
	const r = { kind: "classic" };
	r.webui = typeof self.webui;          // the game bridge must not be here
	r.fetch = typeof self.fetch;
	r.importScripts = typeof self.importScripts;
	r.sab = typeof SharedArrayBuffer;
	r.isolated = self.crossOriginIsolated === true;
	try {
		const m = await WebAssembly.instantiateStreaming(fetch("add.wasm"));
		r.wasm = m.instance.exports.add(40, 2);
	} catch (err) {
		r.wasm = "error: " + err;
	}
	// a busy loop on this thread only; the page keeps drawing meanwhile
	const t0 = performance.now();
	let x = 0;
	while (performance.now() - t0 < e.data.busy_ms) x = (x * 1103515245 + 12345) % 2147483648;
	r.busy_ms = Math.round(performance.now() - t0);
	r.noise = x;
	self.postMessage(r);
};
