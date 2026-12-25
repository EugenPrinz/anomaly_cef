// The talk with an NPC (window id "talk") as a page of the kit. The engine runs the talk (CUITalkWnd stays the
// controller: phrases, preconditions/actions, info portions, sound, camera, the news registry); this page only shows
// it and selects the player's answer through the JS SDK:
//
//   talk.state(from_n)  -> { open, npc, actor, mode, seq, log: [{ n, who, name, text, caption?, texture? }],
//                            questions: [{ id, text, num, final }], trade, upgrade, can_break, osoznanie, covered }
//   talk.ask(id) / talk.trade() / talk.upgrade() / talk.close()      (only the view the engine opened as "talk")
//   game.on('talk', { kind: open|update|covered|uncovered|close, seq, state? })
//
//   left   - the NPC: portrait, name, faction, rank, attitude; the buttons (trade or upgrade, leave) with their keys
//   centre - the native frame (ui_inGame2_dialog_main_window): the conversation on top, the answers below
//
// Keys as in the native window: 1..9, 0 - the answer of that number; arrows + Enter; the "use" key and Esc - leave
// (when the talk can be left; else the "goodbye" answer, as the native accelerators do); the sprint toggle key - trade
// or upgrade. Nothing waits for a reply to draw: the window paints at once and fills in.
import { tx } from '/kit/js/lang.js';
import kit, { h, signal, computed, effect, batch, game, gameText, gameTextPlain } from '/kit/js/kit.js';

// In a browser the kit's mock is the game (a sample talk with a trader: talk.* and the event 'talk').
const page = await kit.boot({ page: 'talk' });

// ------------------------------------------------------------------------------------------------- the state
const log = signal([]);            // entries in order (n grows)
const questions = signal([]);
const flags = signal({ mode: 'topics', trade: false, upgrade: false, can_break: true, osoznanie: false });
const npcId = signal(0);
const npc = signal(null);          // { name, community, icon, rank, rank_name, reputation, relation, goodwill, trader }
const busy = signal(false);        // an answer was asked: wait for the engine's update (its double-click guard)
let lastN = 0;
let lastSeq = -1;

// a new talk (the view may be kept for the next one): everything from the start
function reset() {
	batch(() => { log.value = []; questions.value = []; busy.value = false; npc.value = null; npcId.value = 0; });
	lastN = 0;
	lastSeq = -1;
}

// a list from the game: an empty Lua table comes as {} (or a table as {"1":..}): always an array here
const asList = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);

function apply(st) {
	if (!st || typeof st !== 'object' || st.open === false) return;
	const L = asList(st.log);
	if (st.seq != null) {
		if (st.seq < lastSeq && L.length === 0) return; // an old reply after a newer event
		lastSeq = Math.max(lastSeq, st.seq);
	}
	batch(() => {
		const add = L.filter((e) => e && typeof e === 'object' && e.n > lastN);
		if (add.length) {
			lastN = add[add.length - 1].n;
			log.value = [...log.peek(), ...add];
		}
		if (st.questions !== undefined) {
			questions.value = asList(st.questions).filter((q) => q && typeof q === 'object' && q.id != null);
			busy.value = false;
		}
		const f = { ...flags.peek() };
		for (const k of ['mode', 'trade', 'upgrade', 'can_break', 'osoznanie']) if (st[k] !== undefined) f[k] = st[k];
		flags.value = f;
		if (st.npc && st.npc !== npcId.peek()) npcId.value = st.npc;
	});
}

async function pull() {
	try { apply(await game.call('talk.state', lastN)); }
	catch (e) { console.warn('dialogs_web: talk.state', e.code || e); }
}

game.on('talk', (e) => {
	if (!e) return;
	if (e.kind === 'close') { busy.value = false; return; }
	if (e.kind === 'open') reset();
	if (e.state) apply(e.state);
	else if (e.kind !== 'covered') pull();
	if (e.kind === 'uncovered' || e.kind === 'open') focusAnswers();
});
pull();

// ------------------------------------------------------------------------------------------------- actions
async function act(fn, ...args) {
	try { return await game.call(fn, ...args); }
	catch (e) { console.warn(`dialogs_web: ${fn}`, e.code || e); return false; }
}
async function ask(q) {
	if (!q || busy.peek()) return;
	busy.value = true;
	const guard = setTimeout(() => { if (busy.peek()) { busy.value = false; pull(); } }, 2000); // no update came
	const ok = await act('talk.ask', q.id);
	if (ok === false) { clearTimeout(guard); busy.value = false; pull(); }
	// else the update event brings the new phrases and answers (and clears busy)
}
const trade = () => act(flags.peek().upgrade ? 'talk.upgrade' : 'talk.trade');
function leave() {
	if (flags.peek().can_break) return act('talk.close');
	const fin = questions.peek().find((q) => q.final);   // a talk that can not be broken: the "goodbye" answer
	if (fin) ask(fin);
}

// ------------------------------------------------------------------------------------------------- the NPC
const NPC_READS = ['character_name', 'character_community', 'character_icon', 'character_rank', 'rank_name', 'reputation_name',
	'relation', 'goodwill', 'is_trader'];
effect(() => {
	const id = npcId.value;
	if (!id) return;
	game.batch(NPC_READS.map((r) => [`game_object.${r}`, id]))
		.then(async (res) => {
			const v = Object.fromEntries(NPC_READS.map((r, i) => [r, res[i]?.ok ? res[i].data : null]));
			const comm = v.character_community || '';
			npc.value = {
				name: v.character_name || '', community: comm, icon: v.character_icon || '', rank: Number(v.character_rank) || 0,
				rank_name: v.rank_name || '', reputation: v.reputation_name || '',
				relation: String(v.relation || 'neutral').toLowerCase(), goodwill: Number(v.goodwill) || 0, trader: !!v.is_trader,
			};
		})
		.catch((e) => console.warn('dialogs_web: npc', e.code || e));
});

const REL = {
	friend: [tx('друг', 'friend'), 'dw-rel--friend'], friends: [tx('друг', 'friend'), 'dw-rel--friend'],
	neutral: [tx('нейтрал', 'neutral'), 'dw-rel--neutral'], neutrals: [tx('нейтрал', 'neutral'), 'dw-rel--neutral'],
	enemy: [tx('враг', 'enemy'), 'dw-rel--enemy'], enemies: [tx('враг', 'enemy'), 'dw-rel--enemy'],
};

const face = h('img', { class: 'dw-npc__face', alt: '', hidden: true });
face.addEventListener('error', () => { face.hidden = true; });
effect(() => {
	const icon = npc.value?.icon;
	if (icon) { face.src = `/tex-region/${encodeURIComponent(icon)}.png`; face.hidden = false; }
	else face.hidden = true;
});
const textSig = (idSig) => {        // a translated string of the game behind a signal of its id
	const out = signal('');
	effect(() => {
		const id = idSig.value;
		out.value = id ? game.t(id).value : '';
	});
	return out;
};
const commName = textSig(computed(() => npc.value?.community || ''));
const rankName = computed(() => npc.value?.rank_name || '');
const repName = computed(() => npc.value?.reputation || '');
const relInfo = computed(() => REL[npc.value?.relation] || REL.neutral);

const keyUse = game.key('kUSE', 'F');
const keyTrade = game.key('kSPRINT_TOGGLE', '');

const btnTrade = h('button', { class: 'kit-btn dw-btn', type: 'button' },
	h('span', { text: computed(() => (flags.value.upgrade ? tx('Улучшение', 'Upgrade') : tx('Торговля', 'Trade'))) }),
	h('span', { class: 'dw-key', text: keyTrade, hidden: computed(() => !keyTrade.value) }));
btnTrade.addEventListener('click', trade);
effect(() => { btnTrade.hidden = !(flags.value.trade || flags.value.upgrade) || flags.value.osoznanie; });

const btnLeave = h('button', { class: 'kit-btn dw-btn', type: 'button' },
	h('span', { text: tx('Уйти', 'Leave') }), h('span', { class: 'dw-key', text: keyUse }));
btnLeave.addEventListener('click', leave);
effect(() => { btnLeave.disabled = !flags.value.can_break && !questions.value.some((q) => q.final); });

const card = h('aside', { class: 'kit-panel dw-npc', 'data-tut': 'talk-npc' },
	h('div', { class: 'dw-npc__frame' }, face),
	h('div', { class: 'dw-npc__name', text: computed(() => npc.value?.name || '') }),
	h('dl', { class: 'dw-npc__kv' },
		h('dt', { text: tx('Группировка', 'Faction') }), h('dd', { text: commName }),
		h('dt', { text: tx('Ранг', 'Rank') }), h('dd', { text: rankName }),
		h('dt', { text: tx('Репутация', 'Reputation') }), h('dd', { text: repName }),
		h('dt', { text: tx('Отношение', 'Attitude') }),
		h('dd', { class: computed(() => `dw-rel ${relInfo.value[1]}`), text: computed(() => relInfo.value[0]) })),
	h('div', { class: 'dw-npc__buttons' }, btnTrade, btnLeave));

// ------------------------------------------------------------------------------------------------- the conversation
const logBox = h('div', { class: 'dw-log', role: 'log', 'aria-live': 'polite' });
const logEnd = h('div', { class: 'dw-log__end' });
logBox.append(logEnd);
let shown = 0;  // entries already in the DOM (only new ones are added: a long talk costs nothing more)
function entryEl(e) {
	if (e.who === 'icon') {
		const img = h('img', { class: 'dw-entry__icon', alt: '' });
		if (e.texture) img.src = `/tex-region/${encodeURIComponent(e.texture)}.png`;
		img.addEventListener('error', () => { img.hidden = true; });
		const body = h('div', { class: 'dw-entry__text' });
		if (e.caption) body.append(h('div', { class: 'dw-entry__caption' }, gameText(e.caption)));
		body.append(gameText(e.text));
		return h('div', { class: 'dw-entry dw-entry--icon' }, img, body);
	}
	return h('div', { class: `dw-entry dw-entry--${e.who === 'actor' ? 'actor' : 'npc'}` },
		h('div', { class: 'dw-entry__name', text: e.name || '' }),
		h('div', { class: 'dw-entry__text' }, gameText(e.text)));
}
effect(() => {
	const L = log.value;
	if (L.length < shown) { logBox.replaceChildren(logEnd); shown = 0; }
	if (L.length === shown) return;
	const stick = logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight < 40 || shown === 0;
	const frag = document.createDocumentFragment();
	for (let i = shown; i < L.length; i++) {
		const el = entryEl(L[i]);
		if (shown) el.classList.add('dw-entry--new');
		frag.append(el);
	}
	shown = L.length;
	logBox.insertBefore(frag, logEnd);
	// a new phrase: to the end, unless the player scrolled up to read (then the "new" mark shows)
	if (stick || L[L.length - 1].who === 'actor') logBox.scrollTop = logBox.scrollHeight;
	else newMark.hidden = false;
});
const newMark = h('button', { class: 'dw-newmark', type: 'button', hidden: true, text: tx('Новые реплики ↓', 'New lines ↓') });
newMark.addEventListener('click', () => { logBox.scrollTop = logBox.scrollHeight; newMark.hidden = true; });
logBox.addEventListener('scroll', () => {
	if (logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight < 40) newMark.hidden = true;
}, { passive: true });

// the player's answers
const answers = h('ol', { class: 'dw-answers' });
function answerEl(q) {
	const b = h('button', { class: `dw-answer${q.final ? ' dw-answer--final' : ''}`, type: 'button', 'data-tut': 'talk-answer' },
		h('span', { class: 'dw-answer__num', text: q.num != null && q.num <= 10 ? `${q.num % 10}.` : '' }),
		h('span', { class: 'dw-answer__text' }, gameText(q.text)));
	b.addEventListener('click', () => ask(q));
	return h('li', null, b);
}
effect(() => {
	const Q = questions.value;
	const hadFocus = answers.contains(document.activeElement) || document.activeElement === document.body;
	answers.replaceChildren(...Q.map(answerEl));
	answers.scrollTop = 0;
	if (hadFocus) focusAnswers();
});
effect(() => { answers.classList.toggle('dw-answers--busy', busy.value); });
function focusAnswers() {
	if (!document.body.classList.contains('kit-kbd')) return;  // the mouse player: no focus ring
	answers.querySelector('button')?.focus({ preventScroll: true });
}

const frame = h('section', { class: 'dw-frame', 'data-tut': 'talk-window' },
	h('div', { class: 'dw-frame__log' }, logBox, newMark),
	h('div', { class: 'dw-frame__answers', 'data-tut': 'talk-answers' }, answers));
effect(() => { frame.classList.toggle('dw-frame--osoznanie', flags.value.osoznanie); });

// the native frame texture when the engine gives it, else the kit's flat panel
const tex = new Image();
tex.onload = () => frame.classList.add('dw-frame--tex');
tex.src = '/tex-region/ui_inGame2_dialog_main_window.png';

// seen once the talk is known (an empty frame flashed first), at most a little later
const main = h('main', { class: 'dw', style: { visibility: 'hidden' } }, card, frame);
const seen = () => { main.style.visibility = ''; };
setTimeout(seen, 500);
effect(() => { if (npc.value && (log.value.length || questions.value.length)) seen(); });
document.body.append(main);

// ------------------------------------------------------------------------------------------------- keys
const keyIs = (e, name) => {
	if (!name) return false;
	const n = String(name).trim().toUpperCase();
	return n.length === 1 ? e.code === `Key${n}` || e.key.toUpperCase() === n : e.key.toUpperCase() === n;
};
// in the game the engine takes Esc in the talk view as kQUIT itself (the talk closes when it may be broken): the page
// only answers "goodbye" when it may not, as the native accelerators do
document.addEventListener('kit:escape', (e) => {
	e.preventDefault();
	if (page.inGame && flags.peek().can_break) return;
	leave();
});
// the first arrow with nothing focused goes to the answers (not to the nearest thing in the top left: the card)
window.addEventListener('keydown', (e) => {
	if (!/^Arrow(Up|Down)$/.test(e.key)) return;
	const a = document.activeElement;
	if (a && a !== document.body && a !== document.documentElement) return;
	const b = answers.querySelectorAll('button');
	const t = e.key === 'ArrowUp' ? b[b.length - 1] : b[0];
	if (!t) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	document.body.classList.add('kit-kbd');
	t.focus({ preventScroll: true });
}, true);
document.addEventListener('keydown', (e) => {
	if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
	const d = /^Digit([0-9])$/.exec(e.code) || /^Numpad([0-9])$/.exec(e.code);
	if (d) {
		const num = Number(d[1]) || 10;
		const q = questions.peek().find((x) => x.num === num) || (questions.peek()[num - 1]);
		if (q) { e.preventDefault(); ask(q); }
		return;
	}
	if (keyIs(e, keyUse.peek())) { e.preventDefault(); leave(); return; }
	if (keyTrade.peek() && keyIs(e, keyTrade.peek()) && !btnTrade.hidden) { e.preventDefault(); trade(); }
});
