// [ext:webui] loading_screen: the addon's own tips and the texts of the page (the game's tip of the load comes from
// the engine, load.tip). A tip shows for ~10 s: the game's first, then these at random. Add your own: append strings.

export const TIPS = {
	rus: [
		'Перед дальней дорогой проверьте износ оружия: заклинивший ствол в бою опаснее пустого магазина.',
		'Бинт останавливает кровотечение, но не лечит. Аптечку держите для серьёзных ран.',
		'Детектор аномальной активности пищит чаще, когда вы ближе к артефакту. Не спешите: рядом всегда аномалия.',
		'Ночью Зона другая. Фонарик выдаёт вас так же хорошо, как освещает путь.',
		'Выброс не ждёт. Услышали сирену — ищите крышу над головой, а не укрытие за деревом.',
		'Тяжёлый рюкзак — медленный сталкер. Лишнее лучше оставить в тайнике, чем на трупе.',
		'Болт, брошенный перед собой, дешевле любой аптечки.',
		'Торговцы платят меньше за изношенные вещи. Ремонт перед продажей иногда окупается.',
		'Радиация копится тихо. Счётчик в углу экрана — повод достать антирад, а не повод привыкнуть.',
		'Не каждый незнакомец враг, но каждый может им стать. Держите оружие опущенным у чужого костра.',
		'Глухой хлопок в тумане — не всегда выстрел. Иногда это просто аномалия разрядилась рядом.',
		'Мутанты слышат бегущего лучше, чем идущего. Пригнитесь, если не уверены, что вас ещё не заметили.',
		'Сохраняйтесь перед походом в подземелья: там ошибки стоят дороже.',
		'Чем дольше грузится Зона, тем больше она успевает приготовить.',
	],
	eng: [
		'Check your weapon\'s condition before a long trip: a jam in a firefight is worse than an empty magazine.',
		'A bandage stops the bleeding but does not heal. Keep the medkit for real wounds.',
		'The anomaly detector beeps faster the closer you are to an artifact. Slow down: there is always an anomaly next to it.',
		'The Zone is different at night. A flashlight shows you to others as well as it shows you the way.',
		'An emission does not wait. When the siren sounds, look for a roof, not a tree to hide behind.',
		'A heavy backpack makes a slow stalker. Leave the extra in a stash rather than on your corpse.',
		'A bolt thrown ahead of you is cheaper than any medkit.',
		'Traders pay less for worn gear. A repair before selling sometimes pays for itself.',
		'Radiation builds up quietly. The counter on the screen is a reason to take an anti-rad, not to get used to it.',
		'Not every stranger is an enemy, but any of them can become one. Keep your gun lowered at someone else\'s campfire.',
		'A dull thump in the fog is not always a shot. Sometimes it is just an anomaly going off nearby.',
		'Mutants hear a runner better than a walker. Crouch if you are not sure they have not spotted you yet.',
		'Save before you go underground: mistakes cost more down there.',
		'The longer the Zone takes to load, the more it has prepared for you.',
	],
};

// the texts of the page; the stage names are the game's own strings (st_loading_* of ui_st_other.xml)
export const TEXT = {
	rus: {
		load: 'Загрузка', save: 'Загрузка сохранения', new: 'Новая игра', transition: 'Переход',
		tip: 'Совет', addon_tip: 'Совет сталкера', press: 'Нажмите любую клавишу для перехода к игре',
		stage: (s, n) => `Этап ${s} из ${n}`, precache: 'Подготовка мира', ready: 'Готово', start: 'Подготовка',
		unknown_level: 'Зона',
	},
	eng: {
		load: 'Loading', save: 'Loading saved game', new: 'New game', transition: 'Travelling',
		tip: 'Tip', addon_tip: 'Stalker\'s tip', press: 'Press any key to continue',
		stage: (s, n) => `Stage ${s} of ${n}`, precache: 'Preparing the world', ready: 'Ready', start: 'Preparing',
		unknown_level: 'The Zone',
	},
};

// the order of the LoadTitle calls of an alife load (17 stages, x_ray.cpp LoadStage): the call sites keep the string
// ids in comments (alife_update_manager, alife_storage_manager, Level_start, Level_network_start_client,
// IGame_Level::Load, r4_loader, Level_load, IGame_Persistent::OnGameStart). A best guess for a 17-stage load; the engine
// may send its own titles (load.begin titles[] / load.stage title), which win.
export const STAGE_IDS_17 = [
	'st_loading_alife_simulator', 'st_loading_saved_game', 'st_server_connecting', 'st_server_connecting',
	'st_client_connecting', 'st_opening_stream', 'st_loading_cform', 'st_loading_shaders', 'st_loading_geometry',
	'st_loading_spatial_db', 'st_loading_details', 'st_loading_sectors_portals', 'st_loading_ai_objects',
	'st_client_spawning', 'st_loading_textures', 'st_client_synchronising', 'st_prefetching_objects',
];

export const STAGE_NAMES = {
	rus: {
		st_loading_alife_simulator: 'Загрузка симуляции жизни', st_loading_saved_game: 'Загрузка игры',
		st_server_connecting: 'Сервер: соединение', st_client_connecting: 'Подключение к серверу',
		st_opening_stream: 'Открытие потока', st_loading_cform: 'Загрузка формы объектов',
		st_loading_shaders: 'Загрузка шейдеров', st_loading_geometry: 'Загрузка геометрии',
		st_loading_spatial_db: 'Загрузка базы пространств', st_loading_details: 'Загрузка детальных объектов',
		st_loading_sectors_portals: 'Загрузка секторов и порталов', st_loading_ai_objects: 'Загрузка ИИ объектов',
		st_client_spawning: 'Появление объектов', st_loading_textures: 'Загрузка текстур',
		st_client_synchronising: 'Синхронизация', st_prefetching_objects: 'Кэширование объектов',
	},
	eng: {
		st_loading_alife_simulator: 'Loading the alife simulator', st_loading_saved_game: 'Loading the saved game',
		st_server_connecting: 'Server: connecting', st_client_connecting: 'Connecting to the server',
		st_opening_stream: 'Opening the stream', st_loading_cform: 'Loading CFORM',
		st_loading_shaders: 'Loading shaders', st_loading_geometry: 'Loading geometry',
		st_loading_spatial_db: 'Loading the spatial DB', st_loading_details: 'Loading details',
		st_loading_sectors_portals: 'Loading sectors & portals', st_loading_ai_objects: 'Loading AI objects',
		st_client_spawning: 'Spawning objects', st_loading_textures: 'Loading textures',
		st_client_synchronising: 'Synchronising', st_prefetching_objects: 'Prefetching objects',
	},
};
