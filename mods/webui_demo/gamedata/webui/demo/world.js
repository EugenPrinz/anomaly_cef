// [ext:webui] the script of world.html (pages have no inline scripts: Content-Security-Policy script-src 'self')
	'use strict';
	const $ = (id) => document.getElementById(id);
	const pad = (n) => String(n).padStart(2, '0');
	if (window.webui) {
		webui.on((m) => {
			if (!m) return;
			if (m.type === 'object') $('obj').textContent = `${m.name} (${m.section})`;
			if (m.type === 'stats') {
				$('time').textContent = `${pad(m.hours)}:${pad(m.minutes)}`;
				$('level').textContent = m.level;
				$('hp').textContent = `${m.health}%`;
			}
		});
	}
	let frame = 0;
	(function tick() { $('frame').textContent = ++frame; requestAnimationFrame(tick); })();
