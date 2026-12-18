// [ext:webui] loading_screen: the levels of Anomaly 1.5.3 - the name (the game's st_levels.xml, used when the engine
// sends no level_title) and a short line of the addon about the place. Unknown levels show the engine's title alone.
// [id, rus name, eng name, rus line, eng line]
const L = [
	['l01_escape', 'Кордон', 'Cordon', 'Южная граница Зоны. Блокпост военных, деревня новичков и железнодорожная насыпь.', 'The southern edge of the Zone: an army checkpoint, the rookie village and the railway embankment.'],
	['l02_garbage', 'Свалка', 'Garbage', 'Горы радиоактивного металлолома и бандитские засады на перекрёстке дорог.', 'Hills of radioactive scrap and bandit ambushes at the crossroads of the Zone.'],
	['l03_agroprom', 'Агропром', 'Agroprom', 'Бывший НИИ под охраной военных; болото к западу затягивает неосторожных.', 'A former research institute held by the army; the swamp to the west swallows the careless.'],
	['l03u_agr_underground', 'Подземелья «Агропрома»', 'Agroprom Underground', 'Сырые коллекторы под институтом. Здесь не любят свет.', 'Damp tunnels under the institute. Things down here do not like light.'],
	['l04_darkvalley', 'Тёмная долина', 'Dark Valley', 'Бывшая свиноферма и заводы, давно ставшие вотчиной Свободы и бандитов.', 'An old pig farm and factories, long since the turf of Freedom and the bandits.'],
	['l04u_labx18', 'Лаборатория X-18', 'Laboratory X18', 'Закрытая лаборатория под Тёмной долиной. Двери открываются не для всех.', 'A sealed lab under Dark Valley. Its doors do not open for everyone.'],
	['l05_bar', 'Росток', 'Rostok', 'Бар «100 рентген» и арена: самое людное место по эту сторону Выжигателя.', 'The 100 Rads bar and the arena: the busiest place this side of the Brain Scorcher.'],
	['l06_rostok', 'Дикая территория', 'Wild Territory', 'Заводские цеха и железнодорожный узел, где наёмники стреляют первыми.', 'Factory halls and a rail yard where mercenaries shoot first.'],
	['l07_military', 'Армейские склады', 'Army Warehouses', 'Долина военных складов на подступах к Радару. Ветер здесь пахнет озоном.', 'A valley of army depots on the way to the Radar. The wind smells of ozone.'],
	['l08_yantar', 'Янтарь', 'Yantar', 'Лагерь учёных у ядовитого озера и толпы зомбированных у завода.', 'The scientists\' bunker by a poisoned lake, and the zombified around the factory.'],
	['l08u_brainlab', 'Лаборатория X-16', 'Laboratory X16', 'Сердце пси-излучения Янтаря. Без защиты сюда не ходят.', 'The heart of Yantar\'s psy field. Nobody goes in unprotected.'],
	['l09_deadcity', 'Мёртвый город', 'Dead City', 'Пустые кварталы заброшенного городка и снайперы на крышах.', 'Empty blocks of an abandoned town, and snipers on the roofs.'],
	['l10_limansk', 'Лиманск', 'Limansk', 'Город, которого нет на картах. Улицы здесь иногда меняются местами.', 'A town that is on no map. Its streets sometimes trade places.'],
	['l10_radar', 'Радар', 'Radar', 'Антенны Выжигателя мозгов и выжженный лес вокруг них.', 'The antennas of the Brain Scorcher and the scorched forest around them.'],
	['l10_red_forest', 'Рыжий лес', 'Red Forest', 'Рыжая хвоя, старый мост и аномалии, которые не видно глазом.', 'Rust-red pines, an old bridge and anomalies the eye cannot see.'],
	['l10u_bunker', 'Лаборатория X-19', 'Laboratory X19', 'Бункер управления под Радаром. Тихо, как перед выбросом.', 'The control bunker under the Radar. Quiet, like before an emission.'],
	['l11_hospital', 'Заброшенный госпиталь', 'Deserted Hospital', 'Разрушенные корпуса на пути в Припять. Каждая палата под прицелом.', 'Ruined wards on the road to Pripyat. Every room is under someone\'s sights.'],
	['l11_pripyat', 'Центр Припяти', 'Pripyat', 'Мёртвый город атомщиков. Колесо обозрения так и не запустили.', 'The dead city of the plant workers. The Ferris wheel never turned.'],
	['l12_stancia', 'Юг ЧАЭС', 'Chernobyl NPP (South)', 'Подступы к станции. Здесь Монолит встречает всех одинаково.', 'The approach to the plant. Monolith greets everyone the same way here.'],
	['l12_stancia_2', 'Север ЧАЭС', 'Chernobyl NPP (North)', 'Северная сторона станции, вплотную к саркофагу.', 'The north side of the plant, right against the sarcophagus.'],
	['l12u_sarcofag', 'Саркофаг', 'Sarcophagus', 'Под бетоном четвёртого энергоблока. Счётчик не замолкает.', 'Under the concrete of the fourth reactor. The counter never stops.'],
	['l12u_control_monolith', 'Центр управления Монолитом', 'Monolith Control Center', 'Последние двери Зоны. Немногие видели, что за ними.', 'The last doors of the Zone. Few have seen what is behind them.'],
	['l13_generators', 'Генераторы', 'Generators', 'Поля аномалий у старых генераторов, где Зона родилась.', 'Anomaly fields around the old generators, where the Zone was born.'],
	['l13u_warlab', 'Военная лаборатория', 'Monolith War Lab', 'Подземный комплекс под Генераторами. Здесь делали то, о чём молчат.', 'The complex under the Generators. What was made here, nobody talks about.'],
	['k00_marsh', 'Болота', 'Great Swamps', 'Камыши, туман и протоки. Чистое небо знает здесь каждую кочку.', 'Reeds, fog and channels. Clear Sky knows every hummock here.'],
	['k01_darkscape', 'Тёмная лощина', 'Darkscape', 'Лесистая лощина между Кордоном и Тёмной долиной. Темнеет здесь рано.', 'A wooded hollow between Cordon and Dark Valley. Night falls early here.'],
	['k02_trucks_cemetery', 'Кладбище техники', 'Truck Cemetery', 'Ржавые вертолёты и грузовики ликвидаторов, светящиеся по счётчику.', 'Rusting helicopters and liquidators\' trucks, still glowing on the counter.'],
	['zaton', 'Затон', 'Zaton', 'Ржавые баржи в старом русле реки. Скадовск принимает всех, кто платит.', 'Rusting barges in an old riverbed. The Skadovsk welcomes anyone who pays.'],
	['jupiter', 'Окрестности «Юпитера»', 'Jupiter', 'Завод «Юпитер», станция Янов и холодный ветер с Припяти.', 'The Jupiter plant, Yanov station and a cold wind from Pripyat.'],
	['jupiter_underground', 'Путепровод «Припять-1»', 'Jupiter Underground', 'Тоннель под путями на Припять. Один путь вперёд.', 'The tunnel under the tracks to Pripyat. One way forward.'],
	['labx8', 'Лаборатория X-8', 'Laboratory X8', 'Лаборатория под окраинами Припяти. Здесь изучали то, что изучает тебя.', 'A lab under the Pripyat outskirts, where they studied what now studies you.'],
	['pripyat', 'Окраины Припяти', 'Outskirts', 'Спальные кварталы на подходе к городу. Тишина здесь обманчива.', 'The housing blocks on the way into the city. The silence lies.'],
	['y04_pole', 'Поляна', 'Meadow', 'Открытая поляна под низким небом. Негде спрятаться, некуда спешить.', 'An open meadow under a low sky. Nowhere to hide, nowhere to hurry.'],
	['fake_start', 'Фальстарт', 'Fake Start', '', ''],
];

// global_rect of configs\game_maps_single.ltx: where each level lies on the global map (bound_rect 0,0,1024,2634,
// texture ui\ui_global_map 1024x2048 stretched over it). Underground levels are a point.
const RECTS = {
	jupiter: [277, 783, 459, 965], k00_marsh: [22, 2113, 352, 2443], k01_darkscape: [701, 2071, 1020, 2392],
	k02_trucks_cemetery: [706, 1382, 1025, 1703], l01_escape: [358, 2022, 564, 2434], l02_garbage: [369, 1776, 573, 1980],
	l03_agroprom: [164, 1848, 332, 2016], l03u_agr_underground: [245, 1960, 246, 1961], l04_darkvalley: [728, 1705, 852, 1953],
	l04u_labx18: [824, 1840, 825, 1841], l05_bar: [407, 1414, 556, 1712], l06_rostok: [258, 1414, 407, 1712],
	l07_military: [425, 1231, 590, 1396], l08_yantar: [101, 1572, 249, 1720], l08u_brainlab: [172, 1612, 174, 1614],
	l09_deadcity: [-6, 1220, 248, 1481], l10_limansk: [66, 874, 182, 1105], l10_radar: [527, 975, 769, 1218],
	l10u_bunker: [588, 1082, 590, 1084], l10_red_forest: [198, 1028, 380, 1210], l11_hospital: [194, 694, 246, 798],
	l11_pripyat: [607, 762, 740, 909], l12_stancia: [322, 298, 728, 495], l12_stancia_2: [322, 101, 728, 298],
	l13_generators: [195, -40, 414, 179], l12u_sarcofag: [434, 296, 435, 297], l12u_control_monolith: [393, 302, 394, 303],
	l13u_warlab: [327, 100, 328, 101], zaton: [291, 574, 473, 756], jupiter_underground: [425, 886, 426, 887],
	pripyat: [679, 718, 888, 927], labx8: [761, 841, 761, 841], y04_pole: [457, 1965, 699, 2205],
};

export const MAP = { w: 1024, h: 2634, texture: '/tex/ui/ui_global_map.png' };

export const LEVELS = Object.fromEntries(L.map(([id, rn, en, rd, ed]) => [id, {
	id, name: { rus: rn, eng: en }, line: { rus: rd, eng: ed }, rect: RECTS[id] || null,
}]));
