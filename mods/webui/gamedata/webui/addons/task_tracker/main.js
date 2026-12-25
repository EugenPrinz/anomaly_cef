// task_tracker: the pinned tasks of the PDA on the HUD (see addon.ltx). Data: game.call('tasks.pinned') of the JS SDK
// (scripts\webui_pda.script): { list: [{ id, title, stage, story, active, lvl, lvl_name, dist, dir, left }], ended:
// [{ id, title, state }] }. Polled 4 a second while something is pinned (distance and direction follow the player);
// otherwise the SDK event tasks_changed (pin, new/updated, done, failed) asks at once, with a slow check every 10 s
// (every 2 s on a game without the event); nothing while the HUD view is hidden.
import { tx } from '/kit/js/lang.js';
export default {
	id: 'task_tracker',
	pages: ['hud'],
	css: ['tracker.css'],
	setup(kit) {
		const { h, game } = kit;
		const box = h('div', { class: 'ttr' });
		// hud_web's slot 'hud.free': the widget is an element of its own in the layout editor (move, scale, hide); the
		// layout owns the position of the ROOT (left/top/transform), so the look is on the inner box
		kit.widget({ id: 'task_tracker.pins', slot: 'hud.free', order: -10, create: () => {
			const root = h('div', { class: 'ttr-root' }, box);
			root.dataset.hudLayout = JSON.stringify({ ax: 'r', ay: 't', x: 22, y: 300 });
			root.dataset.hudLabel = tx('Закреплённые задания', 'Pinned tasks');
			return root;
		} });

		const rows = new Map(); // id -> { el, ... }
		const fmtLeft = (s) => { const hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60; return hh ? tx(`${hh}ч ${mm}м`, `${hh}h ${mm}m`) : tx(`${mm}м`, `${mm}m`); };

		function row(t) {
			let r = rows.get(t.id);
			if (!r) {
				r = { arrow: h('i', { class: 'ttr-arrow' }), title: h('div', { class: 'ttr-title' }), stage: h('div', { class: 'ttr-stage' }),
					meta: h('div', { class: 'ttr-meta' }) };
				r.el = h('div', { class: 'ttr-row' }, r.arrow, h('div', { class: 'ttr-text' }, r.title, r.stage, r.meta));
				rows.set(t.id, r);
			}
			r.el.classList.toggle('story', !!t.story);
			r.el.classList.toggle('active', !!t.active);
			if (r.t?.title !== t.title) r.title.replaceChildren(kit.gameText(t.title || ''));
			if (r.t?.stage !== t.stage) r.stage.textContent = kit.gameTextPlain(t.stage || '');
			const meta = [];
			if (t.dist != null) meta.push(tx(`${t.dist} м`, `${t.dist} m`));
			else if (t.lvl_name) meta.push(kit.gameTextPlain(t.lvl_name));
			if (t.left) meta.push(fmtLeft(t.left));
			r.meta.textContent = meta.join(' · ');
			r.meta.classList.toggle('urgent', !!t.left && t.left < 3600);
			r.arrow.hidden = t.dir == null;
			if (t.dir != null) r.arrow.style.transform = `rotate(${t.dir}deg)`;
			r.t = t;
			return r.el;
		}

		const flashed = new Map(); // id -> element (done / failed, 6 s)
		function ended(e) {
			if (flashed.has(e.id)) return flashed.get(e.id);
			const el = h('div', { class: `ttr-row ttr-ended ${e.state === 'fail' ? 'fail' : 'done'}` },
				h('i', { class: 'ttr-mark', text: e.state === 'fail' ? '✕' : '✓' }),
				h('div', { class: 'ttr-text' }, h('div', { class: 'ttr-title' }, kit.gameText(e.title || '')),
					h('div', { class: 'ttr-stage', text: e.state === 'fail' ? tx('Задание провалено', 'Task failed') : tx('Задание выполнено', 'Task completed') })));
			flashed.set(e.id, el);
			return el;
		}

		let timer = 0, gone = false, busy = false, evented = false;
		async function poll() {
			timer = 0;
			if (gone) return;
			if (busy || document.documentElement.classList.contains('kit-hidden')) { timer = setTimeout(poll, 500); return; }
			busy = true;
			let d = null;
			try { d = await game.call('tasks.pinned'); }
			catch (e) { if (e && e.code === 'E_UNKNOWN') { gone = true; box.hidden = true; return; } }
			finally { busy = false; }
			const list = (d && Array.isArray(d.list)) ? d.list : [];
			const end = (d && Array.isArray(d.ended)) ? d.ended : [];
			for (const id of [...rows.keys()]) if (!list.some((t) => t.id === id)) rows.delete(id);
			for (const id of [...flashed.keys()]) if (!end.some((e) => e.id === id)) flashed.delete(id);
			box.replaceChildren(...end.map(ended), ...list.map(row));
			box.hidden = !list.length && !end.length;
			timer = setTimeout(poll, list.length || end.length ? 250 : evented ? 10000 : 2000);
		}
		const now = () => { if (timer) { clearTimeout(timer); timer = 0; } if (!busy) poll(); };
		try { game.on('tasks_changed', now); evented = true; } catch (e) { evented = false; }
		poll();
		// the HUD shown again: at once
		document.addEventListener('kit:visible', (e) => { if (e.detail) now(); });
	},
};
