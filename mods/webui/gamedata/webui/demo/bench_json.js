// webui_bench_json.script: each inventory is applied (a card per item into the DOM, the style and the layout forced),
// then the page answers with the times of this process: the helper's (webui.recvInfo: when the message came, its
// UTF-8 bytes, the string into V8, JSON.parse), the apply, the time to the next frame, and JSON.stringify of a typical
// action message; the answer itself is that action message (its ts: the way back to Lua).
const bridge = window.webui;
const list = document.getElementById('list');
const stat = document.getElementById('stat');
const epoch = () => performance.timeOrigin + performance.now();

function card(it) {
	const el = document.createElement('div');
	el.className = 'it';
	const name = document.createElement('b');
	name.textContent = it.name || it.sec || '?';
	el.appendChild(name);
	const add = (text) => { const s = document.createElement('span'); s.textContent = text; el.appendChild(s); };
	add(`${it.w || 1}×${it.h || 1}`);
	if (it.weight != null) add(`${Number(it.weight).toFixed(2)} кг`);
	if (it.cond != null) add(`${Math.round(it.cond * 100)}%`);
	if (it.count != null) add(`×${it.count}`);
	if (it.cost != null) add(`${it.cost} RU`);
	if (it.mag) add(`${it.mag.n}/${it.mag.max}`);
	return el;
}

if (bridge) {
	bridge.on((m) => {
		if (!m || m.type !== 'bench_inv') return;
		const info = bridge.recvInfo ? bridge.recvInfo() : null;
		const t0 = performance.now();
		const frag = document.createDocumentFragment();
		for (const it of (Array.isArray(m.items) ? m.items : [])) frag.appendChild(card(it));
		list.replaceChildren(frag);
		void list.offsetHeight; // the style and the layout now
		const apply = performance.now() - t0;
		stat.textContent = `${m.items.length} предметов, #${m.seq}`;
		requestAnimationFrame(() => {
			const frame = performance.now() - t0;
			// a typical action of a page, timed
			const s0 = performance.now();
			JSON.stringify({ type: 'kit', op: 'use', args: { id: 12345 }, rid: 77, ts: epoch() });
			const stringify = performance.now() - s0;
			bridge.send({ type: 'bench_ack', seq: m.seq, at: info && info.at, bytes: info && info.bytes,
				str_ms: info && info.str_ms, parse_ms: info && info.parse_ms, apply_ms: apply, frame_ms: frame,
				stringify_ms: stringify, ts: epoch() });
		});
	});
	bridge.send({ type: 'ready' });
}
