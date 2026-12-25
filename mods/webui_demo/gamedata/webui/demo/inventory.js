// the inventory page: Lua sends { type: 'inventory', items: [...] }, the page sends 'use' / 'drop' / 'refresh'
'use strict';

const $ = (id) => document.getElementById(id);
const bridge = window.webui;
const send = (m) => (bridge ? bridge.send(m) : console.log('webui.send', m));

const CATS = [
	{ id: 'all', name: 'Все', color: 'var(--accent)' },
	{ id: 'weapon', name: 'Оружие', color: 'var(--weapon)' },
	{ id: 'ammo', name: 'Патроны', color: 'var(--ammo)' },
	{ id: 'outfit', name: 'Броня', color: 'var(--outfit)' },
	{ id: 'artefact', name: 'Артефакты', color: 'var(--artefact)' },
	{ id: 'consumable', name: 'Расходники', color: 'var(--consumable)' },
	{ id: 'misc', name: 'Разное', color: 'var(--misc)' },
];
const CAT_ORDER = Object.fromEntries(CATS.map((c, i) => [c.id, i]));

const state = { items: [], cat: 'all', query: '', sort: 'cat', stress: false, selected: null, maxWeight: 0,
	icons3d: true, no3d: new Set(), hover: null };

function glyph(name) {
	const w = String(name || '?').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ');
	return ((w[0] || '?')[0] + ((w[1] || '')[0] || '')).toUpperCase();
}

function visible() {
	const q = state.query.toLowerCase();
	let list = state.items.filter((it) =>
		(state.cat === 'all' || it.cat === state.cat) &&
		(!q || it.name.toLowerCase().includes(q) || it.sec.toLowerCase().includes(q)));
	const by = {
		cat: (a, b) => CAT_ORDER[a.cat] - CAT_ORDER[b.cat] || a.name.localeCompare(b.name),
		name: (a, b) => a.name.localeCompare(b.name),
		weight: (a, b) => (b.weight || 0) - (a.weight || 0),
		cost: (a, b) => (b.cost || 0) - (a.cost || 0),
		cond: (a, b) => (a.cond ?? 100) - (b.cond ?? 100),
	}[state.sort];
	list.sort(by);
	if (state.stress) {
		const many = [];
		for (let i = 0; i < 20; i++) for (const it of list) many.push(it);
		list = many;
	}
	return list;
}

function renderCats() {
	const counts = { all: state.items.length };
	for (const it of state.items) counts[it.cat] = (counts[it.cat] || 0) + 1;
	$('cats').innerHTML = CATS.map((c) =>
		`<div class="cat${state.cat === c.id ? ' active' : ''}" data-cat="${c.id}" style="--c:${c.color}">` +
		`<i></i>${c.name}<b>${counts[c.id] || 0}</b></div>`).join('');
}

function cardHtml(it, i) {
	const cond = it.cond != null ? `<div class="cond"><div style="width:${it.cond}%"></div></div>` : '';
	const right = it.count != null ? `×${it.count}` : (it.cost != null ? `${it.cost} RU` : '');
	const has3d = state.icons3d && !state.no3d.has(it.sec);
	return `<div class="card c-${it.cat}${state.selected === it.id ? ' selected' : ''}${has3d ? ' has3d' : ''}" ` +
		`data-id="${it.id}" data-sec="${escapeHtml(it.sec)}" data-k="c${i}" style="animation-delay:${Math.min(i, 40) * 8}ms">` +
		`<div class="window"><div class="glyph">${glyph(it.name)}</div></div>${cond}` +
		`<div class="label"><div class="name">${escapeHtml(it.name)}</div>` +
		`<div class="meta"><span>${(it.weight ?? 0).toFixed(2)} кг</span><span>${right}</span></div></div></div>`;
}

// the windows of the cards in sight -> the game puts the 3D models there (fractions of the screen)
let lastCells = '';
function reportCells() {
	if (!bridge) return;
	const cells = [];
	if (state.icons3d) {
		const view = $('grid-wrap').getBoundingClientRect();
		const W = window.innerWidth, H = window.innerHeight;
		for (const card of $('grid').children) {
			if (!card.classList.contains('has3d')) continue;
			const r = card.firstElementChild.getBoundingClientRect();
			if (r.bottom <= view.top || r.top >= view.bottom) continue; // out of sight: the page hides it anyway
			cells.push({ k: card.dataset.k, sec: card.dataset.sec,
				x: +(r.left / W).toFixed(5), y: +(r.top / H).toFixed(5), w: +(r.width / W).toFixed(5), h: +(r.height / H).toFixed(5) });
		}
	}
	const json = JSON.stringify({ type: 'cells', cells, hover: state.hover });
	if (json !== lastCells) {
		lastCells = json;
		bridge.send(json);
	}
}

function escapeHtml(s) {
	return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function renderGrid() {
	const list = visible();
	$('grid').innerHTML = list.map(cardHtml).join('');
	$('empty').hidden = list.length > 0;
	$('nodes').textContent = list.length;
}

function renderFooter(money) {
	const total = state.items.reduce((s, it) => s + (it.weight || 0), 0);
	const max = state.maxWeight || 0;
	$('wtext').textContent = `${total.toFixed(1)} / ${max ? max.toFixed(0) : '?'} кг`;
	const k = max ? Math.min(1, total / max) : 0;
	$('wfill').style.width = `${k * 100}%`;
	$('wfill').style.background = k > 0.9 ? 'var(--weapon)' : 'var(--accent)';
	if (money != null) $('money').textContent = Number(money).toLocaleString('ru-RU');
	$('count').firstElementChild.textContent = state.items.length;
}

function renderDetails() {
	const it = state.items.find((x) => x.id === state.selected);
	const d = $('details');
	if (!it) { d.innerHTML = '<div class="d-empty">Выбери предмет</div>'; return; }
	const rows = [
		['Категория', CATS[CAT_ORDER[it.cat]].name],
		['Вес', `${(it.weight ?? 0).toFixed(2)} кг`],
		it.cond != null && ['Состояние', `${it.cond}%`],
		it.cost != null && ['Цена', `${it.cost} RU`],
		it.count != null && ['Количество', it.count],
		['ID', it.id],
	].filter(Boolean);
	d.innerHTML =
		`<div class="d-head c-${it.cat}"><div class="glyph">${glyph(it.name)}</div>` +
		`<div><div class="d-name">${escapeHtml(it.name)}</div><div class="d-sec">${escapeHtml(it.sec)}</div></div></div>` +
		`<div class="d-rows">${rows.map(([k, v]) => `<span>${k}</span><span>${escapeHtml(v)}</span>`).join('')}</div>` +
		`<div class="d-actions"><button class="btn primary" id="use"${it.cat === 'consumable' ? '' : ' disabled'}>Использовать</button>` +
		`<button class="btn" id="drop">Выбросить</button></div>`;
	$('use').onclick = () => send({ type: 'use', id: it.id });
	$('drop').onclick = () => send({ type: 'drop', id: it.id });
}

function renderAll(money) {
	renderCats();
	renderGrid();
	renderFooter(money);
	renderDetails();
}

// events
$('cats').addEventListener('click', (e) => {
	const c = e.target.closest('.cat');
	if (!c) return;
	state.cat = c.dataset.cat;
	renderCats();
	renderGrid();
});
$('grid').addEventListener('click', (e) => {
	const card = e.target.closest('.card');
	if (!card) return;
	state.selected = Number(card.dataset.id);
	document.querySelectorAll('.card.selected').forEach((x) => x.classList.remove('selected'));
	document.querySelectorAll(`.card[data-id="${state.selected}"]`).forEach((x) => x.classList.add('selected'));
	renderDetails();
});
$('grid').addEventListener('dblclick', (e) => {
	const card = e.target.closest('.card');
	if (!card) return;
	const it = state.items.find((x) => x.id === Number(card.dataset.id));
	if (it && it.cat === 'consumable') send({ type: 'use', id: it.id });
});
$('search').addEventListener('input', (e) => { state.query = e.target.value; renderGrid(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderGrid(); });
$('stress').addEventListener('change', (e) => { state.stress = e.target.checked; renderGrid(); });
$('icons3d').addEventListener('change', (e) => {
	state.icons3d = e.target.checked;
	document.body.classList.toggle('no3d', !state.icons3d);
	send({ type: 'icons', on: state.icons3d });
	renderGrid();
});
$('close').addEventListener('click', () => send({ type: 'close' }));
$('grid').addEventListener('mouseover', (e) => {
	const card = e.target.closest('.card');
	state.hover = card ? card.dataset.k : null;
});
$('grid').addEventListener('mouseleave', () => { state.hover = null; });

// each frame: the fps of the page, the windows to the game when they moved
let frames = 0, last = performance.now();
(function tick(now) {
	frames++;
	if (now - last >= 500) {
		$('fps').textContent = Math.round(frames * 1000 / (now - last));
		frames = 0;
		last = now;
	}
	reportCells();
	requestAnimationFrame(tick);
})(last);

if (bridge) {
	bridge.on((m) => {
		if (!m) return;
		if (m.type === 'engine') {
			$('gfps').textContent = m.fps;
			$('models').textContent = m.models;
			return;
		}
		if (m.type === 'no3d' && Array.isArray(m.secs)) {
			for (const s of m.secs) state.no3d.add(s);
			renderGrid();
			return;
		}
		if (m.type !== 'inventory') return;
		state.items = Array.isArray(m.items) ? m.items : [];
		state.maxWeight = m.max_weight || 0;
		if (state.selected != null && !state.items.some((x) => x.id === state.selected)) state.selected = null;
		renderAll(m.money);
	});
	send({ type: 'ready' });
} else {
	// a plain browser: some items to see the page
	const names = ['АК-74', 'Патроны 5.45x39', 'Сева', 'Медуза', 'Аптечка', 'Хлеб', 'Водка', 'Болт', 'ПМ', 'Бинт'];
	const cats = ['weapon', 'ammo', 'outfit', 'artefact', 'consumable', 'consumable', 'consumable', 'misc', 'weapon', 'consumable'];
	state.items = names.map((n, i) => ({ id: i + 1, sec: `sec_${i}`, name: n, cat: cats[i], weight: 0.3 + i * 0.4, cond: 40 + i * 6, cost: 100 * (i + 1) }));
	state.maxWeight = 50;
	renderAll(12500);
}
$('search').focus();
