import kit, { ui, h, game, signal, computed, toast } from '../../kit/js/kit.js';

await kit.boot({ page: 'hello.diary' });

const text = signal((await game.storage.get('diary')) || '');   // право storage
const actor = game.actor();

async function save() {
	await game.storage.set('diary', text.value);
	toast({ kind: 'good', text: 'Записано в сохранение' });
}

async function reward() {
	try {
		const money = await game.actor.give_money(100);          // право money.write: в первый раз спросит игра
		toast({ kind: 'good', text: `На счету ${kit.fmt.money(money)}` });
	} catch (e) {
		toast({ kind: 'bad', title: e.code, text: 'Награды не будет' });   // E_PERMISSION, если игрок отказал
	}
}

document.body.append(ui.window({
	title: 'Дневник', class: 'diary', center: true,
	body: h('div', { class: 'kit-col' },
		ui.textarea({ value: text, placeholder: 'Что случилось сегодня?' }),
		h('div', { class: 'kit-row' },
			ui.button({ label: 'Сохранить', variant: 'primary', onClick: save }),
			ui.button({ label: 'Гонорар 100 RU', onClick: reward }),
			h('span', { class: 'kit-muted', text: computed(() => kit.fmt.money(actor.money.value)) }))),
	onClose: () => { kit.bridge.send('close'); return false; },   // закрывает окно сама игра
}));
