import kit, { ui, h, game, signal, computed, toast } from '../../kit/js/kit.js';

await kit.boot({ page: 'hello.diary' });

const text = signal((await game.storage.get('diary')) || '');   // the storage permission
const actor = game.actor();

async function save() {
	await game.storage.set('diary', text.value);
	toast({ kind: 'good', text: 'Written to the saved game' });
}

async function reward() {
	try {
		const money = await game.actor.give_money(100);          // the money.write permission: the game asks the first time
		toast({ kind: 'good', text: `Balance: ${kit.fmt.money(money)}` });
	} catch (e) {
		toast({ kind: 'bad', title: e.code, text: 'No reward' });   // E_PERMISSION if the player refused
	}
}

document.body.append(ui.window({
	title: 'Diary', class: 'diary', center: true,
	body: h('div', { class: 'kit-col' },
		ui.textarea({ value: text, placeholder: 'What happened today?' }),
		h('div', { class: 'kit-row' },
			ui.button({ label: 'Save', variant: 'primary', onClick: save }),
			ui.button({ label: 'Reward 100 RU', onClick: reward }),
			h('span', { class: 'kit-muted', text: computed(() => kit.fmt.money(actor.money.value)) }))),
	onClose: () => { kit.bridge.send('close'); return false; },   // the game itself closes the window
}));
