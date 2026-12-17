// An example addon for the pages of the kit (see kit/README.md, "API аддонов"). Try it in a browser:
//   /kit/showcase.html?addons=kit/examples/addon/main.js
// In the game the Lua registry (stage 1a, or webui_kit.addons_provider) lists it for the pages it is for.
export default {
	id: 'example_addon',
	pages: ['*'],
	css: ['style.css'],
	setup(kit) {
		const { h, ui, game, computed, fmt } = kit;
		const actor = game.actor();

		// a widget in the HUD slot of any page that has one
		kit.widget({
			id: 'example_addon.weight', slot: 'hud.right', order: 20,
			create: () => ui.panel({ class: 'example-addon', title: 'Аддон: вес', body: [
				ui.progress({ value: actor.weight, max: actor.max_weight, over: true, showValue: true, format: (v, m) => `${fmt.num(v, 1)} / ${m} кг` }),
			] }),
		});

		// one more line in every item tooltip
		kit.extend('itemTooltip', (el, item) => {
			if (item.cost && item.weight) el.append(h('div', { class: 'example-addon__line', text: `${fmt.money(Math.round(item.cost / item.weight))} за кг` }));
		});

		// one more item in the item menus of inventories
		kit.hooks.add('inventory.itemMenu', (items, ctx) => {
			items.push({ id: 'example_addon.say', label: 'Аддон: показать секцию', icon: '★', onSelect: () => kit.toast({ kind: 'info', title: ctx.item.name, text: ctx.item.sec }) });
		});
	},
};
