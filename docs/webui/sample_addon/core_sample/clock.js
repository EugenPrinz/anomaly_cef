// [ext:webui] the script of clock.html (pages have no inline scripts: Content-Security-Policy script-src 'self')
	const t = document.getElementById('t');
	const tick = () => { t.textContent = new Date().toLocaleTimeString('ru-RU'); };
	tick(); setInterval(tick, 1000);
