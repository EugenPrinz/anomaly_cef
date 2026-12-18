// enemy_hp: fake targets - the preview over the settings panel (in the game too) and ?demo=1 in a plain browser
// (moving targets fed through the same handlers as Lua's events).

const SAMPLES = [
	{ name: 'Вася Шустрый', grp: 'Бандиты', rank: 'Опытный', kind: 's', rel: 'e' },
	{ name: 'Слепой пёс', grp: '', rank: '', kind: 'm', rel: 'e' },
	{ name: 'Петрович', grp: 'Долг', rank: 'Ветеран', kind: 's', rel: 'n' },
	{ name: 'Кровосос', grp: '', rank: '', kind: 'm', rel: 'e' },
	{ name: 'Сидор Мутный', grp: 'Свобода', rank: 'Новичок', kind: 's', rel: 'f' },
	{ name: 'Плоть', grp: '', rank: '', kind: 'm', rel: 'e' },
	{ name: 'Хмурый', grp: 'Монолит', rank: 'Мастер', kind: 's', rel: 'e' },
	{ name: 'Снорк', grp: '', rank: '', kind: 'm', rel: 'e' },
];

export function createDemo({ makeBar, setInfo, setHp, flash, place, settings, area }) {
	// --- the preview: three bars over the panel, one takes a hit every 1.2 s, every 4th a crit
	let pv = null;
	function preview(on) {
		if (!on) {
			if (pv) { clearInterval(pv.timer); for (const x of pv.list) x.b.root.remove(); pv = null; }
			return;
		}
		if (pv) return;
		pv = { list: [], n: 0 };
		[0, 1, 2].forEach((i) => {
			const b = makeBar(area);
			const t = { ...SAMPLES[i], id: -1 - i, hp: 1, dead: false };
			pv.list.push({ b, t, d: [80, 200, 350][i] });
		});
		refresh();
		pv.timer = setInterval(() => {
			const x = pv.list[pv.n % 3];
			pv.n++;
			const crit = pv.n % 4 === 0;
			x.t.hp = x.t.hp <= 0.3 ? 1 : x.t.hp - (crit ? 0.3 : 0.1);
			setInfo(x.b, x.t, settings());
			if (crit) flash(x.b, true);
		}, 1200);
	}
	function refresh() {
		if (!pv) return;
		const w = area.clientWidth || 560;
		pv.list.forEach((x, i) => {
			setInfo(x.b, x.t, settings());
			x.b.tr = '';
			place(x.b, w * (1 + 2 * i) / 6 - 12, 92, x.d, true);
		});
	}

	// --- ?demo=1: targets wander over the screen, take hits, die and come back
	// anchors: send it as the engine's webui.anchors does (CSS px, metres) instead of Lua's enemy_hp_pos
	function world({ onList, onPos, onHit, onAnchors }, anchors = false) {
		const T = SAMPLES.map((s, i) => ({ ...s, id: 100 + i, hp: 1, dead: false, a: i * 0.8, r: 0.18 + 0.03 * i, d: 120 + i * 60, deadAt: 0 }));
		const list = () => onList({ t: T.filter((t) => !t.gone).map(({ id, name, grp, rank, kind, rel, hp, dead }) => ({ id, name, grp, rank, kind, rel, hp, dead })) });
		list();
		let last = performance.now();
		function tick(now) {
			const dt = (now - last) / 1000;
			last = now;
			const p = [];
			const a = [];
			for (const t of T) {
				if (t.gone) continue;
				t.a += dt * (0.25 + (t.id % 3) * 0.1);
				const x = 0.5 + Math.cos(t.a) * t.r * 1.6;
				const y = 0.45 + Math.sin(t.a * 1.3) * t.r;
				const seen = Math.sin(t.a * 0.7 + t.id) > -0.85;
				p.push(t.id, Math.round(x * 10000), Math.round(y * 10000), t.d, 1 + (seen ? 2 : 0));
				a.push([t.id, x * innerWidth, y * innerHeight, t.d / 10, 1 + (seen ? 2 : 0)]);
			}
			if (anchors) onAnchors({ type: 'anchors', a });
			else onPos({ p });
			requestAnimationFrame(tick);
		}
		requestAnimationFrame(tick);
		setInterval(() => {
			const alive = T.filter((t) => !t.dead && !t.gone);
			if (!alive.length) return;
			const t = alive[Math.floor(Math.random() * alive.length)];
			const head = Math.random() < 0.2;
			t.hp = Math.max(0, t.hp - (head ? 0.45 : 0.08 + Math.random() * 0.12));
			if (t.hp <= 0) { t.dead = true; setTimeout(() => { t.gone = true; list(); setTimeout(() => { t.gone = false; t.dead = false; t.hp = 1; list(); }, 2000); }, 1600); }
			onHit({ id: t.id, head });
			list();
		}, 700);
	}

	return { preview, refresh, world };
}
