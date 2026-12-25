// [ext:webui] the script of bench.html (pages have no inline scripts: Content-Security-Policy script-src 'self')
'use strict';
const TABS = ['Инвентарь', 'Торговля', 'Задания', 'Карта', 'Контакты', 'Статистика'];
const tabs = document.getElementById('tabs'), grid = document.getElementById('grid'), info = document.getElementById('info');
tabs.innerHTML = TABS.map((t) => `<div class="tab">${t}</div>`).join('');
let tab = 0, switches = 0;
function show(n) {
	tabs.querySelectorAll('.tab').forEach((t, i) => t.classList.toggle('on', i === n));
	const hue = n * 60;
	let html = '';
	for (let i = 0; i < 240; i++) {
		const h = (hue + i * 7) % 360;
		html += `<div class="card" style="background:linear-gradient(${(i * 37) % 360}deg,hsl(${h} 45% 28%),hsl(${(h + 40) % 360} 50% 16%))">` +
			`<b>${TABS[n]} ${i + 1}</b><i>${(i * 13.7 + n).toFixed(1)} кг · ${(i * 311 + n * 97) % 10000} RU</i></div>`;
	}
	grid.innerHTML = html;
	switches++;
	info.textContent = `tab ${n + 1} · switches ${switches}`;
	if (window.webui) webui.sendFrame({ type: 'bench', tab: n, switches });
}
show(0);
setInterval(() => { tab = (tab + 1) % TABS.length; show(tab); }, 333);
