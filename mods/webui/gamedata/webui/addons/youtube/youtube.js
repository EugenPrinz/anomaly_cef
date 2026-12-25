// youtube: the window of the addon, all of it is browser.js
import kit, { h } from '/kit/js/kit.js';
import { createBrowser } from './browser.js';

await kit.boot({ page: 'youtube.main' });
const b = createBrowser(kit, { embed: true, onClose: () => kit.bridge.close() });
document.body.append(h('div', { class: ['kit-panel', 'yt-window'] }, b.root));
