// grid_inventory: the board - the frame, the equipment around the figure, the container panels, the items on their
// grids, the drag and drop, the tooltip and the inspection card. Draws what model.solve() says; changes go through
// ctx.actions (actions.js). Only what changed is touched: an item element is refilled when its look changed and moved
// when its place did (the frames of CEF are copied to the game as dirty rectangles: small changes stay cheap).
import kit, { h, icons3d, tooltip, game } from '/kit/js/kit.js';
import { dims, SLOT_FITS, stackKey, insideOf, contentsOf, isBackpack, isOutfit } from './model.js';

export const CELL = 48;
const px = (n) => `${Math.round(n * CELL)}px`;

// the equipment around the figure (in cells; fractions are fine: the icons scale into the box)
const GEAR = [
	{ slot: 8, label: 'КПК', x: 0, y: 0, w: 2, h: 1 },
	{ slot: 9, label: 'Детектор', x: 0, y: 1.25, w: 2, h: 2 },
	{ slot: 10, label: 'Фонарь', x: 0, y: 3.5, w: 2, h: 1 },
	{ slot: 5, label: 'Бинокль', x: 0, y: 4.75, w: 2, h: 1.25 },
	{ slot: 12, label: 'Голова', x: 3.1, y: 0, w: 2.2, h: 2 },
	{ slot: 7, label: 'Корпус', x: 2.6, y: 2.25, w: 3.2, h: 3.75 },
	{ slot: 13, label: 'Рюкзак', x: 6.3, y: 0, w: 2.1, h: 3 },
	{ slot: 4, label: 'Граната', x: 6.3, y: 3.25, w: 2.1, h: 1.25 },
	{ slot: 6, label: 'Болт', x: 6.3, y: 4.75, w: 2.1, h: 1.25 },
	{ slot: 3, label: 'Основное оружие', x: 0, y: 8.15, w: 8.4, h: 2 },
	{ slot: 2, label: 'Второе оружие', x: 0, y: 10.4, w: 5.2, h: 2 },
	{ slot: 1, label: 'Нож', x: 5.45, y: 10.4, w: 2.95, h: 1 },
];
const BELT_Y = 6.55;
const QUICK_Y = 12.75;
const DOLL_H = 13.85;

// an outline of a figure in gear, drawn for this addon (no game art): behind the head and body slots
const FIGURE = `<svg class="gi-figure" viewBox="0 0 100 190" preserveAspectRatio="xMidYMin meet" aria-hidden="true">
<circle cx="50" cy="17" r="11"/>
<path d="M44 30 L56 30 L58 36 L76 42 Q84 46 85 56 L90 98 L83 100 L75 62 L72 64 L71 104 L76 184 L60 184 L53 116 L47 116 L40 184 L24 184 L29 104 L28 64 L25 62 L17 100 L10 98 L15 56 Q16 46 24 42 L42 36 Z"/>
<path class="gi-figure__seam" d="M36 52 L64 52 M33 74 L67 74 M50 36 L50 104"/>
</svg>`;

const CAT_LABEL = { weapon: 'Оружие', ammo: 'Боеприпасы', outfit: 'Снаряжение', artefact: 'Артефакт', consumable: 'Расходник', device: 'Устройство', quest: 'Сюжетный', misc: 'Разное' };
export const FILTERS = [
	{ id: 'all', label: 'Всё' },
	{ id: 'weapon', label: 'Оружие', cats: ['weapon'] },
	{ id: 'ammo', label: 'Патроны', cats: ['ammo'] },
	{ id: 'consumable', label: 'Медицина и еда', cats: ['consumable'] },
	{ id: 'artefact', label: 'Артефакты', cats: ['artefact'] },
	{ id: 'outfit', label: 'Снаряжение', cats: ['outfit'] },
	{ id: 'misc', label: 'Прочее', cats: ['misc', 'device', 'quest'] },
];

export function createBoard(ctx) {
	const refs = { slots: new Map(), belt: [], quick: [], panels: new Map(), grids: new Map() };
	const els = new Map();       // item id -> element
	let drag = null;
	let pressed = null;
	let hoverId = null;
	let lastMouse = { x: 0, y: 0 };

	// ------------------------------------------------------------------------------------------------- the frame
	const search = h('input', { class: 'gi-search__input', type: 'text', placeholder: 'Поиск по названию…', spellcheck: 'false',
		oninput: (e) => { ctx.filter.text = e.target.value.trim().toLowerCase(); ctx.schedule(); } });
	const chips = h('div', { class: 'gi-chips' }, FILTERS.map((f) => h('button', {
		type: 'button', class: ['gi-chip', f.id === 'all' && 'is-on'], dataset: { f: f.id }, text: f.label,
		onclick: () => {
			ctx.filter.cat = f.id;
			for (const b of chips.children) b.classList.toggle('is-on', b.dataset.f === f.id);
			ctx.schedule();
		},
	})));
	const weightText = h('span', { class: 'gi-weight__text' });
	const weightFill = h('i', { class: 'gi-weight__fill' });
	const money = h('span', { class: 'gi-money' });
	const head = h('header', { class: 'gi-head' },
		h('div', { class: 'gi-brand' }, h('b', { text: 'Снаряжение' }), h('span', { text: 'укладка' })),
		h('label', { class: 'gi-search' }, search),
		chips,
		h('div', { class: 'gi-weight', 'data-tip': 'Вес / предел' }, h('div', { class: 'gi-weight__bar' }, weightFill), weightText),
		money,
		h('button', { type: 'button', class: 'gi-close', 'data-tip': 'Закрыть (Esc)', text: '✕', onclick: () => ctx.close() }));

	// the equipment
	const doll = h('div', { class: 'gi-doll', style: { width: px(8.4), height: px(DOLL_H) }, html: FIGURE });
	for (const g of GEAR) {
		const box = h('div', { class: 'gi-slot', dataset: { slot: g.slot, label: g.label },
			style: { left: px(g.x), top: px(g.y), width: px(g.w), height: px(g.h) } });
		box.giBox = { w: g.w * CELL, h: g.h * CELL };
		refs.slots.set(g.slot, box);
		doll.append(box);
	}
	const beltRow = h('div', { class: 'gi-belt', style: { top: px(BELT_Y) } });
	const quickRow = h('div', { class: 'gi-quickrow', style: { top: px(QUICK_Y) } });
	doll.append(h('div', { class: 'gi-doll__label', style: { top: px(BELT_Y - 0.42) }, text: 'Контейнеры артефактов' }), beltRow,
		h('div', { class: 'gi-doll__label', style: { top: px(QUICK_Y - 0.42) }, text: 'Быстрый доступ' }), quickRow);
	for (let i = 0; i < 4; i++) {
		const q = h('div', { class: 'gi-quick', dataset: { quick: i } }, h('span', { class: 'gi-quick__key' }), h('span', { class: 'gi-quick__n' }));
		refs.quick.push(q);
		quickRow.append(q);
	}
	const gearPanel = panel('На себе', null, doll);
	gearPanel.classList.add('gi-panel--gear');

	const carry = h('section', { class: 'gi-col gi-col--carry' });
	const details = h('div', { class: 'gi-inspect' });
	const sideBox = h('div', { class: 'gi-side-boxes' });
	const side = h('section', { class: 'gi-col gi-col--side' }, panel('Осмотр', null, details), sideBox, kit.slot('inventory.side'));
	const foot = h('footer', { class: 'gi-foot' },
		h('span', { html: '<b>ЛКМ</b> тащить · <b>R</b> повернуть · <b>Ctrl</b>+клик надеть/снять · <b>Shift</b>+клик переложить · <b>Shift</b>+тащить разделить · <b>ПКМ</b> меню · <b>2×ЛКМ</b> открыть/использовать · бросить за окно — выбросить' }),
		kit.slot('inventory.footer'));
	const frame = h('div', { class: 'gi-frame' }, head,
		h('div', { class: 'gi-cols' }, h('section', { class: 'gi-col gi-col--gear' }, gearPanel), carry, side), foot);
	const ghost = h('div', { class: 'gi-ghost', hidden: true });
	ctx.root.append(frame, ghost);
	refs.carry = carry;
	refs.side = side;

	function panel(title, meta, body, opts = {}) {
		const metaEl = h('span', { class: 'gi-panel__meta', text: meta || '' });
		const p = h('div', { class: ['gi-panel', opts.class] },
			h('div', { class: 'gi-panel__head' }, h('span', { class: 'gi-panel__title', text: title }), metaEl, opts.tools || null),
			h('div', { class: 'gi-panel__body' }, body));
		p.giMeta = metaEl;
		return p;
	}

	// --------------------------------------------------------------------------------------------- the item look
	function iconImg(it, boxW, boxH, rot) {
		const url = game.icon(it);
		if (!url) return null;
		const w = it.w || 1, hh = it.h || 1;
		const availW = rot ? boxH : boxW, availH = rot ? boxW : boxH;
		const s = Math.min(availW / w, availH / hh) * 0.9;
		const img = h('img', { class: 'gi-item__img', alt: '', draggable: 'false',
			style: { width: `${w * s}px`, height: `${hh * s}px`, transform: `translate(-50%, -50%)${rot ? ' rotate(-90deg)' : ''}` } });
		img.onerror = () => img.remove();
		img.src = url;
		return img;
	}

	const glyph = (name) => {
		const w = String(name || '?').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ');
		return ((w[0] || '?')[0] + ((w[1] || '')[0] || '')).toUpperCase();
	};

	function qtyText(it, n) {
		if (it.cat === 'ammo' && it.count != null) return String(it.count);
		if (n > 1) return `×${n}`;
		if (it.uses != null && (it.max_uses ?? 0) > 1) return `${it.uses}/${it.max_uses}`;
		if (it.mag) return `${it.mag.n}/${it.mag.max}`;
		return '';
	}

	// fill an item element: o = { boxW, boxH, rot, n, inner (items inside it), mark: '' | 'dim' | 'hit' | 'inner-hit', slot }
	function fill(el, it, o) {
		const id = String(it.id);
		const sig = [it.sec, it.name, it.short, it.count, it.uses, it.cond, it.mag?.n, o.n, o.rot ? 1 : 0, o.boxW, o.boxH, o.inner, o.mark, o.slot ? 1 : 0, ctx.selected === id ? 1 : 0, game.icon(it) || ''].join('|');
		if (el.giSig === sig) return;
		el.giSig = sig;
		const has3d = ctx.use3d && it.sec && icons3d.hasModel(it.sec);
		el.className = ['gi-item', `gi-cat-${it.cat || 'misc'}`, o.slot && 'gi-item--slot', o.rot && 'gi-item--rot',
			o.mark && `gi-item--${o.mark}`, ctx.selected === id && 'gi-item--sel', o.n > 1 && 'gi-item--stack',
			has3d && 'gi-item--3d', drag && drag.id === id && 'kit-item--dragging gi-item--drag'].filter(Boolean).join(' ');
		el.replaceChildren();
		const img = iconImg(it, o.boxW, o.boxH, o.rot);
		el.append(h('span', { class: 'gi-item__glyph', text: glyph(it.short || it.name) }));
		if (img) el.append(img);
		el.append(h('span', { class: 'gi-item__name', text: it.short || it.name || it.sec }));
		const q = qtyText(it, o.n);
		if (q) el.append(h('span', { class: 'gi-item__qty', text: q }));
		if (it.cond != null && it.cat !== 'ammo' && !(o.n > 1)) {
			const f = Math.max(0, Math.min(1, it.cond));
			el.append(h('i', { class: ['gi-item__cond', f < 0.3 ? 'is-bad' : f < 0.6 ? 'is-mid' : ''], style: { '--f': f.toFixed(3) } }));
		}
		if (o.inner) el.append(h('span', { class: 'gi-item__inner', 'data-tip': 'Внутри предметов', text: `▤ ${o.inner}` }));
		if (it.quest) el.append(h('span', { class: 'gi-item__quest', text: '!' }));
		if (has3d) icons3d.add(`i${id}`, el, { sec: it.sec, rot: !!o.rot, clip: o.clip || null });
		else icons3d.remove(`i${id}`);
	}

	function itemEl(it) {
		const id = String(it.id);
		let el = els.get(id);
		if (!el) {
			el = h('div', { dataset: { id } });
			els.set(id, el);
		}
		return el;
	}

	// an item into a host (a grid at x, y or a box filled whole)
	function placeIn(host, it, o, seen) {
		const id = String(it.id);
		seen.add(id);
		if (drag && drag.id === id) return; // it is in the hand
		const el = itemEl(it);
		if (el.parentNode !== host) host.append(el);
		if (o.slot) {
			el.style.left = '0px'; el.style.top = '0px';
			el.style.width = `${o.boxW}px`; el.style.height = `${o.boxH}px`;
		} else {
			const d = dims(it, o.rot);
			el.style.left = px(o.x); el.style.top = px(o.y);
			el.style.width = px(d.w); el.style.height = px(d.h);
		}
		fill(el, it, o);
		icons3d.update(`i${id}`, { rot: !!o.rot });
	}

	// ----------------------------------------------------------------------------------------- the filter marks
	function matches(it) {
		const f = ctx.filter;
		if (f.cat !== 'all') {
			const cats = FILTERS.find((x) => x.id === f.cat)?.cats || [];
			if (!cats.includes(it.cat)) return false;
		}
		if (f.text) return `${it.name || ''} ${it.short || ''} ${it.sec || ''}`.toLowerCase().includes(f.text);
		return true;
	}
	const filtering = () => ctx.filter.cat !== 'all' || !!ctx.filter.text;
	function markOf(res, it, members) {
		if (!filtering()) return '';
		if (matches(it) || members.some(matches)) return 'hit';
		if ((isBackpack(ctx.infoOf(it)) || isOutfit(ctx.infoOf(it))) && contentsOf(res, it.id).some(matches)) return 'inner-hit';
		return 'dim';
	}

	// --------------------------------------------------------------------------------------------- the panels
	const NAMES = { pockets: 'Карманы', lining: 'Подкладка' };
	function gridEl(g) {
		let el = refs.grids.get(g.gk);
		if (!el || el.giSpec !== `${g.cols}x${g.rows}`) {
			el = h('div', { class: 'gi-grid', dataset: { gk: g.gk }, style: { width: px(g.cols), height: px(g.rows) } });
			el.giSpec = `${g.cols}x${g.rows}`;
			refs.grids.set(g.gk, el);
		}
		return el;
	}
	function containerPanel(res, c, where) {
		const key = `${where}:${c.key}:${c.grids.map((gk) => { const g = res.grids.get(gk); return `${g.cols}x${g.rows}`; }).join(',')}`;
		let p = refs.panels.get(c.key);
		if (!p || p.giKey !== key) {
			const body = h('div', { class: ['gi-pouches', c.kind === 'pack' && 'gi-pouches--pack'] }, c.grids.map((gk) => gridEl(res.grids.get(gk))));
			let title = NAMES[c.key] || '';
			if (c.kind === 'rig') title = 'Разгрузка';
			if (c.kind === 'pack') title = 'Рюкзак';
			const opened = where === 'side';
			const tools = opened ? h('button', { type: 'button', class: 'gi-panel__x', 'data-tip': 'Закрыть', text: '✕', onclick: () => ctx.actions.toggleOpen(c.owner.id, false) }) : null;
			p = panel(title, '', body, { class: `gi-panel--${c.kind}`, tools });
			p.giKey = key;
			p.giSub = h('span', { class: 'gi-panel__sub' });
			p.querySelector('.gi-panel__title').after(p.giSub);
			refs.panels.set(c.key, p);
		}
		p.giSub.textContent = c.owner ? (c.owner.short || c.owner.name || '') : '';
		let used = 0, total = 0;
		for (const gk of c.grids) {
			const g = res.grids.get(gk);
			total += g.cols * g.rows;
			for (const row of g.occ) for (const v of row) if (v) used++;
		}
		p.giMeta.textContent = `${used}/${total}`;
		return p;
	}
	function placeholder(text, cls) {
		return h('div', { class: ['gi-panel', 'gi-panel--empty', cls] }, h('div', { class: 'gi-panel__empty', text }));
	}

	// --------------------------------------------------------------------------------------------------- render
	let carrySig = '', sideSig = '';
	function render(res) {
		const seen = new Set();
		ctx.root.classList.toggle('gi--3d', ctx.use3d && icons3d.active);

		// the header
		const w = ctx.inv.info.weight.value ?? 0, max = ctx.inv.info.max_weight.value ?? 0;
		weightText.textContent = `${kit.fmt.num(w, 1)} / ${kit.fmt.num(max, 0)} кг`;
		weightFill.style.transform = `scaleX(${max ? Math.min(1, w / max) : 0})`;
		weightFill.parentNode.classList.toggle('is-over', max > 0 && w > max);
		money.textContent = kit.fmt.money(ctx.inv.info.money.value ?? 0);

		// the equipment
		for (const [n, box] of refs.slots) {
			const it = res.slots.get(n);
			box.classList.toggle('is-full', !!it);
			if (it) placeIn(box, it, { slot: true, boxW: box.giBox.w, boxH: box.giBox.h, n: 1, mark: markOf(res, it, []), inner: innerCount(res, it) }, seen);
		}
		// the belt: as many boxes as the outfit takes
		if (refs.belt.length !== res.belt.length) {
			beltRow.replaceChildren();
			refs.belt = res.belt.map((_, i) => h('div', { class: 'gi-belt__slot', dataset: { belt: i } }));
			beltRow.append(...refs.belt);
			if (!refs.belt.length) beltRow.append(h('span', { class: 'gi-belt__none', text: 'нет — у брони нет контейнеров' }));
		}
		res.belt.forEach((it, i) => {
			const box = refs.belt[i];
			box.classList.toggle('is-full', !!it);
			box.classList.toggle('is-extra', i >= (res.beltMax ?? 0));
			if (it) placeIn(box, it, { slot: true, boxW: CELL, boxH: CELL, n: 1, mark: markOf(res, it, []) }, seen);
		});
		// the quick slots (sections: a picture and how many of them the player has)
		ctx.quick.forEach((sec, i) => {
			const q = refs.quick[i];
			q.querySelector('.gi-quick__key').textContent = ctx.quickKeys[i] || String(i + 1);
			let n = 0, any = null;
			if (sec) for (const it of res.byId.values()) if (it.sec === sec) { n += 1; any = any || it; }
			q.querySelector('.gi-quick__n').textContent = sec ? String(n) : '';
			const sig = `${sec}|${n}`;
			if (q.giSig !== sig) {
				q.giSig = sig;
				q.querySelector('img')?.remove();
				q.classList.toggle('is-full', !!sec);
				q.classList.toggle('is-out', !!sec && !n);
				q.dataset.tip = sec ? `${any ? any.name : sec}${n ? '' : ' — нет в рюкзаке'}` : 'Пусто: перетащите сюда расходник';
				if (sec) {
					const img = iconImg(any || { sec, w: 1, h: 1 }, CELL * 0.86, CELL * 0.86, false);
					if (img) q.prepend(img);
				}
			}
		});

		// the carried containers: pockets + lining, the rig of the worn outfit, the worn backpack
		const outfit = res.slots.get(7), pack = res.slots.get(13);
		const rig = outfit && res.containers.get(`rig:${outfit.id}`);
		const bp = pack && res.containers.get(`pack:${pack.id}`);
		const carryList = [res.containers.get('pockets'), res.containers.get('lining'), rig, bp];
		const cs = carryList.map((c) => (c ? containerPanel(res, c, 'carry').giKey : '-')).join(';');
		if (cs !== carrySig) {
			carrySig = cs;
			const row = h('div', { class: 'gi-row' });
			if (carryList[0]) row.append(containerPanel(res, carryList[0], 'carry'));
			if (carryList[1]) row.append(containerPanel(res, carryList[1], 'carry'));
			carry.replaceChildren(row,
				rig ? containerPanel(res, rig, 'carry') : placeholder(outfit ? 'У этой брони нет подсумков' : 'Разгрузка: наденьте броню', 'gi-panel--rig'),
				bp ? containerPanel(res, bp, 'carry') : placeholder('Рюкзака нет: перетащите рюкзак в слот «Рюкзак»', 'gi-panel--pack'));
		}

		// the side: opened containers carried in the ruck, then what has no room
		const opened = ctx.mem.o.map((id) => res.containers.get(`pack:${id}`) || res.containers.get(`rig:${id}`))
			.filter((c) => c && c !== rig && c !== bp);
		const ss = opened.map((c) => containerPanel(res, c, 'side').giKey).join(';') + `|over:${res.overflow.length > 0}`;
		if (ss !== sideSig) {
			sideSig = ss;
			sideBox.replaceChildren(...opened.map((c) => containerPanel(res, c, 'side')));
			if (res.overflow.length) sideBox.append(refs.over || (refs.over = overflowPanel()));
		}

		// the items on the grids of the shown containers
		const shownGrids = new Set();
		for (const c of [...carryList, ...opened]) {
			if (!c) continue;
			const clip = opened.includes(c) ? side : carry;
			for (const gk of c.grids) {
				shownGrids.add(gk);
				const g = res.grids.get(gk);
				const el = gridEl(g);
				for (const cell of g.cells) {
					placeIn(el, cell.it, { x: cell.x, y: cell.y, rot: cell.rot, n: cell.n, clip, mark: markOf(res, cell.it, cell.members), inner: innerCount(res, cell.it) }, seen);
				}
			}
		}
		// no room: a grid that grows, not stored
		if (res.overflow.length) {
			const og = refs.overGrid;
			const cols = 7;
			const occ = [];
			const free = (x, y, w, hh) => {
				if (x + w > cols) return false;
				for (let r = y; r < y + hh; r++) for (let c = x; c < x + w; c++) if (occ[r]?.[c]) return false;
				return true;
			};
			for (const { it, members } of res.overflow) {
				let rot = false;
				let d = dims(it, false);
				if (d.w > cols) { rot = true; d = dims(it, true); }
				let at = null;
				for (let y = 0; !at; y++) for (let x = 0; x + d.w <= cols && !at; x++) if (free(x, y, d.w, d.h)) at = { x, y };
				for (let r = at.y; r < at.y + d.h; r++) { occ[r] = occ[r] || []; for (let c = at.x; c < at.x + d.w; c++) occ[r][c] = 1; }
				placeIn(og, it, { x: at.x, y: at.y, rot, n: 1 + members.length, clip: side, mark: markOf(res, it, members) }, seen);
			}
			og.style.width = px(cols);
			og.style.height = px(Math.max(1, occ.length));
			refs.over.giMeta.textContent = String(res.overflow.length);
		}

		// the items no longer shown: away (a model still on the screen is covered till the game takes it)
		for (const [id, el] of els) {
			if (seen.has(id) || (drag && drag.id === id)) continue;
			icons3d.remove(`i${id}`, { veil: el.isConnected });
			el.remove();
			els.delete(id);
		}
		for (const [gk] of refs.grids) if (!shownGrids.has(gk) && !res.grids.has(gk)) refs.grids.delete(gk);
		renderDetails(res);
	}

	function innerCount(res, it) {
		const inf = ctx.infoOf(it);
		if (!isBackpack(inf) && !isOutfit(inf)) return 0;
		return contentsOf(res, it.id).length;
	}

	function overflowPanel() {
		const og = h('div', { class: 'gi-grid gi-grid--over', dataset: { gk: 'over' } });
		refs.overGrid = og;
		const p = panel('Без места', '', og, { class: 'gi-panel--over' });
		p.querySelector('.gi-panel__body').prepend(h('div', { class: 'gi-over__note', text: 'Не поместилось в контейнеры. Вес считается; разложите вещи или выбросьте лишнее.' }));
		return p;
	}

	// ----------------------------------------------------------------------------------------- the inspection
	let detSig = '';
	const detBox = h('div', { class: 'gi-inspect__view' });
	const detText = h('div', { class: 'gi-inspect__text' });
	details.append(detBox, detText);
	function renderDetails(res) {
		const it = ctx.selected && res.byId.get(ctx.selected);
		const desc = it ? ctx.descOf(it.id) : null;
		const sig = it ? `${it.id}|${it.cond}|${it.count}|${it.uses}|${it.mag?.n}|${desc ? 1 : 0}|${ctx.use3d ? 1 : 0}|${icons3d.hasModel(it.sec) ? 1 : 0}` : '';
		if (sig === detSig) return;
		const old = detSig.split('|')[0];
		detSig = sig;
		if (old) icons3d.remove(`d${old}`);
		detBox.replaceChildren();
		detText.replaceChildren();
		details.classList.toggle('is-empty', !it);
		if (!it) {
			detText.append(h('div', { class: 'gi-inspect__hint', text: 'Щёлкните предмет, чтобы осмотреть его.' }));
			return;
		}
		const boxW = 4 * CELL, boxH = 3 * CELL;
		const has3d = ctx.use3d && icons3d.hasModel(it.sec);
		const view = h('div', { class: ['gi-item', 'gi-item--view', `gi-cat-${it.cat || 'misc'}`, has3d && 'gi-item--3d'] });
		const img = iconImg(it, boxW, boxH, false);
		if (img) view.append(img);
		detBox.append(view);
		if (has3d) { icons3d.add(`d${it.id}`, view, { sec: it.sec, rot: false }); if (!hoverId) icons3d.hover(`d${it.id}`); }
		detText.append(statsOf(it, res), desc ? h('div', { class: 'gi-inspect__desc' }, kit.gameText(desc)) : null);
	}

	// the rows of an item (tooltip and card); addons add rows with the hook inventory.itemStats
	function statsOf(it, res) {
		const w = res.where.get(String(it.id)) || {};
		const members = res.heads.get(String(it.id)) || [];
		const n = 1 + members.length;
		const inf = ctx.infoOf(it);
		const rows = [
			['Размер', `${it.w || 1}×${it.h || 1}`],
			['Вес', n > 1 ? `${kit.fmt.num((it.weight || 0) * n, 2)} кг (×${n})` : `${kit.fmt.num(it.weight || 0, 2)} кг`],
			it.cost != null && ['Цена', kit.fmt.money(n > 1 ? it.cost * n : it.cost)],
			it.cat === 'ammo' && it.count != null && ['Патронов', inf.box ? `${it.count} / ${inf.box}` : it.count],
			it.uses != null && ['Использований', it.max_uses ? `${it.uses} / ${it.max_uses}` : it.uses],
			it.mag && ['Магазин', `${it.mag.n} / ${it.mag.max}`],
			it.upg && ['Улучшений', it.upg],
			w.kind === 'grid' && ['Лежит', placeName(res, w.gk)],
			w.kind === 'slot' && ['Надето', 'в слоте'],
			w.kind === 'belt' && ['Надето', 'на поясе'],
			w.kind === 'over' && ['Лежит', 'без места'],
		].filter(Boolean);
		const spec = res.containers.get(`pack:${it.id}`) || res.containers.get(`rig:${it.id}`);
		if (spec) {
			const cells = spec.grids.reduce((s, gk) => s + res.grids.get(gk).cols * res.grids.get(gk).rows, 0);
			rows.push(['Вмещает', `${spec.grids.map((gk) => `${res.grids.get(gk).cols}×${res.grids.get(gk).rows}`).join(' + ')} (${cells} кл.)`]);
			const inner = contentsOf(res, it.id).length;
			if (inner) rows.push(['Внутри', `${inner} предм.`]);
		}
		kit.hooks.run('inventory.itemStats', rows, { item: it });
		const box = h('div', { class: 'gi-stats' },
			h('div', { class: 'gi-stats__name', text: it.name || it.sec }),
			h('div', { class: `gi-stats__cat gi-cat-${it.cat || 'misc'}`, text: CAT_LABEL[it.cat] || '' }),
			h('dl', { class: 'gi-stats__rows' }, rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: String(v) })])));
		if (it.cond != null && it.cat !== 'ammo') {
			const f = Math.max(0, Math.min(1, it.cond));
			box.append(h('div', { class: 'gi-stats__cond' },
				h('span', { text: 'Состояние' }),
				h('div', { class: ['gi-stats__bar', f < 0.3 ? 'is-bad' : f < 0.6 ? 'is-mid' : ''] }, h('i', { style: { transform: `scaleX(${f})` } })),
				h('b', { text: `${Math.round(f * 100)}%` })));
		}
		return box;
	}
	function placeName(res, gk) {
		const c = res.containers.get(gk.replace(/#\d+$/, ''));
		if (!c) return '';
		if (c.kind === 'pack') return `рюкзак${c.owner ? ` «${c.owner.short || c.owner.name}»` : ''}`;
		if (c.kind === 'rig') return `подсумок ${Number(gk.split('#')[1]) + 1}`;
		return (NAMES[c.key] || c.key).toLowerCase();
	}

	// ------------------------------------------------------------------------------------------- the tooltip
	let tipTimer = 0;
	function tipFor(id, x, y) {
		clearTimeout(tipTimer);
		tipTimer = setTimeout(() => {
			const res = ctx.res;
			const it = res && res.byId.get(id);
			if (!it || drag || hoverId !== id || kit.layers.top()) return;
			const box = statsOf(it, res);
			const desc = ctx.descOf(it.id, () => { if (hoverId === id) tipFor(id, lastMouse.x, lastMouse.y); });
			if (desc) box.append(h('div', { class: 'gi-stats__desc' }, kit.gameText(desc)));
			const el = h('div', { class: 'gi-tip' }, box);
			tooltip.show(el, x, y);
		}, 260);
	}

	// ------------------------------------------------------------------------------------------ hit tests
	const idOf = (t) => t?.closest?.('.gi-item')?.dataset.id || null;
	function setHover(id) {
		if (hoverId === id) return;
		hoverId = id;
		icons3d.hover(id ? `i${id}` : (ctx.selected ? `d${ctx.selected}` : null));
		if (!id) { clearTimeout(tipTimer); tooltip.hide(); }
	}

	frame.addEventListener('mousemove', (e) => {
		lastMouse = { x: e.clientX, y: e.clientY };
		if (drag || pressed) return;
		const id = idOf(e.target);
		if (id !== hoverId) { setHover(id); if (id) tipFor(id, e.clientX, e.clientY); }
		else if (id) tooltip.move(e.clientX, e.clientY);
	});
	frame.addEventListener('mouseleave', () => setHover(null));
	for (const sc of [carry, side]) sc.addEventListener('scroll', () => { tooltip.hide(); icons3d.dirty(); }, { passive: true });

	// ------------------------------------------------------------------------------------- mouse: click / drag
	frame.addEventListener('mousedown', (e) => {
		if (e.button !== 0 || drag) return;
		const id = idOf(e.target);
		if (!id) return;
		const el = els.get(id);
		const r = el.getBoundingClientRect();
		pressed = { id, sx: e.clientX, sy: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
		clearTimeout(tipTimer);
		tooltip.hide();
		e.preventDefault();
	});
	window.addEventListener('mousemove', (e) => {
		lastMouse = { x: e.clientX, y: e.clientY };
		if (pressed && !drag && Math.hypot(e.clientX - pressed.sx, e.clientY - pressed.sy) > 4) {
			const p = pressed;
			pressed = null;
			startDrag(p);
		}
		if (drag) moveDrag();
	});
	window.addEventListener('mouseup', (e) => {
		if (e.button !== 0) return;
		if (drag) { endDrag(true); return; }
		const p = pressed;
		pressed = null;
		if (!p) return;
		const it = ctx.res?.byId.get(p.id);
		if (!it) return;
		if (p.ctrl) ctx.actions.quickEquip(it);
		else if (p.shift) ctx.actions.quickMove(it);
		else ctx.select(p.id);
	});
	frame.addEventListener('dblclick', (e) => {
		const id = idOf(e.target);
		const it = id && ctx.res?.byId.get(id);
		if (it) ctx.actions.primary(it);
	});
	// the right button: the menu. An off-screen browser may give no contextmenu event: its mouseup opens it then
	let ctxAt = 0;
	function openMenu(target, x, y) {
		if (drag) return;
		const id = idOf(target);
		const it = id && ctx.res?.byId.get(id);
		if (it) { setHover(null); ctx.actions.menu(it, x, y); return; }
		const q = target.closest?.('.gi-quick');
		if (q) ctx.actions.quickMenu(Number(q.dataset.quick), x, y);
	}
	frame.addEventListener('contextmenu', (e) => {
		e.preventDefault();
		ctxAt = performance.now();
		openMenu(e.target, e.clientX, e.clientY);
	});
	frame.addEventListener('mouseup', (e) => {
		if (e.button !== 2) return;
		const t = e.target, x = e.clientX, y = e.clientY;
		setTimeout(() => { if (performance.now() - ctxAt > 300 && !kit.layers.top()) openMenu(t, x, y); }, 40);
	});
	window.addEventListener('keydown', (e) => {
		if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
			if (e.key === 'Escape') { e.target.blur(); e.preventDefault(); }
			return;
		}
		if (e.code === 'KeyR' && !e.repeat) {
			if (drag) { rotateDrag(); e.preventDefault(); return; }
			const it = hoverId && ctx.res?.byId.get(hoverId);
			if (it) { ctx.actions.rotate(it); e.preventDefault(); }
			return;
		}
		if (e.key === 'Escape' && drag) { endDrag(false); e.preventDefault(); e.stopImmediatePropagation(); return; }
		if (e.code === 'KeyF' && (e.ctrlKey || e.metaKey)) { search.focus(); search.select(); e.preventDefault(); }
	}, true);

	// ------------------------------------------------------------------------------------------- drag and drop
	function startDrag(p) {
		const res = ctx.res;
		const it = res?.byId.get(p.id);
		const el = els.get(p.id);
		if (!it || !el) return;
		const w = res.where.get(p.id) || {};
		const members = res.heads.get(p.id) || [];
		const r0 = el.getBoundingClientRect();
		const rot = w.kind === 'grid' ? !!w.rot : false;
		const d = dims(it, rot);
		drag = { id: p.id, it, from: w, rot, members, n: 1 + members.length, el, shift: p.shift, target: null,
			dx: Math.min(p.dx, d.w * CELL - 6), dy: Math.min(p.dy, d.h * CELL - 6) };
		setHover(null);
		el.classList.add('kit-item--dragging', 'gi-item--drag');
		el.style.width = px(d.w);
		el.style.height = px(d.h);
		el.style.left = `${r0.left}px`;
		el.style.top = `${r0.top}px`;
		document.body.append(el);
		el.giSig = null;
		fill(el, it, { rot, n: drag.n, boxW: d.w * CELL, boxH: d.h * CELL, inner: innerCount(res, it) });
		icons3d.update(`i${p.id}`, { rot });
		frame.classList.add('gi-frame--dragging');
		highlightTargets(true);
		moveDrag();
	}

	// where the slots/belt/quick boxes would take the dragged item: lit while it is carried
	function highlightTargets(on) {
		const it = drag?.it;
		const inf = it ? ctx.infoOf(it) : null;
		for (const [n, box] of refs.slots) box.classList.toggle('is-can', !!on && !!inf && (SLOT_FITS[inf.slot] || []).includes(n) && it.cat !== 'artefact');
		for (const b of refs.belt) b.classList.toggle('is-can', !!on && it?.cat === 'artefact');
		for (const q of refs.quick) q.classList.toggle('is-can', !!on && !!inf?.quick);
	}

	function moveDrag() {
		const d = drag;
		const left = lastMouse.x - d.dx, top = lastMouse.y - d.dy;
		d.el.style.left = `${left}px`;
		d.el.style.top = `${top}px`;
		d.target = evaluate(left, top);
		paintGhost();
		icons3d.dirty();
	}

	function evaluate(left, top) {
		const d = drag;
		const res = ctx.res;
		const fr = frame.getBoundingClientRect();
		const mx = lastMouse.x, my = lastMouse.y;
		if (mx < fr.left || mx > fr.right || my < fr.top || my > fr.bottom) return { kind: 'out', ok: d.from.kind !== 'member' };
		const under = document.elementFromPoint(mx, my);
		if (!under) return null;
		const it = d.it;
		const inf = ctx.infoOf(it);
		// onto an item: a stack of the same, a box of the same ammo
		const tid = idOf(under);
		if (tid && tid !== d.id) {
			const t = res.byId.get(tid);
			const tw = res.where.get(tid);
			if (t && tw && (tw.kind === 'grid' || tw.kind === 'over')) {
				const kA = stackKey(it, inf, ctx.cfg), kB = stackKey(t, ctx.infoOf(t), ctx.cfg);
				const tn = 1 + (res.heads.get(tid) || []).length;
				if (kA && kA === kB && d.from.kind !== 'slot' && d.from.kind !== 'belt') {
					const room = ctx.cfg.stackMax - tn;
					return { kind: 'stack', id: tid, el: els.get(tid), ok: room > 0, room };
				}
				if (it.cat === 'ammo' && t.cat === 'ammo' && it.sec === t.sec) {
					const box = ctx.infoOf(t).box || 0;
					return { kind: 'merge', id: tid, el: els.get(tid), ok: !box || (t.count ?? 0) < box };
				}
			}
		}
		const slotEl = under.closest('.gi-slot');
		if (slotEl) {
			const n = Number(slotEl.dataset.slot);
			const ok = it.cat !== 'artefact' && (SLOT_FITS[inf.slot] || []).includes(n) && !(d.from.kind === 'slot' && d.from.slot === n);
			return { kind: 'slot', slot: n, el: slotEl, ok, swap: res.slots.get(n) || null };
		}
		const beltEl = under.closest('.gi-belt__slot');
		if (beltEl) {
			const i = Number(beltEl.dataset.belt);
			const other = res.belt[i];
			const ok = it.cat === 'artefact' && i < (res.beltMax ?? 0) && !(other && String(other.id) === d.id);
			return { kind: 'belt', index: i, el: beltEl, ok, swap: other || null };
		}
		const qEl = under.closest('.gi-quick');
		if (qEl) return { kind: 'quick', index: Number(qEl.dataset.quick), el: qEl, ok: !!inf.quick };
		const gEl = under.closest('.gi-grid');
		if (gEl && gEl.dataset.gk !== 'over') {
			const gk = gEl.dataset.gk;
			const g = res.grids.get(gk);
			if (!g) return null;
			const rect = gEl.getBoundingClientRect();
			const dd = dims(it, d.rot);
			const x = Math.max(0, Math.min(g.cols - dd.w, Math.round((left - rect.left) / CELL)));
			const y = Math.max(0, Math.min(g.rows - dd.h, Math.round((top - rect.top) / CELL)));
			let ok = dd.w <= g.cols && dd.h <= g.rows && !insideOf(ctx.mem, gk, d.id);
			if (ok) {
				for (let r = y; r < y + dd.h && ok; r++) for (let c = x; c < x + dd.w; c++) {
					const v = g.occ[r][c];
					if (v && v !== d.id) { ok = false; break; }
				}
			}
			return { kind: 'grid', gk, x, y, rot: d.rot, ok, rect: { left: rect.left + x * CELL, top: rect.top + y * CELL, w: dd.w * CELL, h: dd.h * CELL } };
		}
		return null;
	}

	function paintGhost() {
		const t = drag.target;
		for (const e of frame.querySelectorAll('.is-target')) e.classList.remove('is-target', 'is-bad');
		if (!t || t.kind === 'out') {
			ghost.hidden = true;
			frame.classList.toggle('gi-frame--out', !!t);
			return;
		}
		frame.classList.remove('gi-frame--out');
		if (t.kind === 'grid') {
			ghost.hidden = false;
			ghost.className = ['gi-ghost', t.ok ? 'is-ok' : 'is-bad'].join(' ');
			Object.assign(ghost.style, { left: `${t.rect.left}px`, top: `${t.rect.top}px`, width: `${t.rect.w}px`, height: `${t.rect.h}px` });
			return;
		}
		ghost.hidden = true;
		if (t.el) t.el.classList.add('is-target', ...(t.ok ? [] : ['is-bad']));
	}

	function rotateDrag() {
		const d = drag;
		if ((d.it.w || 1) === (d.it.h || 1)) return;
		d.rot = !d.rot;
		const dd = dims(d.it, d.rot);
		[d.dx, d.dy] = [Math.min(d.dy, dd.w * CELL - 6), Math.min(d.dx, dd.h * CELL - 6)];
		d.el.style.width = px(dd.w);
		d.el.style.height = px(dd.h);
		d.el.giSig = null;
		fill(d.el, d.it, { rot: d.rot, n: d.n, boxW: dd.w * CELL, boxH: dd.h * CELL, inner: innerCount(ctx.res, d.it) });
		icons3d.update(`i${d.id}`, { rot: d.rot });
		moveDrag();
	}

	function endDrag(drop) {
		const d = drag;
		if (!d) return;
		ghost.hidden = true;
		for (const e of frame.querySelectorAll('.is-target')) e.classList.remove('is-target', 'is-bad');
		frame.classList.remove('gi-frame--dragging', 'gi-frame--out');
		highlightTargets(false);
		const t = d.target;
		if (drop && t && t.kind === 'out') icons3d.remove(`i${d.id}`, { veil: true });
		drag = null;
		d.el.classList.remove('kit-item--dragging', 'gi-item--drag');
		d.el.giSig = null;
		d.el.remove(); // the next render puts it where the data says
		if (drop && t && t.ok) ctx.actions.drop({ id: d.id, it: d.it, from: d.from, n: d.n, split: d.shift && (d.n > 1 || (d.it.cat === 'ammo' && (d.it.count ?? 0) > 1)), rot: d.rot }, t);
		ctx.schedule();
	}

	// the view hides / the page closes: nothing in the hand
	function cancel() {
		if (drag) endDrag(false);
		pressed = null;
		setHover(null);
		tooltip.hide();
	}

	return { render, cancel, frame, search, get dragging() { return !!drag; } };
}
