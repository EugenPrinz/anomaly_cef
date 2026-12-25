// item_compare: the hover card, the footer/floating button and the compare window.
import { tx } from '/kit/js/lang.js';
import * as S from './stats.js';

const COLORS = ['#d6aa4c', '#4fb3b0', '#b48be6', '#e0705a'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const CAT_NAME = { weapon: tx('Оружие', 'Weapon'), ammo: tx('Патроны', 'Ammo'), outfit: tx('Снаряжение', 'Gear'), artefact: tx('Артефакт', 'Artefact'), device: tx('Устройство', 'Device'), consumable: tx('Расходник', 'Consumable'), misc: tx('Прочее', 'Other'), quest: tx('Квестовое', 'Quest item') };
const SLOT_NAME = { 1: tx('нож', 'knife'), 2: tx('пистолет', 'pistol'), 3: tx('основное оружие', 'primary weapon'), 4: tx('граната', 'grenade'), 5: tx('бинокль', 'binoculars'), 7: tx('броня', 'armor'), 8: tx('КПК', 'PDA'), 9: tx('детектор', 'detector'), 10: tx('фонарик', 'torch'), 12: tx('шлем', 'helmet'), 13: tx('рюкзак', 'backpack') };

function svg(tag, attrs = {}, ...kids) {
	const el = document.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
	for (const k of kids) if (k != null) el.append(k);
	return el;
}

// the tutorials of the kit (kit/js/tutorial.js) listen to this; nothing happens without them
export const tut = (name) => document.dispatchEvent(new CustomEvent('kit:tut', { detail: name }));

export function createView(api) {
	const { kit, h, bare, opts } = api;
	const root = h('div', { class: ['icmp-root', bare && 'icmp-bare'] });
	document.body.append(root);

	// ------------------------------------------------------------------------------------------- item under the mouse
	function idAt(t) {
		const el = t?.closest?.('.gi-item[data-id], .kit-item[data-id], #stash .item[data-uid]');
		if (!el || root.contains(el)) return null;
		return el.dataset.id || String(el.dataset.uid || '').split('_')[0] || null;
	}

	// ---------------------------------------------------------------------------------------------- the hover card
	const card = h('div', { class: 'icmp-card', hidden: true, 'data-tut': 'compare.card' });
	root.append(card);
	let hoverId = null, shift = false, mouse = { x: 0, y: 0 }, timer = 0, token = 0, shownFor = null;

	function wanted() { return opts.hover === 'always' || (opts.hover === 'shift' && shift); }
	function schedule() {
		clearTimeout(timer);
		if (!hoverId || !wanted() || win.open) { hideCard(); return; }
		const id = hoverId;
		timer = setTimeout(() => render(id), shownFor === id ? 0 : 300);
	}
	function hideCard() { clearTimeout(timer); card.hidden = true; shownFor = null; token++; }

	async function render(id) {
		const t = ++token;
		const it = await api.fetchItem(id);
		if (t !== token || !it || hoverId !== id) return;
		let res;
		try { res = await api.compareRows(it, shift); } catch (e) { console.warn('item_compare', e); return; }
		if (t !== token || hoverId !== id) return;
		if (!bare && kit.layers?.top?.()) return; // a menu or a dialog is open
		const { cp } = res;
		if (cp.mode === 'self' && !shift) { hideCard(); return; }
		if (cp.mode === 'none' && !shift) { hideCard(); return; }
		if (cp.mode === 'none' && !res.rows.length) { hideCard(); return; }
		let head;
		if (cp.mode === 'slot') head = [h('span', { class: 'icmp-card__vs', text: cp.alt ? tx(`против (слот ${cp.slot})`, `against (slot ${cp.slot})`) : tx('против', 'against') }), h('b', { text: res.title })];
		else if (cp.mode === 'belt') {
			const n = cp.belt.length;
			head = [h('span', { class: 'icmp-card__vs', text: tx(`пояс ${n}${cp.cap != null ? `/${cp.cap}` : ''}`, `belt ${n}${cp.cap != null ? `/${cp.cap}` : ''}`) }),
				h('b', { text: res.free ? (n ? tx('в свободный контейнер', 'into a free container') : tx('пояс пуст', 'the belt is empty')) : res.out ? tx(`вместо «${res.out.short || res.out.name}»`, `instead of "${res.out.short || res.out.name}"`) : tx('пояс полон', 'the belt is full') })];
		} else if (cp.mode === 'self') head = [h('b', { text: it.belt ? tx('на поясе', 'on the belt') : tx('надето', 'worn') })];
		else head = [h('span', { class: 'icmp-card__vs', text: cp.slot ? tx(`слот «${SLOT_NAME[cp.slot] || cp.slot}» пуст`, `the slot "${SLOT_NAME[cp.slot] || cp.slot}" is empty`) : tx('не надевается', 'cannot be worn') })];
		const full = shift;
		const rows = res.rows.slice(0, full ? 40 : 10);
		const twoCols = cp.mode === 'slot' || cp.mode === 'belt';
		const body = rows.length
			? h('table', { class: 'icmp-card__rows' },
				full && twoCols && h('tr', { class: 'icmp-card__th' }, h('td'), h('td', { text: cp.mode === 'belt' ? tx('станет', 'will be') : tx('этот', 'this') }),
					h('td', { text: cp.mode === 'belt' ? tx('сейчас', 'now') : tx('надето', 'worn') }), h('td')),
				rows.map((r) => h('tr', { class: [!r.native && 'is-extra'] },
					h('td', { class: 'icmp-l', text: r.label }),
					h('td', { class: 'icmp-v', text: r.text }),
					full && twoCols && h('td', { class: 'icmp-o', text: r.other ?? '' }),
					h('td', { class: ['icmp-d', r.delta && (r.delta.sign > 0 ? 'is-up' : r.delta.sign < 0 ? 'is-down' : 'is-eq')],
						text: r.delta ? `${r.delta.sign > 0 ? '▲' : r.delta.sign < 0 ? '▼' : ''} ${r.delta.text}`.trim() : '' }))))
			: h('div', { class: 'icmp-card__same', text: cp.mode === 'slot' ? tx('Характеристики те же', 'The same characteristics') : tx('Без изменений', 'No changes') });
		card.replaceChildren(...[
			h('div', { class: 'icmp-card__head' }, h('span', { class: 'icmp-card__ico', text: '⚖' }), ...head),
			body,
			res.d.approx && h('div', { class: 'icmp-card__note', text: tx('≈ по секции: без улучшений и износа', '≈ by its section: without upgrades and wear') }),
			h('div', { class: 'icmp-card__hint', text: full ? tx('отпустите Shift — коротко', 'release Shift for the short list') : (res.rows.length > rows.length ? tx(`ещё ${res.rows.length - rows.length} · `, `${res.rows.length - rows.length} more · `) : '') + tx('Shift — все характеристики', 'Shift: all characteristics') }),
		].filter(Boolean));
		card.hidden = false;
		shownFor = id;
		if (full) tut('compare.shift');
		place();
		placeSoon();
	}

	function place() {
		if (card.hidden) return;
		const tip = [...document.querySelectorAll('.kit-tip, #tip')].find((e) => !e.hidden && e.getClientRects().length && !root.contains(e)); // fixed: no offsetParent
		const W = window.innerWidth, H = window.innerHeight;
		const cw = card.offsetWidth, ch = card.offsetHeight;
		let x, y;
		if (tip) {
			const r = tip.getBoundingClientRect();
			x = r.right + 6 + cw <= W - 8 ? r.right + 6 : r.left - 6 - cw;
			y = r.top;
		} else {
			x = mouse.x + 24 + cw <= W - 8 ? mouse.x + 24 : mouse.x - 24 - cw;
			y = mouse.y + 20;
		}
		x = Math.max(8, Math.min(W - cw - 8, x));
		y = Math.max(8, Math.min(H - ch - 8, y));
		const t = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
		if (t !== lastPos) { lastPos = t; card.style.transform = t; }
	}
	// the tooltip moves and grows (its description comes later): follow it every frame while the card shows (a
	// transform that does not change does not repaint)
	let placing = false, lastPos = '';
	const loop = () => {
		if (card.hidden) { placing = false; lastPos = ''; return; }
		place();
		requestAnimationFrame(loop);
	};
	const placeSoon = () => { if (placing) return; placing = true; requestAnimationFrame(loop); };

	document.addEventListener('mousemove', (e) => {
		mouse = { x: e.clientX, y: e.clientY };
		const id = e.buttons ? null : idAt(e.target);
		if (id !== hoverId) { hoverId = id; schedule(); }
		else if (!card.hidden) placeSoon();
	}, { passive: true });
	document.addEventListener('mousedown', () => { hoverId = null; hideCard(); }, true);
	document.addEventListener('contextmenu', () => { hoverId = null; hideCard(); }, true);
	document.addEventListener('mouseleave', () => { hoverId = null; hideCard(); });
	const onShift = (on) => { if (shift === on) return; shift = on; if (hoverId) { shownFor = null; schedule(); } };
	window.addEventListener('keydown', (e) => { if (e.key === 'Shift') onShift(true); }, true);
	window.addEventListener('keyup', (e) => { if (e.key === 'Shift') onShift(false); }, true);
	window.addEventListener('blur', () => onShift(false));

	// ------------------------------------------------------------------------------------------------- the button
	function badge(inFooter) {
		const n = h('b');
		const b = h('button', { type: 'button', class: ['icmp-badge', inFooter ? 'icmp-badge--foot' : 'icmp-badge--float'],
			'data-tip': tx('Окно сравнения предметов', 'Item comparison window'), onclick: () => open() }, h('span', { text: tx('⚖ Сравнение', '⚖ Compare') }), n);
		const upd = () => { n.textContent = `${api.list.length}/${S.MAX_LIST}`; b.hidden = !api.list.length; };
		api.onList(upd);
		upd();
		return b;
	}

	// ------------------------------------------------------------------------------------------- the compare window
	const win = { open: false, el: null, keys: [], hidden: [] };
	const use3d = () => !bare && kit.icons3d && kit.icons3d.active;

	function hostHide(on) {
		if (bare || !use3d()) return;
		if (on) {
			win.hidden = [];
			for (const el of [...document.body.children]) {
				if (el === root || el.classList.contains('kit-layers') || el.tagName === 'SCRIPT' || el.style.display === 'none') continue;
				const scrolls = [...el.querySelectorAll('*')].filter((x) => x.scrollTop || x.scrollLeft).map((x) => [x, x.scrollTop, x.scrollLeft]);
				win.hidden.push({ el, display: el.style.display, scrolls });
				el.style.display = 'none';
			}
		} else {
			for (const x of win.hidden) {
				x.el.style.display = x.display;
				for (const [s, t, l] of x.scrolls) { s.scrollTop = t; s.scrollLeft = l; }
			}
			win.hidden = [];
		}
		kit.icons3d.dirty();
	}
	function drop3d() { for (const k of win.keys) kit.icons3d.remove(k); win.keys = []; }

	// the window in px inside the viewport: as wide as it may (≤ 1480), centered, never past an edge
	function fit() {
		const el = win.el;
		if (!el) return;
		const W = document.documentElement.clientWidth || window.innerWidth;
		const H = document.documentElement.clientHeight || window.innerHeight;
		const w = Math.max(320, Math.min(1480, W - 48));
		el.style.width = `${w}px`;
		el.style.maxHeight = `${Math.max(240, H - 48)}px`;
		el.style.left = `${Math.max(8, Math.round((W - w) / 2))}px`;
		el.style.top = `${Math.max(8, Math.round((H - el.offsetHeight) / 2))}px`;
	}
	window.addEventListener('resize', () => { if (win.open) { fit(); kit.icons3d?.dirty?.(); } });

	async function open() {
		hideCard();
		if (!win.open) {
			win.open = true;
			win.el = h('div', { class: ['icmp-win', use3d() && 'icmp-win--3d'], role: 'dialog', 'data-tut': 'compare.window' });
			root.append(win.el);
			fit();
			hostHide(true);
			tut('compare.open');
		}
		await fill();
	}
	function close() {
		if (!win.open) return;
		win.open = false;
		drop3d();
		win.el?.remove();
		win.el = null;
		hostHide(false);
	}
	api.onList(() => { if (win.open) fill(); });
	window.addEventListener('keydown', (e) => {
		if (win.open && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
	}, true);

	let fillToken = 0;
	async function fill() {
		const t = ++fillToken;
		const el = win.el;
		if (!el) return;
		if (!el.firstChild) el.append(h('div', { class: 'icmp-win__load', text: tx('Загрузка…', 'Loading…') }));
		const data = await api.loadList();
		if (t !== fillToken || !win.open) return;
		drop3d();
		const n = data.length;
		const modeBtn = (v, label) => h('button', { type: 'button', class: ['icmp-seg', opts.hover === v && 'is-on'],
			onclick: () => { opts.hover = v; api.saveOpts(); fill(); } , text: label });
		const head = h('div', { class: 'icmp-win__head' },
			h('div', { class: 'icmp-win__title' }, h('span', { text: '⚖' }), h('b', { text: tx('Сравнение предметов', 'Item comparison') }), h('span', { class: 'icmp-muted', text: `${n}/${S.MAX_LIST}` })),
			h('div', { class: 'icmp-win__tools' },
				h('span', { class: 'icmp-muted', text: tx('При наведении:', 'On hover:') }), modeBtn('always', tx('всегда', 'always')), modeBtn('shift', tx('с Shift', 'with Shift')), modeBtn('off', tx('нет', 'no')),
				n > 0 && h('button', { type: 'button', class: 'icmp-btn', text: tx('Очистить', 'Clear'), onclick: () => api.clear() }),
				h('button', { type: 'button', class: 'icmp-btn icmp-btn--x', text: '✕', 'aria-label': tx('Закрыть', 'Close'), onclick: () => close() })));
		if (!n) {
			el.replaceChildren(head, h('div', { class: 'icmp-win__empty' },
				h('p', { text: tx('Список пуст.', 'The list is empty.') }), h('p', { text: tx('ПКМ по предмету → «Сравнить» (до 4 предметов).', 'RMB on an item → "Compare" (up to 4 items).') })));
			return;
		}
		const want3d = [];
		// no horizontal scroll: the item columns share what is left after the labels
		const cols = `minmax(150px, 230px) repeat(${n}, minmax(0, 1fr))`;
		const grid = h('div', { class: 'icmp-grid', style: { gridTemplateColumns: cols } });
		// item heads (with the 3D previews): a grid of their own ABOVE the scrolling body, so a model never scrolls
		// out of its cell (the game draws it under the page wherever the cell is)
		const heads = h('div', { class: 'icmp-grid icmp-heads', style: { gridTemplateColumns: cols }, 'data-tut': 'compare.slots' });
		heads.append(h('div', { class: 'icmp-cell icmp-corner' }, h('span', { class: 'icmp-muted', text: tx('Δ — к первому', 'Δ to the first') })));
		data.forEach((d, i) => {
			const it = d.it;
			const prev = h('div', { class: 'icmp-prev' });
			const src = bare ? (it.sec ? `/icon/${it.sec}.png` : null) : api.game.icon?.(it);
			if (src) prev.append(h('img', { class: 'icmp-prev__img', src, alt: '', draggable: 'false', onerror: (e) => e.target.remove() }));
			if (use3d() && it.sec && kit.icons3d.hasModel(it.sec)) want3d.push([`icmp${it.id}`, prev, it.sec]);
			heads.append(h('div', { class: 'icmp-cell icmp-item', style: { '--icmp-c': COLORS[i] } },
				prev,
				h('div', { class: 'icmp-item__name' }, h('i', { class: 'icmp-dot' }), h('b', { text: it.name || it.sec })),
				h('div', { class: 'icmp-item__sub' }, h('span', { text: CAT_NAME[it.cat] || '' }),
					it.slot ? h('span', { class: 'icmp-tag', text: tx('надето', 'worn') }) : it.belt ? h('span', { class: 'icmp-tag', text: tx('на поясе', 'on the belt') }) : null,
					d.approx ? h('span', { class: 'icmp-tag icmp-tag--warn', 'data-tip': tx('Нет item.stats в SDK: значения секции', 'No item.stats in the SDK: the values of the section'), text: '≈' }) : null),
				h('button', { type: 'button', class: 'icmp-item__x', text: '✕', 'data-tip': tx('Убрать из сравнения', 'Remove from the comparison'), onclick: () => api.remove(it.id) })));
		});
		// radar: every item of one kind
		const groups = new Set(data.map((d) => d.stats?.group || d.it.cat));
		const g = groups.size === 1 ? [...groups][0] : null;
		const radar = g && S.radarAxes(g, data);
		if (radar && radar.axes.some((a) => radar.per.some((m) => a.of(m) != null))) {
			grid.append(h('div', { class: 'icmp-cell icmp-cat', style: { gridColumn: `1 / span ${n + 1}` }, text: tx('Профиль', 'Profile') }));
			grid.append(h('div', { class: 'icmp-cell icmp-radar', style: { gridColumn: `1 / span ${n + 1}` } }, radarSvg(radar, data)));
		}
		// the table
		for (const sec of S.table(data)) {
			grid.append(h('div', { class: 'icmp-cell icmp-cat', style: { gridColumn: `1 / span ${n + 1}` }, text: sec.cat }));
			for (const row of sec.rows) {
				grid.append(h('div', { class: 'icmp-cell icmp-label', text: row.label }));
				row.cells.forEach((c, i) => {
					const best = row.best.includes(i);
					const dl = i > 0 && c && row.cells[0] ? S.delta(c, row.cells[0]) : null;
					grid.append(h('div', { class: ['icmp-cell icmp-val', best && 'is-best', c?.neg && 'is-neg'] },
						c ? h('span', { class: 'icmp-val__t', text: c.text }) : h('span', { class: 'icmp-muted', text: '—' }),
						c?.bar != null && h('i', { class: 'icmp-bar', style: { '--f': c.bar.toFixed(3), '--icmp-c': COLORS[i] } }),
						dl && dl.sign !== 0 && h('span', { class: ['icmp-val__d', dl.sign > 0 ? 'is-up' : 'is-down'], text: `${dl.sign > 0 ? '▲' : '▼'}${dl.text}` })));
				});
			}
		}
		const body = h('div', { class: 'icmp-win__body' }, grid);
		el.replaceChildren(head, heads, body,
			h('div', { class: 'icmp-win__foot icmp-muted', text: tx('Лучшее значение отмечено. Наведение на предмет — сравнение с надетым, Shift — все характеристики. Esc — закрыть.', 'The best value is marked. Hover over an item to compare it with the worn one, Shift: all characteristics. Esc: close.') }));
		fit();
		// the heads line up with the body's columns: the body's scrollbar width on the right of the heads too
		const gutter = () => { heads.style.paddingRight = `${Math.max(0, body.offsetWidth - body.clientWidth)}px`; };
		gutter();
		// the model windows once the layout is final (two frames: the window placed, the fonts and images in)
		requestAnimationFrame(() => requestAnimationFrame(() => {
			if (t !== fillToken || !win.open) return;
			fit();
			gutter();
			for (const [k, prev, sec] of want3d) if (prev.isConnected) { kit.icons3d.add(k, prev, { sec, clip: el }); win.keys.push(k); }
			kit.icons3d.dirty();
			if (want3d.length) {
				const r = (e) => { const b = e.getBoundingClientRect(); return `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}`; };
				console.info(`item_compare cells: window ${r(el)} in ${window.innerWidth}x${window.innerHeight} (dpr ${window.devicePixelRatio}, body scrollTop ${body.scrollTop}); cells ${want3d.map(([k, p]) => `${k}=${r(p)}`).join(' ')}`);
			}
		}));
	}

	function radarSvg({ axes, per }, data) {
		const S0 = 300, c = S0 / 2, R = 112;
		const pt = (i, f) => { const a = -Math.PI / 2 + (i / axes.length) * Math.PI * 2; return [c + Math.cos(a) * R * f, c + Math.sin(a) * R * f]; };
		const s = svg('svg', { viewBox: `0 0 ${S0} ${S0}`, class: 'icmp-radar__svg' });
		for (const f of [0.25, 0.5, 0.75, 1]) s.append(svg('polygon', { class: 'icmp-radar__ring', points: axes.map((_, i) => pt(i, f).join(',')).join(' ') }));
		axes.forEach((a, i) => {
			const [x, y] = pt(i, 1);
			s.append(svg('line', { class: 'icmp-radar__axis', x1: c, y1: c, x2: x, y2: y }));
			const [lx, ly] = pt(i, 1.17);
			s.append(svg('text', { class: 'icmp-radar__label', x: lx, y: ly + 4, 'text-anchor': Math.abs(lx - c) < 8 ? 'middle' : lx > c ? 'start' : 'end' }, a.label));
		});
		per.forEach((m, k) => {
			const pts = axes.map((a, i) => pt(i, Math.max(0, Math.min(1, a.of(m) ?? 0))).join(','));
			s.append(svg('polygon', { class: 'icmp-radar__shape', points: pts.join(' '), style: `--icmp-c:${COLORS[k]}` }));
		});
		const legend = h('div', { class: 'icmp-radar__legend' }, data.map((d, k) => h('div', { style: { '--icmp-c': COLORS[k] } },
			h('i', { class: 'icmp-dot' }), h('span', { text: d.it.short || d.it.name }))));
		return h('div', { class: 'icmp-radar__wrap' }, s, legend);
	}

	return { root, idAt, badge, open, close, hideCard };
}
