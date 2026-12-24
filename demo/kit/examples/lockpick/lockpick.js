// "Взлом замка": an example addon of the JS game SDK (kit/js/game.js). No Lua of its own: the game functions it calls
// are in the whitelist (scripts/webui_kit_api.script) and its manifest (addon.ltx) asks only for the permissions it
// needs: money.write (the reward), ui.notify (a PDA news), storage (the best times, kept in the save game).
//
// The lock: N pins; a marker runs along the track; Space / Enter / A when it is in the green zone sets a pin, a miss
// breaks a pick. All pins set - the lock is open and the game pays.
import kit, { ui, h, signal, computed, effect, game, toast } from '../../../kit/js/kit.js';

await kit.boot({ page: 'lockpick.main' });

const LEVELS = {
	1: { name: 'Простой', pins: 3, zone: 0.24, speed: 0.55, reward: 300 },
	2: { name: 'Средний', pins: 4, zone: 0.16, speed: 0.8, reward: 800 },
	3: { name: 'Сложный', pins: 5, zone: 0.10, speed: 1.1, reward: 2000 },
};
const PICKS = 3;

const level = signal(1);
const pin = signal(0);            // the pin to set
const picks = signal(PICKS);
const state = signal('ready');    // ready | play | won | lost | paying
const zone = signal({ at: 0.4, w: 0.2 });
const best = signal({});          // difficulty -> seconds
const actor = game.actor();       // the kit's live store: actor.money.value
let pos = 0, dir = 1, startedAt = 0, last = 0, raf = 0;

// the best times from the save game (storage permission)
game.storage.get('best').then((v) => { if (v && typeof v === 'object') best.value = v; }).catch(() => {});

function newZone() {
	const L = LEVELS[level.peek()];
	zone.value = { at: 0.08 + Math.random() * (0.84 - L.zone), w: L.zone };
}

function start() {
	pin.value = 0;
	picks.value = PICKS;
	pos = 0; dir = 1;
	newZone();
	state.value = 'play';
	startedAt = performance.now();
	last = startedAt;
	cancelAnimationFrame(raf);
	raf = requestAnimationFrame(frame);
	pickBtn.focus();
}

// only the marker moves: one small element, by transform
function frame(now) {
	if (state.peek() !== 'play') return;
	const L = LEVELS[level.peek()];
	pos += dir * L.speed * (now - last) / 1000;
	last = now;
	if (pos >= 1) { pos = 1; dir = -1; } else if (pos <= 0) { pos = 0; dir = 1; }
	marker.style.transform = `translateX(${pos * (track.clientWidth - 6)}px)`;
	raf = requestAnimationFrame(frame);
}

async function pick() {
	if (state.peek() !== 'play') { start(); return; }
	const z = zone.peek();
	if (pos >= z.at && pos <= z.at + z.w) {
		pin.value += 1;
		if (pin.peek() >= LEVELS[level.peek()].pins) return win();
		newZone();
	} else {
		picks.value -= 1;
		if (picks.peek() <= 0) {
			state.value = 'lost';
			toast({ kind: 'bad', title: 'Отмычки кончились', text: 'Замок не поддался' });
		} else {
			toast({ kind: 'warn', text: `Отмычка сломалась, осталось ${picks.peek()}` });
		}
	}
}

async function win() {
	state.value = 'paying';
	const L = LEVELS[level.peek()];
	const secs = Math.round((performance.now() - startedAt) / 100) / 10;
	try {
		const money = await game.actor.give_money(L.reward);          // money.write
		toast({ kind: 'good', title: 'Замок вскрыт', text: `+${kit.fmt.money(L.reward)} · ${secs} с · на счету ${kit.fmt.money(money)}` });
		game.news.give_game_news('Взлом', `Замок (${L.name.toLowerCase()}) вскрыт за ${secs} с`).catch(() => {}); // ui.notify
		const b = { ...best.peek() };
		if (!b[level.peek()] || secs < b[level.peek()]) {
			b[level.peek()] = secs;
			best.value = b;
			game.storage.set('best', b).catch(() => {});                // storage
		}
	} catch (e) {
		// a GameError: E_PERMISSION (the manifest did not ask), E_RATE (too often), E_TIMEOUT ...
		toast({ kind: 'bad', title: `Награда не выдана (${e.code})`, text: e.message });
	}
	state.value = 'won';
}

// ------------------------------------------------------------------------------------------------------ the window
const track = h('div', { class: 'lp-track' });
const zoneEl = h('div', { class: 'lp-zone' });
const marker = h('div', { class: 'lp-marker' });
track.append(zoneEl, marker);
effect(() => { const z = zone.value; zoneEl.style.left = `${z.at * 100}%`; zoneEl.style.width = `${z.w * 100}%`; });

const pins = h('div', { class: 'lp-pins' });
effect(() => {
	const n = LEVELS[level.value].pins;
	if (pins.children.length !== n) pins.replaceChildren(...Array.from({ length: n }, () => h('div', { class: 'lp-pin' })));
	const p = pin.value;
	[...pins.children].forEach((el, i) => {
		el.classList.toggle('lp-pin--set', i < p);
		el.classList.toggle('lp-pin--now', i === p && state.value === 'play');
	});
});

const pickBtn = ui.button({
	variant: 'primary', hotkey: 'Space',
	label: computed(() => ({ ready: 'Начать', play: 'Поддеть', won: 'Ещё замок', lost: 'Ещё раз', paying: '…' })[state.value]),
	disabled: computed(() => state.value === 'paying'),
	onClick: pick,
});

const body = h('div', null,
	h('div', { class: 'kit-row' },
		ui.field({ label: 'Замок', control: ui.select({
			value: level, disabled: computed(() => state.value === 'play'),
			options: Object.entries(LEVELS).map(([k, L]) => ({ value: Number(k), label: `${L.name} · ${L.pins} шт. · ${kit.fmt.money(L.reward)}` })),
		}) }),
		h('div', { class: 'kit-grow' }),
		h('div', { class: 'kit-col', style: 'gap:2px;text-align:right' },
			h('span', { class: 'kit-muted kit-small', text: 'Отмычки' }),
			h('span', { class: 'lp-picks' }, (() => {
				const s = h('span');
				effect(() => { s.replaceChildren(...Array.from({ length: PICKS }, (_, i) => h('span', { class: i < picks.value ? '' : 'lp-broken', text: '╿' }))); });
				return s;
			})()))),
	pins,
	track,
	h('div', { class: 'lp-row' }, pickBtn,
		h('span', { class: 'lp-hint', text: 'Пробел, Enter или A на геймпаде — когда метка в зелёной зоне' }),
		h('div', { class: 'kit-grow' }),
		h('span', { class: 'kit-muted kit-small', text: computed(() => { const b = best.value[level.value]; return b ? `рекорд ${b} с` : ''; }) })),
	h('div', { class: 'lp-row kit-small kit-dim' },
		h('span', { text: computed(() => `На счету: ${kit.fmt.money(actor.money.value)}`) }),
		h('div', { class: 'kit-grow' }),
		h('span', { text: signal('…'), ref: (el) => game.permissions().then((p) => { el.textContent = `права: ${p.filter((x) => !x.endsWith('.read')).join(', ') || 'только чтение'}`; }).catch(() => {}) })));

const win_ = ui.window({
	title: 'Взлом замка', sub: 'пример аддона на JS SDK', icon: '⚿', class: 'lp-win', center: true, body,
	onClose: () => { if (kit.bridge.inGame) kit.bridge.send('close'); else toast('В игре окно закрылось бы'); return false; },
});
document.body.append(win_);
window.addEventListener('keydown', (e) => {
	// Space anywhere (a focused button presses itself)
	const tag = document.activeElement?.tagName;
	if (e.code === 'Space' && tag !== 'INPUT' && tag !== 'BUTTON' && !kit.layers.top()) { e.preventDefault(); pick(); }
});
level.subscribe(() => { if (state.peek() !== 'play') newZone(); });
pickBtn.focus();
