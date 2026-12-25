import kit, { h, game, computed } from '../../kit/js/kit.js';

await kit.boot({ page: 'hello.health' });

const actor = game.actor();                          // live data of the player
const hp = computed(() => Math.round((actor.hp.value ?? 1) * 100));

document.body.append(h('div', {
	class: computed(() => (hp.value < 40 ? 'pulse pulse--low' : 'pulse')),
	text: computed(() => `Health ${hp.value}%`),
}));
