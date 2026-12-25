// grid_inventory: what the player does. A placement (grid, x, y, turn, stacks, belt order, open containers) is the
// addon's own data and changes at once; a change of the game goes through the SDK of the kit (game.call: actor.equip /
// unequip / use / drop / transfer, item.unload - the game asks the player for inventory.write the first time) or
// through the addon's Lua (ammo boxes merge/split, quick slots). The page shows the result at once (ctx.override) and
// the data of the game confirms it; an error puts it back.
//
// Two owners: the player ('actor') and the container followed now ('box'). An item that changes owner takes its
// place with it: the target owner's layout gets it where it was dropped (or the first free spot), the source forgets it.
import { tx } from '/kit/js/lang.js';
import kit, { game } from '/kit/js/kit.js';
import { dims, SLOT_FITS, stackKey, insideOf, contentsOf, isBackpack, isOutfit } from './model.js';
import { tut } from './board.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createActions(ctx) {
	const loc = (it) => ctx.find(it.id) || { owner: 'actor', res: ctx.res, mem: ctx.mem };
	const where = (it) => loc(it).res.where.get(String(it.id)) || {};
	const membersOf = (it) => loc(it).res.heads.get(String(it.id)) || [];
	const otherOf = (owner) => (owner === 'box' ? 'actor' : 'box');

	function report(e, what) {
		const code = e && e.code;
		if (code === 'E_PERMISSION') kit.toast({ kind: 'warn', title: tx('Нет разрешения', 'Not allowed'), text: tx('Аддону не разрешено менять инвентарь (inventory.write).', 'The addon may not change the inventory (inventory.write).') });
		else if (code === 'E_OFFLINE') kit.toast({ kind: 'info', text: tx('Это работает только в игре.', 'This works only in the game.') });
		else kit.toast({ kind: 'bad', title: what || tx('Не вышло', 'Did not work'), text: (e && e.message) || String(e || '') });
	}
	// a plain browser: the pretend game of the kit has no inventory writes in its SDK - its old 'act' path stands in
	const SHIM = { 'actor.equip': (id, slot) => ['equip', id, { slot: slot ?? 1 }], 'actor.unequip': (id) => ['unequip', id, {}],
		'actor.use': (id) => ['use', id, {}], 'actor.drop': (id) => ['drop', id, {}], 'item.unload': (id) => ['unload', id, {}],
		'actor.transfer': (id, to) => ['move', id, { to: to === 'actor' ? 'actor' : 'box' }] };
	async function call(fn, ...args) {
		if (!kit.bridge.inGame && SHIM[fn]) {
			const [a, id, extra] = SHIM[fn](...args);
			const r = await game.act(a, id, { ...extra, optimistic: false });
			if (!r || r.ok === false) throw new kit.GameError('E_FAILED', r?.error || 'refused');
			return true;
		}
		return game.call(fn, ...args);
	}
	// every change of the game is checked against the game's own state afterwards (ctx.reconcile: full snapshots now
	// and after the equip/holster animations), so the page converges even when a change lands late or without a push
	async function sdk(fn, ...args) {
		try { await call(fn, ...args); ctx.reconcile(); return true; } catch (e) { report(e); ctx.reconcile(); return false; }
	}
	async function lua(kind, data) {
		try {
			const r = await ctx.lua(kind, data);
			if (!r.ok) { report({ message: r.error || tx('отказ', 'refused') }); return null; }
			return r;
		} catch (e) { report(e); return null; }
	}

	// a copy of both layouts to put back on a failure
	const snap = () => JSON.stringify({ a: ctx.mem, b: ctx.box?.mem ?? null, id: ctx.box?.id ?? null });
	const restore = (s) => {
		const v = JSON.parse(s);
		Object.assign(ctx.mem, v.a);
		if (v.b && ctx.box && ctx.box.id === v.id) Object.assign(ctx.box.mem, v.b);
		ctx.changed();
	};

	// the item leaves its stack: its members stay where it was, the first of them is their head now
	function detach(it) {
		const id = String(it.id);
		const { mem } = loc(it);
		if (mem.s[id]) { delete mem.s[id]; return; }
		const members = membersOf(it);
		if (!members.length) return;
		const nh = String(members[0].id);
		delete mem.s[nh];
		if (mem.p[id]) mem.p[nh] = mem.p[id];
		for (const m of members.slice(1)) mem.s[m.id] = nh;
	}

	// a free spot for an item on these grids of an owner (the item's own cells count as free)
	function spotIn(owner, gks, it) {
		const r = ctx.resOf(owner);
		const id = String(it.id);
		if (!r) return null;
		for (const gk of gks) {
			const g = r.grids.get(gk);
			if (!g || (owner === 'actor' && insideOf(ctx.mem, gk, id))) continue;
			for (const rot of [false, true]) {
				const d = dims(it, rot);
				if (rot && d.w === d.h) continue;
				for (let y = 0; y + d.h <= g.rows; y++) for (let x = 0; x + d.w <= g.cols; x++) {
					let ok = true;
					for (let rr = y; rr < y + d.h && ok; rr++) for (let c = x; c < x + d.w; c++) { const v = g.occ[rr][c]; if (v && v !== id) { ok = false; break; } }
					if (ok) return { gk, x, y, rot };
				}
			}
		}
		return null;
	}
	const gridsOf = (name) => {
		const r = ctx.res;
		if (name === 'box') return ctx.box?.res?.containers.get('box')?.grids || [];
		if (name === 'backpack') { const b = r.slots.get(13); return (b && r.containers.get(`pack:${b.id}`)?.grids) || []; }
		if (name === 'rig') { const o = r.slots.get(7); return (o && r.containers.get(`rig:${o.id}`)?.grids) || []; }
		return r.containers.get(name)?.grids || [];
	};

	// ---------------------------------------------------------------------------------- between the owners
	// movers (the item and/or its stack mates, n of them: the members first) go to the other owner. at: the head's place
	// there ({ gk, x, y, rot }), onto: a stack head there instead; else the first free spot. Containers carried with
	// their contents are asked about.
	async function crossMove(it, n, to, { at = null, onto = null } = {}) {
		if (!ctx.box) return;
		const src = loc(it);
		if (src.owner === to) return;
		const id = String(it.id);
		const members = membersOf(it);
		const all = [it, ...members];
		const k = Math.min(n ?? all.length, all.length);
		const movers = k >= all.length ? all : [...members].reverse().slice(0, k);
		// a backpack / an outfit with things in it: those go too, or stay with the player (placed again there)
		let extra = [];
		const inf = ctx.infoOf(it);
		if (src.owner === 'actor' && movers.includes(it) && (isBackpack(inf) || isOutfit(inf))) {
			const inner = contentsOf(ctx.res, it.id);
			if (inner.length) {
				const v = await kit.modal({ title: tx('Переложить', 'Move'), width: 480,
					body: tx(`Внутри «${it.short || it.name}» ${inner.length} предм. Переложить вместе с ними?`, `There are items inside "${it.short || it.name}": ${inner.length}. Move them with it?`),
					buttons: [{ label: tx('Отмена', 'Cancel'), value: null }, { label: tx('Только его', 'Only this item'), value: 'one' }, { label: tx('Вместе с содержимым', 'With everything inside'), value: 'all', variant: 'primary' }] });
				if (!v) return;
				if (v === 'all') extra = inner;
			}
		}
		const s = snap();
		const sm = src.mem, dm = ctx.memOf(to);
		if (movers.length < all.length && movers.includes(it)) detach(it);
		for (const m of [...movers, ...extra]) {
			const mid = String(m.id);
			delete sm.p[mid];
			delete sm.s[mid];
			delete sm.b[mid];
			delete dm.s[mid];
			delete dm.p[mid];
		}
		const head = String(movers[0].id);
		if (onto) for (const m of movers) dm.s[m.id] = String(onto);
		else {
			if (at) dm.p[head] = [at.gk, at.x, at.y, at.rot ? 1 : 0];
			for (const m of movers.slice(1)) dm.s[m.id] = head;
		}
		// under way: for a moment the item is in neither inventory (one owner's push before the other's) - its new
		// place must not be pruned as "gone" meanwhile
		for (const m of [...movers, ...extra]) { ctx.override(m.id, { owner: to }, 6000); ctx.fresh.set(String(m.id), Date.now() + 8000); }
		ctx.changed();
		const target = to === 'box' ? ctx.box.id : 'actor';
		let n2 = 0;
		for (const m of [...movers, ...extra]) {
			if (n2 && n2 % 25 === 0) await sleep(1050); // the game's limit: 30 transfers a second
			n2++;
			try { await call('actor.transfer', Number(m.id), target); }
			catch (e) {
				for (const x of [...movers, ...extra]) ctx.override(x.id, null);
				restore(s);
				report(e, tx('Не переложено', 'Not moved'));
				return;
			}
		}
		ctx.reconcile();
		tut('inv.box.move');
	}

	// an item of the container becomes the player's, then fn(it) with the player's copy of it (equip, belt)
	async function takeThen(it, fn) {
		await crossMove(it, 1, 'actor');
		const id = String(it.id);
		for (let i = 0; i < 40; i++) {
			const mine = ctx.inv.items.get(id) || ctx.inv.items.get(Number(id));
			if (mine) { ctx.schedule(); await sleep(0); return fn(ctx.find(id)?.it || mine); }
			await sleep(100);
		}
	}

	// ------------------------------------------------------------------------------------------------ moves
	async function moveTo(it, gk, x, y, rot, n) {
		const src = loc(it);
		const to = ctx.ownerOfGk(gk);
		if (to !== src.owner) return crossMove(it, n, to, { at: { gk, x, y, rot } });
		const id = String(it.id);
		const w = where(it);
		const mem = src.mem;
		const members = membersOf(it);
		if (w.kind === 'slot' || w.kind === 'belt') {
			const s = snap();
			mem.p[id] = [gk, x, y, rot ? 1 : 0];
			delete mem.b[id];
			ctx.override(id, { slot: null, belt: false });
			ctx.changed();
			if (!(await sdk('actor.unequip', it.id))) { ctx.override(id, null); restore(s); } else tut('inv.unequip');
			return;
		}
		if (n != null && n < 1 + members.length) {
			tut('inv.split');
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
		tut('inv.move');
	}

	// onto a stack of the same items (page-side: every item stays an object of the game)
	function stackOnto(it, n, targetId, room) {
		const src = loc(it);
		const tgt = ctx.find(targetId);
		if (!tgt) return;
		if (tgt.owner !== src.owner) return crossMove(it, Math.min(room, n ?? Infinity), tgt.owner, { onto: targetId });
		const mem = src.mem;
		const members = membersOf(it);
		const group = [...members].reverse();
		group.push(it); // the members first, the head last: a head that goes takes nothing with it
		const k = Math.min(room, n ?? group.length, group.length);
		const movers = group.slice(0, k);
		if (movers.includes(it) && members.length > movers.length - 1) detach(it);
		for (const m of movers) { mem.s[m.id] = String(targetId); delete mem.p[m.id]; }
		ctx.changed();
		tut('inv.stack');
	}

	async function equipTo(it, slot, swap) {
		if (loc(it).owner === 'box') return takeThen(it, (mine) => equipTo(mine, slot, ctx.res.slots.get(slot) || null));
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
		if (ok) tut('inv.equip');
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
		if (loc(it).owner === 'box') return takeThen(it, (mine) => toBelt(mine, index, ctx.res.belt[index] || null));
		const id = String(it.id);
		const w = where(it);
		const mem = ctx.mem;
		if (w.kind === 'belt') { // a new order on the belt only
			if (swap) mem.b[swap.id] = w.index;
			mem.b[id] = index;
			ctx.changed();
			return;
		}
		const used = ctx.res.belt.filter(Boolean).length;
		if (!swap && used >= (ctx.res.beltMax ?? 0)) { kit.toast({ kind: 'warn', text: tx('На поясе нет места: нужна броня с контейнерами.', 'No room on the belt: you need armor with containers.') }); return; }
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
		if (!(await sdk('actor.equip', it.id))) { ctx.override(id, null); restore(s); } else tut('inv.equip');
	}

	async function unequip(it) {
		const id = String(it.id);
		const s = snap();
		delete ctx.mem.p[id]; // the first free spot (autoplace)
		delete ctx.mem.b[id];
		ctx.override(id, { slot: null, belt: false });
		ctx.changed();
		if (!(await sdk('actor.unequip', it.id))) { ctx.override(id, null); restore(s); } else tut('inv.unequip');
	}

	// the first ui slot this item may take: a free one, else its own (the item there goes where this one was)
	function slotFor(it) {
		const inf = ctx.infoOf(it);
		const fits = SLOT_FITS[inf.slot] || [];
		if (!fits.length || it.cat === 'artefact') return null;
		const free = fits.find((n) => !ctx.res.slots.get(n));
		return free ?? fits[0];
	}

	async function equip(it) {
		if (it.cat === 'artefact') {
			const i = ctx.res.belt.findIndex((x, n) => !x && n < (ctx.res.beltMax ?? 0));
			if (i < 0) { kit.toast({ kind: 'warn', text: tx('На поясе нет места.', 'No room on the belt.') }); return; }
			return toBelt(it, i, null);
		}
		const slot = slotFor(it);
		if (slot == null) { kit.toast({ kind: 'info', text: tx('Это не надевается.', 'This cannot be worn.') }); return; }
		return equipTo(it, slot, ctx.res.slots.get(slot) || null);
	}

	// ------------------------------------------------------------------------------------------- the game
	async function use(it) {
		if (loc(it).owner === 'box') return takeThen(it, (mine) => use(mine));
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
			try { await call('actor.drop', Number(id)); } catch (e) { ctx.override(id, null); ctx.changed(); report(e, tx('Не выброшено', 'Not dropped')); if (e.code === 'E_PERMISSION') break; }
		}
		ctx.reconcile();
	}

	async function dropGround(it, n) {
		if (loc(it).owner !== 'actor') return;
		const members = membersOf(it);
		let list = [it, ...members];
		if (n != null && n < list.length) list = [...members].reverse().slice(0, n);
		const inf = ctx.infoOf(it);
		if ((isBackpack(inf) || isOutfit(inf)) && list.includes(it)) {
			const inner = contentsOf(ctx.res, it.id);
			if (inner.length) {
				const v = await kit.modal({ title: tx('Выбросить', 'Drop'), width: 480,
					body: tx(`Внутри «${it.short || it.name}» ${inner.length} предм. Выбросить вместе с ними?`, `There are items inside "${it.short || it.name}": ${inner.length}. Drop them with it?`),
					buttons: [{ label: tx('Отмена', 'Cancel'), value: null }, { label: tx('Только его', 'Only this item'), value: 'one' }, { label: tx('Вместе с содержимым', 'With everything inside'), value: 'all', variant: 'primary' }] });
				if (!v) return;
				if (v === 'all') list = [...list, ...inner];
			}
		}
		await dropAll(list);
	}

	async function splitAmmo(it, n, gk, x, y, rot) {
		if (ctx.ownerOfGk(gk) !== loc(it).owner) { kit.toast({ kind: 'info', text: tx('Пачку делят там, где она лежит; потом переносят.', 'A pack is split where it lies, then moved.') }); return; }
		const r = await lua('split', { id: it.id, n });
		if (!r) return;
		tut('inv.split');
		if (r.id != null) {
			const nid = String(r.id);
			ctx.fresh.set(nid, Date.now() + 10000);
			if (gk) ctx.memOf(ctx.ownerOfGk(gk)).p[nid] = [gk, x, y, rot ? 1 : 0];
			ctx.changed();
		}
		ctx.inv.refresh();
		ctx.box?.inv.refresh();
	}

	async function mergeAmmo(it, target) {
		if (await lua('merge', { from: it.id, to: target })) { ctx.inv.refresh(); ctx.box?.inv.refresh(); tut('inv.stack'); }
	}

	async function setQuick(index, it) {
		if (await lua('quick', { i: index, sec: it.sec })) kit.toast({ kind: 'good', text: tx(`Быстрый слот ${index + 1}: ${it.short || it.name}`, `Quick slot ${index + 1}: ${it.short || it.name}`) });
	}

	function rotate(it) {
		const { res, mem } = loc(it);
		const w = where(it);
		if (w.kind !== 'grid' || (it.w || 1) === (it.h || 1)) return;
		const g = res.grids.get(w.gk);
		const d = dims(it, !w.rot);
		const id = String(it.id);
		if (w.x + d.w > g.cols || w.y + d.h > g.rows) return;
		for (let r = w.y; r < w.y + d.h; r++) for (let c = w.x; c < w.x + d.w; c++) { const v = g.occ[r][c]; if (v && v !== id) return; }
		mem.p[id] = [w.gk, w.x, w.y, w.rot ? 0 : 1];
		ctx.changed();
		tut('inv.rotate');
	}

	function toggleOpen(id, on) {
		id = String(id);
		const o = ctx.mem.o.filter((x) => x !== id);
		if (on ?? !ctx.mem.o.includes(id)) { o.unshift(id); tut('inv.open'); }
		ctx.mem.o = o.slice(0, 3);
		ctx.changed();
	}

	// identical single items of one container into stacks
	function gather(it) {
		const { res, mem } = loc(it);
		const w = where(it);
		if (w.kind !== 'grid') return;
		const key = stackKey(it, ctx.infoOf(it), ctx.cfg);
		if (!key) return;
		const c = res.containers.get(w.gk.replace(/#\d+$/, ''));
		const cells = c.grids.flatMap((gk) => res.grids.get(gk).cells).filter((cl) => stackKey(cl.it, ctx.infoOf(cl.it), ctx.cfg) === key);
		const all = cells.flatMap((cl) => [cl.it, ...cl.members]);
		const max = ctx.cfg.stackMax;
		for (let i = 0; i < all.length; i += max) {
			const head = String(all[i].id);
			const was = cells.find((cl) => String(cl.it.id) === head);
			delete mem.s[head];
			if (!mem.p[head] && was) mem.p[head] = [res.where.get(head).gk, was.x, was.y, was.rot ? 1 : 0];
			for (const m of all.slice(i + 1, i + max)) { mem.s[m.id] = head; delete mem.p[m.id]; }
		}
		ctx.changed();
		tut('inv.stack');
	}

	async function askAmount(it, n, what) {
		const ammo = it.cat === 'ammo';
		const max = ammo ? (it.count ?? 1) - 1 : n - 1;
		if (max < 1) return null;
		return kit.amount({ title: what, text: tx(`${it.short || it.name}: ${ammo ? 'сколько патронов отделить' : 'сколько штук отделить'}`, `${it.short || it.name}: ${ammo ? 'how many rounds to split off' : 'how many to split off'}`), max, value: Math.max(1, Math.floor((max + 1) / 2)) });
	}

	// ------------------------------------------------------------------------------------- the drop of a drag
	async function drop(d, t) {
		const it = d.it;
		let n = null;
		if (d.split && t.kind !== 'slot' && t.kind !== 'belt' && t.kind !== 'quick') {
			n = await askAmount(it, d.n, tx('Разделить', 'Split'));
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
				kit.toast({ kind: 'info', text: tx('Отделите патроны в сетку, затем выбросьте пачку.', 'Split the rounds off into the grid, then drop the pack.') });
				return;
			}
			return dropGround(it, n);
		default:
		}
	}

	// ------------------------------------------------------------------------------------------- shortcuts
	// Ctrl+click: put on / take off (a consumable: use); an item of the container: take it and put it on
	function quickEquip(it) {
		const w = where(it);
		if (w.kind === 'slot' || w.kind === 'belt') return unequip(it);
		const inf = ctx.infoOf(it);
		if (it.cat === 'artefact' || (SLOT_FITS[inf.slot] || []).length) return equip(it);
		if (it.cat === 'consumable') return use(it);
		if (loc(it).owner === 'box') return quickMove(it);
		kit.toast({ kind: 'info', text: tx('Это не надевается.', 'This cannot be worn.') });
	}

	// Shift+click: with a container open - into it / out of it (the whole stack); else backpack <-> vest and pockets
	function quickMove(it) {
		const src = loc(it);
		const w = where(it);
		if (ctx.box) {
			const to = otherOf(src.owner);
			return crossMove(it, null, to, {});
		}
		if (w.kind === 'slot' || w.kind === 'belt') return unequip(it);
		const here = w.kind === 'grid' ? w.gk.replace(/#\d+$/, '') : null;
		const pack = gridsOf('backpack'), rig = gridsOf('rig'), pockets = gridsOf('pockets');
		const inPack = here && pack.length && pack[0].startsWith(`${here}#`);
		const order = inPack ? [rig, pockets, gridsOf('lining')] : [pack, rig, pockets, gridsOf('lining')];
		for (const list of order) {
			const gks = list.filter((gk) => !here || !gk.startsWith(`${here}#`));
			const s = spotIn('actor', gks, it);
			if (s) return moveTo(it, s.gk, s.x, s.y, s.rot, null);
		}
		kit.toast({ kind: 'warn', text: tx('Некуда переложить: нет места.', 'Nowhere to move it: no room.') });
	}

	// double click: open a container, use a consumable, take from the container, else put on / take off
	function primary(it) {
		const src = loc(it);
		if (src.owner === 'box') return quickMove(it);
		const inf = ctx.infoOf(it);
		const w = where(it);
		const worn = w.kind === 'slot';
		if (!worn && (isBackpack(inf) || isOutfit(inf)) && ctx.res.containers.has(isBackpack(inf) ? `pack:${it.id}` : `rig:${it.id}`)) return toggleOpen(it.id);
		if (it.cat === 'consumable') return use(it);
		return quickEquip(it);
	}

	// ------------------------------------------------------------------------------------------- the menu
	async function menu(it, x, y) {
		ctx.select(String(it.id));
		const src = loc(it);
		const inBox = src.owner === 'box';
		const w = where(it);
		const inf = ctx.infoOf(it);
		const n = 1 + membersOf(it).length;
		const worn = w.kind === 'slot' || w.kind === 'belt';
		const canWear = it.cat === 'artefact' || (SLOT_FITS[inf.slot] || []).length > 0;
		const ck = isBackpack(inf) ? `pack:${it.id}` : isOutfit(inf) ? `rig:${it.id}` : null;
		const box = !inBox && ck && ctx.res.containers.get(ck);
		const open = ctx.mem.o.includes(String(it.id));
		const key = stackKey(it, inf, ctx.cfg);
		const loose = w.kind === 'grid' || w.kind === 'over';
		const items = [
			inBox && { id: 'take', label: n > 1 ? tx(`Взять все (${n})`, `Take all (${n})`) : tx('Взять', 'Take'), hotkey: tx('Shift+ЛКМ', 'Shift+LMB'), onSelect: () => quickMove(it) },
			inBox && n > 1 && { id: 'take_n', label: tx('Взять сколько-то…', 'Take some…'), onSelect: async () => { const k = await kit.amount({ title: tx('Взять', 'Take'), text: it.short || it.name, max: n, value: 1 }); if (k) crossMove(it, k, 'actor'); } },
			!inBox && ctx.box && !worn && { id: 'stash', label: tx(`Положить: ${ctx.box.name}`, `Put into: ${ctx.box.name}`), hotkey: tx('Shift+ЛКМ', 'Shift+LMB'), onSelect: () => quickMove(it) },
			it.cat === 'consumable' && { id: 'use', label: n > 1 ? tx('Использовать одну', 'Use one') : tx('Использовать', 'Use'), hotkey: inBox ? '' : tx('2×ЛКМ', '2×LMB'), onSelect: () => use(it) },
			canWear && !worn && { id: 'equip', label: (it.cat === 'artefact' ? tx('На пояс', 'Put on the belt') : tx('Надеть', 'Equip')) + (inBox ? tx(' (взять)', ' (take)') : ''), hotkey: tx('Ctrl+ЛКМ', 'Ctrl+LMB'), onSelect: () => equip(it) },
			worn && { id: 'unequip', label: tx('Снять', 'Take off'), hotkey: tx('Ctrl+ЛКМ', 'Ctrl+LMB'), onSelect: () => unequip(it) },
			box && w.kind !== 'slot' && { id: 'open', label: open ? tx('Закрыть', 'Close') : tx('Открыть', 'Open'), hotkey: tx('2×ЛКМ', '2×LMB'), onSelect: () => toggleOpen(it.id) },
			!inBox && ctx.canView && { id: 'view', label: tx('Осмотреть', 'Inspect'), onSelect: () => ctx.view(it.id) },
			!inBox && it.mag && it.mag.n > 0 && { id: 'unload', label: tx('Разрядить', 'Unload'), onSelect: () => unload(it) },
			w.kind === 'grid' && (it.w || 1) !== (it.h || 1) && { id: 'rotate', label: tx('Повернуть', 'Rotate'), hotkey: 'R', onSelect: () => rotate(it) },
			(n > 1 || (it.cat === 'ammo' && (it.count ?? 0) > 1)) && loose && { id: 'split', label: tx('Разделить…', 'Split…'), hotkey: tx('Shift+тащить', 'Shift+drag'), onSelect: () => splitHere(it, n) },
			key && w.kind === 'grid' && { id: 'gather', label: tx('Сложить одинаковые', 'Stack the same items'), onSelect: () => gather(it) },
			!inBox && !ctx.box && loose && { id: 'move', label: tx('Переложить', 'Move'), hotkey: tx('Shift+ЛКМ', 'Shift+LMB'), onSelect: () => quickMove(it) },
			inf.quick && { id: 'quick', label: tx('В быстрый слот…', 'To a quick slot…'), onSelect: () => quickPick(it, x, y) },
			!inBox && '-',
			!inBox && { id: 'drop', label: n > 1 ? tx(`Выбросить все (${n})`, `Drop all (${n})`) : tx('Выбросить', 'Drop'), danger: true, onSelect: () => dropGround(it, null) },
			!inBox && n > 1 && { id: 'drop_n', label: tx('Выбросить сколько-то…', 'Drop some…'), danger: true, onSelect: async () => { const k = await kit.amount({ title: tx('Выбросить', 'Drop'), text: it.short || it.name, max: n, value: 1 }); if (k) dropGround(it, k); } },
		].filter(Boolean);
		kit.hooks.run('inventory.itemMenu', items, { item: it, grid: w.gk || null, where: w, owner: src.owner });
		tut('inv.menu');
		await kit.contextMenu({ items, x, y, title: it.name });
	}

	async function splitHere(it, n) {
		const k = await askAmount(it, n, tx('Разделить', 'Split'));
		if (!k) return;
		const src = loc(it);
		const w = where(it);
		const here = w.kind === 'grid' ? [w.gk, ...src.res.containers.get(w.gk.replace(/#\d+$/, '')).grids] : [];
		const probe = { ...it, id: -1 };
		const order = src.owner === 'box' ? [...here, ...gridsOf('box')]
			: [...here, ...gridsOf('backpack'), ...gridsOf('rig'), ...gridsOf('pockets'), ...gridsOf('lining')];
		const s = spotIn(src.owner, order, probe);
		if (!s) { kit.toast({ kind: 'warn', text: tx('Нет места для второй части.', 'No room for the second part.') }); return; }
		if (it.cat === 'ammo') return splitAmmo(it, k, s.gk, s.x, s.y, s.rot);
		return moveTo(it, s.gk, s.x, s.y, s.rot, k);
	}

	async function quickPick(it, x, y) {
		const items = ctx.quick.map((sec, i) => ({ id: i, label: tx(`Слот ${ctx.quickKeys[i] || i + 1}${sec ? ` (сейчас: ${ctx.nameOf(sec)})` : ''}`, `Slot ${ctx.quickKeys[i] || i + 1}${sec ? ` (now: ${ctx.nameOf(sec)})` : ''}`), onSelect: () => setQuick(i, it) }));
		await kit.contextMenu({ items, x, y, title: tx('Быстрый доступ', 'Quick access') });
	}

	function quickMenu(i, x, y) {
		kit.contextMenu({ x, y, title: tx(`Быстрый слот ${ctx.quickKeys[i] || i + 1}`, `Quick slot ${ctx.quickKeys[i] || i + 1}`), items: [{ id: 'hint', label: tx('Перетащите сюда расходник', 'Drag a consumable here'), disabled: true }] });
	}

	return { drop, quickEquip, quickMove, primary, menu, quickMenu, rotate, toggleOpen, use, equip, unequip, dropGround };
}
