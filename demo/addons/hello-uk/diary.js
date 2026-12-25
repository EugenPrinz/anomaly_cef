import kit, { ui, h, game, signal, computed, toast } from '../../kit/js/kit.js';

await kit.boot({ page: 'hello.diary' });

const text = signal((await game.storage.get('diary')) || '');   // дозвіл storage
const actor = game.actor();

async function save() {
	await game.storage.set('diary', text.value);
	toast({ kind: 'good', text: 'Записано у збереження' });
}

async function reward() {
	try {
		const money = await game.actor.give_money(100);          // дозвіл money.write: першого разу запитає гра
		toast({ kind: 'good', text: `На рахунку ${kit.fmt.money(money)}` });
	} catch (e) {
		toast({ kind: 'bad', title: e.code, text: 'Винагороди не буде' });   // E_PERMISSION, якщо гравець відмовив
	}
}

document.body.append(ui.window({
	title: 'Щоденник', class: 'diary', center: true,
	body: h('div', { class: 'kit-col' },
		ui.textarea({ value: text, placeholder: 'Що сталося сьогодні?' }),
		h('div', { class: 'kit-row' },
			ui.button({ label: 'Зберегти', variant: 'primary', onClick: save }),
			ui.button({ label: 'Гонорар 100 RU', onClick: reward }),
			h('span', { class: 'kit-muted', text: computed(() => kit.fmt.money(actor.money.value)) }))),
	onClose: () => { kit.bridge.send('close'); return false; },   // вікно закриває сама гра
}));
