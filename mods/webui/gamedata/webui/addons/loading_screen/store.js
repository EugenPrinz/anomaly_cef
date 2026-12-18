// [ext:webui] loading_screen: the settings of the addon (localStorage of https://webui.local/, shared by the loading
// page and the settings page) and the list of the themes. No Lua: the settings live in the browser profile
// (<game>\webui_cache\), the same for every save.

export const SETTINGS_KEY = 'webui.loading_screen.settings';

export const THEME_LIST = [
	{ id: 'zone', rus: ['Зона', 'Родная рамка экрана загрузки, картинка уровня с медленным наездом камеры, туман и пыль, карточки советов.'],
		eng: ['The Zone', 'The game\'s own frame, the level picture with a slow camera push, fog and dust, tip cards.'] },
	{ id: 'pda', rus: ['КПК', 'Загрузка КПК: журнал этапов, счётчик Гейгера, сигнал сети, сообщения-советы, снимок уровня на экране.'],
		eng: ['PDA', 'A PDA boots: the stage log, a Geiger counter, the network signal, tips as messages, the level on its camera.'] },
	{ id: 'terminal', rus: ['Терминал', 'Старый ЭЛТ-терминал: журнал загрузки с отметками времени, шкала из символов, радиопомехи.'],
		eng: ['Terminal', 'An old CRT terminal: the boot log with timestamps, a text progress bar, radio static.'] },
	{ id: 'map', rus: ['Карта', 'Карта Зоны: камера летит к уровню, рисуется маршрут от прошлого уровня и проступают горизонтали.'],
		eng: ['Map', 'The map of the Zone: the camera flies to the level, the route from the last level is drawn, contour lines appear.'] },
];

export const DEFAULTS = { theme: 'zone', fx: true, own_tips: true };

export function readSettings() {
	try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}) }; }
	catch { return { ...DEFAULTS }; }
}

export function writeSettings(s) {
	try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(), ...s })); return true; }
	catch { return false; }
}

export function themeName(id, lang) {
	const t = THEME_LIST.find((x) => x.id === id);
	return t ? (t[lang] || t.eng)[0] : id;
}
