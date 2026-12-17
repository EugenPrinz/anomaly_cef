// grid_inventory: what the player does. A placement (grid, x, y, turn, stacks, belt order, open containers) is the
// addon's own data and changes at once; a change of the game goes through the SDK of the kit (game.call: actor.equip /
// unequip / use / drop, item.unload - the game asks the player for inventory.write the first time) or through the
// addon's Lua (ammo boxes merge/split, quick slots). The page shows the result at once (ctx.override) and the data of
// the game confirms it; an error puts it back.
import kit, { game } from '/kit/js/kit.js';
import { dims, SLOT_FITS, stackKey, insideOf, contentsOf, isBackpack, isOutfit } from './model.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createActions(ctx) {
	const res = () => ctx.res;
	const where = (it) => res().where.get(String(it.id)) || {};
	const membersOf = (it) => res().heads.get(String(it.id)) || [];

	function report(e, what) {
		const code = e && e.code;
		if (code === 'E_PERMISSION') kit.toast({ kind: 'warn', title: 'Нет разрешения', text: 'Аддону не разрешено менять инвентарь (inventory.write).' });
		else if (code === 'E_OFFLINE') kit.toast({ kind: 'info', text: 'Это работает только в игре.' });
		else kit.toast({ kind: 'bad', title: what || 'Не вышло', text: (e && e.message) || String(e || '') });
	}
	// a plain browser: the pretend game of the kit has no inventory writes in its SDK - its old 'act' path stands in
	const SHIM = { 'actor.equip': (id, slot) => ['equip', id, { slot: slot ?? 1 }], 'actor.unequip': (id) => ['unequip', id, {}],
		'actor.use': (id) => ['use', id, {}], 'actor.drop': (id) => ['drop', id, {}], 'item.unload': (id) => ['unload', id, {}] };
	async function call(fn, ...args) {
		if (!kit.bridge.inGame && SHIM[fn]) {
			const [a, id, extra] = SHIM[fn](...args);
			const r = await game.act(a, id, { ...extra, optimistic: false });
			if (!r || r.ok === false) throw new kit.GameError('E_FAILED', r?.error || 'refused');
			return true;
		}
		return game.call(fn, ...args);
	}
	async function sdk(fn, ...args) {
		try { await call(fn, ...args); return true; } catch (e) { report(e); return false; }
	}
	async function lua(kind, data) {
		try {
			const r = await ctx.lua(kind, data);
			if (!r.ok) { report({ message: r.error || 'отказ' }); return null; }
			return r;
		} catch (e) { report(e); return null; }
	}

	// keep a copy of mem to put back on a failure
	const snap = () => JSON.stringify(ctx.mem);
	const restore = (s) => { Object.assign(ctx.mem, JSON.parse(s)); ctx.changed(); };

	// the item leaves its stack: its members stay where it was, the first of them is their head now
	function detach(it) {
		const id = String(it.id);
		const mem = ctx.mem;
		if (mem.s[id]) { delete mem.s[id]; return; }
		const members = membersOf(it);
		if (!members.length) return;
		const nh = String(members[0].id);
		delete mem.s[nh];
		if (mem.p[id]) mem.p[nh] = mem.p[id];
		for (const m of members.slice(1)) mem.s[m.id] = nh;
	}

	// a free spot for an item on these grids (the item's own cells count as free)
	function spotIn(gks, it) {
		const id = String(it.id);
		for (const gk of gks) {
			const g = res().grids.get(gk);
			if (!g || insideOf(ctx.mem, gk, id)) continue;
			for (const rot of [false, true]) {
				const d = dims(it, rot);
				if (rot && d.w === d.h) continue;
				for (let y = 0; y + d.h <= g.rows; y++) for (let x = 0; x + d.w <= g.cols; x++) {
					let ok = true;
					for (let r = y; r < y + d.h && ok; r++) for (let c = x; c < x + d.w; c++) { const v = g.occ[r][c]; if (v && v !== id) { ok = false; break; } }
					if (ok) return { gk, x, y, rot };
				}
			}
		}
		return null;
	}
	const gridsOf = (name) => {
		const r = res();
		if (name === 'backpack') { const b = r.slots.get(13); return (b && r.containers.get(`pack:${b.id}`)?.grids) || []; }
		if (name === 'rig') { const o = r.slots.get(7); return (o && r.containers.get(`rig:${o.id}`)?.grids) || []; }
		return r.containers.get(name)?.grids || [];
	};

	// ------------------------------------------------------------------------------------------------ moves
	async function moveTo(it, gk, x, y, rot, n) {
		const id = String(it.id);
		const w = where(it);
		const mem = ctx.mem;
		const members = membersOf(it);
		if (w.kind === 'slot' || w.kind === 'belt') {
			const s = snap();
			mem.p[id] = [gk, x, y, rot ? 1 : 0];
			delete mem.b[id];
			ctx.override(id, { slot: null, belt: false });
			ctx.changed();
			if (!(await sdk('actor.unequip', it.id))) { ctx.override(id, null); restore(s); }
			return;
		}
		if (n != null && n < 1 + members.length) {
			// a part of a stack: the last n members go, the first of them heads them there
			const moved = members.slice(members.length - n);
			const nh = String(moved[0].id);
			delete mem.s[nh];
			for (const m of moved.slice(1)) mem.s[m.id] = nh;
			mem.p[nh] = [gk, x, y, rot ? 1 : 0];
		} else {
			if (mem.s[id]) delete mem.s[id];
			mem.p[id] = [gk, x, y, rot ? 1 : 0];
		}
		ctx.changed();
	}

	// onto a stack of the same items (page-side: every item stays an object of the game)
	function stackOnto(it, n, targetId, room) {
		const mem = ctx.mem;
		const members = membersOf(it);
		const group = [...members].reverse();
		group.push(it); // the members first, the head last: a head that goes takes nothing with it
		const k = Math.min(room, n ?? group.length, group.length);
		const movers = group.slice(0, k);
		const headGoes = movers.includes(it);
		if (headGoes && members.length > movers.length - 1) detach(it);
		for (const m of movers) { mem.s[m.id] = String(targetId); delete mem.p[m.id]; }
		ctx.changed();
	}

	async function equipTo(it, slot, swap) {
		const id = String(it.id);
		const w = where(it);
		if (w.kind === 'slot' && w.slot === slot) return;
		const mem = ctx.mem;
		const s = snap();
		detach(it);
		const was = mem.p[id];
		delete mem.p[id];
		delete mem.b[id];
		if (swap && String(swap.id) !== id) {
			// the item that was there takes the place of this one (if it fits there; else the first free spot)
			if (w.kind === 'grid' && was) mem.p[swap.id] = [was[0], was[1], was[2], 0];
			ctx.override(swap.id, { slot: w.kind === 'slot' ? w.slot : null });
		}
		ctx.override(id, { slot, belt: false });
		ctx.changed();
		const ok = await sdk('actor.equip', it.id, slot);
		if (!ok) {
			ctx.override(id, null);
			if (swap) ctx.override(swap.id, null);
			restore(s);
			return;
		}
		// between two slots (the second and the first weapon): the other one goes to the slot this one left
		if (swap && w.kind === 'slot' && (SLOT_FITS[ctx.infoOf(swap).slot] || []).includes(w.slot)) await sdk('actor.equip', swap.id, w.slot);
	}

	async function toBelt(it, index, swap) {
		const id = String(it.id);
		const w = where(it);
		const mem = ctx.mem;
		if (w.kind === 'belt') { // a new order on the belt only
			if (swap) mem.b[swap.id] = w.index;
			mem.b[id] = index;
			ctx.changed();
			return;
		}
		const used = res().belt.filter(Boolean).length;
		if (!swap && used >= (res().beltMax ?? 0)) { kit.toast({ kind: 'warn', text: 'На поясе нет места: нужна броня с контейнерами.' }); return; }
		const s = snap();
		detach(it);
		const was = mem.p[id];
		delete mem.p[id];
		mem.b[id] = index;
		if (swap) {
			if (was) mem.p[swap.id] = was;
			delete mem.b[swap.id];
			ctx.override(swap.id, { belt: false });
			ctx.changed();
			if (!(await sdk('actor.unequip', swap.id))) { ctx.override(swap.id, null); restore(s); return; }
		}
		ctx.override(id, { belt: true, slot: null });
		ctx.changed();
		if (!(await sdk('actor.equip', it.id))) { ctx.override(id, null); restore(s); }
	}

	async function unequip(it) {
		const id = String(it.id);
		const s = snap();
		delete ctx.mem.p[id]; // the first free spot (autoplace)
		delete ctx.mem.b[id];
		ctx.override(id, { slot: null, belt: false });
		ctx.changed();
		if (!(await sdk('actor.unequip', it.id))) { ctx.override(id, null); restore(s); }
	}

	// the first ui slot this item may take: a free one, else its own (the item there goes where this one was)
	function slotFor(it) {
		const inf = ctx.infoOf(it);
		const fits = SLOT_FITS[inf.slot] || [];
		if (!fits.length || it.cat === 'artefact') return null;
		const free = fits.find((n) => !res().slots.get(n));
		return free ?? fits[0];
	}

	async function equip(it) {
		if (it.cat === 'artefact') {
			const i = res().belt.findIndex((x, n) => !x && n < (res().beltMax ?? 0));
			if (i < 0) { kit.toast({ kind: 'warn', text: 'На поясе нет места.' }); return; }
			return toBelt(it, i, null);
		}
		const slot = slotFor(it);
		if (slot == null) { kit.toast({ kind: 'info', text: 'Это не надевается.' }); return; }
		return equipTo(it, slot, res().slots.get(slot) || null);
	}

	// ------------------------------------------------------------------------------------------- the game
	async function use(it) {
		const id = String(it.id);
		detach(it);
		if (!(it.uses > 1)) ctx.override(id, { gone: true });
		ctx.changed();
		if (!(await sdk('actor.use', it.id))) ctx.override(id, null);
	}

	async function unload(it) {
		if (await sdk('item.unload', it.id)) ctx.inv.refresh();
	}

	// drop items on the ground, paced under the limit of the game (20 a second)
	async function dropAll(list) {
		const ids = list.map((x) => String(x.id));
		for (const id of ids) ctx.override(id, { gone: true }, 8000);
		ctx.changed();
		let n = 0;
		for (const id of ids) {
			if (n && n % 18 === 0) await sleep(1050);
			n++;
			try { await call('actor.drop', Number(id)); } catch (e) { ctx.override(id, null); ctx.changed(); report(e, 'Не выброшено'); if (e.code === 'E_PERMISSION') break; }
		}
	}

	async function dropGround(it, n) {
		const members = membersOf(it);
		let list = [it, ...members];
		if (n != null && n < list.length) list = [...members].reverse().slice(0, n);
		const inf = ctx.infoOf(it);
		if ((isBackpack(inf) || isOutfit(inf)) && list.includes(it)) {
			const inner = contentsOf(res(), it.id);
			if (inner.length) {
				const v = await kit.modal({ title: 'Выбросить', width: 480,
					body: `Внутри «${it.short || it.name}» ${inner.length} предм. Выбросить вместе с ними?`,
					buttons: [{ label: 'Отмена', value: null }, { label: 'Только его', value: 'one' }, { label: 'Вместе с содержимым', value: 'all', variant: 'primary' }] });
				if (!v) return;
				if (v === 'all') list = [...list, ...inner];
			}
		}
		await dropAll(list);
	}

	async function splitAmmo(it, n, gk, x, y, rot) {
		const r = await lua('split', { id: it.id, n });
		if (!r) return;
		if (r.id != null) {
			const nid = String(r.id);
			ctx.fresh.set(nid, Date.now() + 10000);
			if (gk) ctx.mem.p[nid] = [gk, x, y, rot ? 1 : 0];
			ctx.changed();
		}
		ctx.inv.refresh();
	}

	async function mergeAmmo(it, target) {
		if (await lua('merge', { from: it.id, to: target })) ctx.inv.refresh();
	}

	async function setQuick(index, it) {
		if (await lua('quick', { i: index, sec: it.sec })) kit.toast({ kind: 'good', text: `Быстрый слот ${index + 1}: ${it.short || it.name}` });
	}

	function rotate(it) {
		const w = where(it);
		if (w.kind !== 'grid' || (it.w || 1) === (it.h || 1)) return;
		const g = res().grids.get(w.gk);
		const d = dims(it, !w.rot);
		const id = String(it.id);
		if (w.x + d.w > g.cols || w.y + d.h > g.rows) return;
		for (let r = w.y; r < w.y + d.h; r++) for (let c = w.x; c < w.x + d.w; c++) { const v = g.occ[r][c]; if (v && v !== id) return; }
		ctx.mem.p[id] = [w.gk, w.x, w.y, w.rot ? 0 : 1];
		ctx.changed();
	}

	function toggleOpen(id, on) {
		id = String(id);
		const o = ctx.mem.o.filter((x) => x !== id);
		if (on ?? !ctx.mem.o.includes(id)) o.unshift(id);
		ctx.mem.o = o.slice(0, 3);
		ctx.changed();
	}

	// identical single items of one container into stacks
	function gather(it) {
		const w = where(it);
		if (w.kind !== 'grid') return;
		const key = stackKey(it, ctx.infoOf(it), ctx.cfg);
		if (!key) return;
		const ck = w.gk.replace(/#\d+$/, '');
		const c = res().containers.get(ck);
		const cells = c.grids.flatMap((gk) => res().grids.get(gk).cells).filter((cl) => stackKey(cl.it, ctx.infoOf(cl.it), ctx.cfg) === key);
		const all = cells.flatMap((cl) => [cl.it, ...cl.members]);
		const max = ctx.cfg.stackMax;
		const mem = ctx.mem;
		for (let i = 0; i < all.length; i += max) {
			const head = String(all[i].id);
			const was = cells.find((cl) => String(cl.it.id) === head);
			delete mem.s[head];
			if (!mem.p[head] && was) mem.p[head] = [res().where.get(head).gk, was.x, was.y, was.rot ? 1 : 0];
			for (const m of all.slice(i + 1, i + max)) { mem.s[m.id] = head; delete mem.p[m.id]; }
		}
		ctx.changed();
	}

	async function askAmount(it, n, what) {
		const ammo = it.cat === 'ammo';
		const max = ammo ? (it.count ?? 1) - 1 : n - 1;
		if (max < 1) return null;
		return kit.amount({ title: what, text: `${it.short || it.name}: ${ammo ? 'сколько патронов отделить' : 'сколько штук отделить'}`, max, value: Math.max(1, Math.floor((max + (ammo ? 1 : 1)) / 2)) });
	}

	// ------------------------------------------------------------------------------------- the drop of a drag
	async function drop(d, t) {
		const it = d.it;
		let n = null;
		if (d.split && t.kind !== 'slot' && t.kind !== 'belt' && t.kind !== 'quick') {
			n = await askAmount(it, d.n, 'Разделить');
			if (!n) return;
		}
		switch (t.kind) {
		case 'grid':
			if (it.cat === 'ammo' && n) return splitAmmo(it, n, t.gk, t.x, t.y, t.rot);
			return moveTo(it, t.gk, t.x, t.y, t.rot, n);
		case 'stack': return stackOnto(it, n, t.id, t.room);
		case 'merge': return mergeAmmo(it, t.id);
		case 'slot': return equipTo(it, t.slot, t.swap);
		case 'belt': return toBelt(it, t.index, t.swap);
		case 'quick': return setQuick(t.index, it);
		case 'out':
			if (it.cat === 'ammo' && n) {
				kit.toast({ kind: 'info', text: 'Отделите патроны в сетку, затем выбросьте пачку.' });
				return;
			}
			return dropGround(it, n);
		default:
		}
	}

	// ------------------------------------------------------------------------------------------- shortcuts
	// Ctrl+click: put on / take off (a consumable: use)
	function quickEquip(it) {
		const w = where(it);
		if (w.kind === 'slot' || w.kind === 'belt') return unequip(it);
		const inf = ctx.infoOf(it);
		if (it.cat === 'artefact' || (SLOT_FITS[inf.slot] || []).length) return equip(it);
		if (it.cat === 'consumable') return use(it);
		kit.toast({ kind: 'info', text: 'Это не надевается.' });
	}

	// Shift+click: into another container (backpack <-> vest and pockets)
	function quickMove(it) {
		const w = where(it);
		if (w.kind === 'slot' || w.kind === 'belt') return unequip(it);
		const here = w.kind === 'grid' ? w.gk.replace(/#\d+$/, '') : null;
		const pack = gridsOf('backpack'), rig = gridsOf('rig'), pockets = gridsOf('pockets');
		const inPack = here && pack.length && pack[0].startsWith(`${here}#`);
		const order = inPack ? [rig, pockets, gridsOf('lining')] : [pack, rig, pockets, gridsOf('lining')];
		for (const list of order) {
			const gks = list.filter((gk) => !here || !gk.startsWith(`${here}#`));
			const s = spotIn(gks, it);
			if (s) return moveTo(it, s.gk, s.x, s.y, s.rot, null);
		}
		kit.toast({ kind: 'warn', text: 'Некуда переложить: нет места.' });
	}

	// double click: open a container, use a consumable, else put on / take off
	function primary(it) {
		const inf = ctx.infoOf(it);
		const w = where(it);
		const worn = w.kind === 'slot';
		if (!worn && (isBackpack(inf) || isOutfit(inf)) && res().containers.has(isBackpack(inf) ? `pack:${it.id}` : `rig:${it.id}`)) return toggleOpen(it.id);
		if (it.cat === 'consumable') return use(it);
		return quickEquip(it);
	}

	// ------------------------------------------------------------------------------------------- the menu
	async function menu(it, x, y) {
		ctx.select(String(it.id));
		const w = where(it);
		const inf = ctx.infoOf(it);
		const n = 1 + membersOf(it).length;
		const worn = w.kind === 'slot' || w.kind === 'belt';
		const canWear = it.cat === 'artefact' || (SLOT_FITS[inf.slot] || []).length > 0;
		const ck = isBackpack(inf) ? `pack:${it.id}` : isOutfit(inf) ? `rig:${it.id}` : null;
		const box = ck && res().containers.get(ck);
		const open = ctx.mem.o.includes(String(it.id));
		const key = stackKey(it, inf, ctx.cfg);
		const items = [
			it.cat === 'consumable' && { id: 'use', label: n > 1 ? 'Использовать одну' : 'Использовать', hotkey: '2×ЛКМ', onSelect: () => use(it) },
			canWear && !worn && { id: 'equip', label: it.cat === 'artefact' ? 'На пояс' : 'Надеть', hotkey: 'Ctrl+ЛКМ', onSelect: () => equip(it) },
			worn && { id: 'unequip', label: 'Снять', hotkey: 'Ctrl+ЛКМ', onSelect: () => unequip(it) },
			box && w.kind !== 'slot' && { id: 'open', label: open ? 'Закрыть' : 'Открыть', hotkey: '2×ЛКМ', onSelect: () => toggleOpen(it.id) },
			it.mag && it.mag.n > 0 && { id: 'unload', label: 'Разрядить', onSelect: () => unload(it) },
			w.kind === 'grid' && (it.w || 1) !== (it.h || 1) && { id: 'rotate', label: 'Повернуть', hotkey: 'R', onSelect: () => rotate(it) },
			(n > 1 || (it.cat === 'ammo' && (it.count ?? 0) > 1)) && (w.kind === 'grid' || w.kind === 'over') && { id: 'split', label: 'Разделить…', hotkey: 'Shift+тащить', onSelect: () => splitHere(it, n) },
			key && w.kind === 'grid' && { id: 'gather', label: 'Сложить одинаковые', onSelect: () => gather(it) },
			(w.kind === 'grid' || w.kind === 'over') && { id: 'move', label: 'Переложить', hotkey: 'Shift+ЛКМ', onSelect: () => quickMove(it) },
			inf.quick && { id: 'quick', label: 'В быстрый слот…', onSelect: () => quickPick(it, x, y) },
			'-',
			{ id: 'drop', label: n > 1 ? `Выбросить все (${n})` : 'Выбросить', danger: true, onSelect: () => dropGround(it, null) },
			n > 1 && { id: 'drop_n', label: 'Выбросить сколько-то…', danger: true, onSelect: async () => { const k = await kit.amount({ title: 'Выбросить', text: it.short || it.name, max: n, value: 1 }); if (k) dropGround(it, k); } },
		].filter(Boolean);
		kit.hooks.run('inventory.itemMenu', items, { item: it, grid: w.gk || null, where: w });
		await kit.contextMenu({ items, x, y, title: it.name });
	}

	async function splitHere(it, n) {
		const k = await askAmount(it, n, 'Разделить');
		if (!k) return;
		const w = where(it);
		const here = w.kind === 'grid' ? [w.gk, ...res().containers.get(w.gk.replace(/#\d+$/, '')).grids] : [];
		const probe = { ...it, id: -1 };
		const s = spotIn([...here, ...gridsOf('backpack'), ...gridsOf('rig'), ...gridsOf('pockets'), ...gridsOf('lining')], probe);
		if (!s) { kit.toast({ kind: 'warn', text: 'Нет места для второй части.' }); return; }
		if (it.cat === 'ammo') return splitAmmo(it, k, s.gk, s.x, s.y, s.rot);
		return moveTo(it, s.gk, s.x, s.y, s.rot, k);
	}

	async function quickPick(it, x, y) {
		const items = ctx.quick.map((sec, i) => ({ id: i, label: `Слот ${ctx.quickKeys[i] || i + 1}${sec ? ` (сейчас: ${ctx.nameOf(sec)})` : ''}`, onSelect: () => setQuick(i, it) }));
		await kit.contextMenu({ items, x, y, title: 'Быстрый доступ' });
	}

	function quickMenu(i, x, y) {
		kit.contextMenu({ x, y, title: `Быстрый слот ${ctx.quickKeys[i] || i + 1}`, items: [{ id: 'hint', label: 'Перетащите сюда расходник', disabled: true }] });
	}

	return { drop, quickEquip, quickMove, primary, menu, quickMenu, rotate, toggleOpen, use, equip, unequip, dropGround };
}
