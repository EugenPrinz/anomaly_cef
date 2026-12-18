// A small options tree for the browser preview of options.html (the game sends the real one: webui_menu_options.tree)
export const tree = { tabs: [
	{ id: 'video', path: 'video', label: 'Графика', kids: [
		{ id: 'basic', path: 'video/basic', label: 'Основные', rows: [
			{ id: 'video/basic/slide_vid', type: 'slide', text: 'Основные настройки графики', image: 'ui_options_slider_video' },
			{ id: 'video/basic/renderer', type: 'list', label: 'Рендер', val: 0, value: 'renderer_r4', restart: true, vid: true, content: [{ value: 'renderer_r4', label: 'DirectX 11' }] },
			{ id: 'video/basic/gamma', type: 'track', label: 'Гамма', val: 2, value: 1, min: 0.5, max: 1.5, step: 0.1 },
			{ id: 'video/basic/fov', type: 'track', label: 'Поле зрения', val: 2, value: 75, min: 5, max: 140, step: 1, desc: 'Угол обзора камеры' },
			{ id: 'video/basic/screen_mode', type: 'radio_h', label: 'Режим экрана', val: 2, value: 2, content: [{ value: 1, label: 'Полный экран' }, { value: 2, label: 'Без рамки' }, { value: 3, label: 'Окно' }] },
		] },
		{ id: 'advanced', path: 'video/advanced', label: 'Расширенные', presets: [{ id: 'video_high', label: 'Высокие' }], rows: [
			{ id: 'video/advanced/v_sync', type: 'check', label: 'Вертикальная синхронизация', val: 1, value: false },
			{ id: 'x', type: 'line' },
			{ id: 'y', type: 'title', text: 'Дальность прорисовки' },
		] },
	] },
	{ id: 'control', path: 'control', label: 'Управление', kids: [
		{ id: 'keybind', path: 'control/keybind', label: 'Клавиши', keybinds: true, rows: [] },
	] },
	{ id: 'webui', path: 'webui', label: 'WebUI', kids: [
		{ id: 'webui_main', path: 'webui/webui_main', label: 'Основное', rows: [
			{ id: 'webui/webui_main/mode', type: 'list', label: 'Интерфейсы игры', val: 0, value: 'web', content: [{ value: 'web', label: 'Новые (веб)' }, { value: 'native', label: 'Старые' }] },
			{ id: 'webui/webui_main/addons', type: 'button', label: 'Аддоны и права...' },
		] },
	] },
] };
