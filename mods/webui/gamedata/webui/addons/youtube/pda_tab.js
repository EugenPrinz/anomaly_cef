// The tab «Браузер» of the web PDA ([addon] module, pages = pda): the same browser as the window of the addon. It runs
// in the page of the PDA with the rights of THIS addon: the sites and the permission are its own.
import { tx } from '/kit/js/lang.js';
import { createBrowser } from './browser.js';

const ID = 'youtube.browser';

export default {
	id: 'youtube',
	pages: ['pda'],
	css: ['browser.css', 'pda_tab.css'],
	setup(kit) {
		kit.hooks.add('pda.tabs', (tabs, pda) => {
			tabs.push({ id: ID, label: tx('Браузер', 'Browser'), create: () => {
				const b = createBrowser(kit);
				let seen = true;
				document.addEventListener('pda:tab', (e) => {
					const on = e.detail === ID;
					if (on !== seen) b.show(seen = on);
				});
				return kit.h('div', { class: 'yt-pda' }, pda.skin.frame9('ui_inGame2_pda_buttons_background', { class: 'yt-pda-frame' }), b.root);
			} });
			return tabs;
		});
	},
};
