---
title: Работа с JS SDK
description: JS SDK webui для S.T.A.L.K.E.R. Anomaly - вызов функций игры, объекты, события, хранилище, обработка ошибок, ограничения, проверка в браузере.
lead: JS SDK предоставляет страницам {{functions}} функций игры. Имена соответствуют функциям Lua. Доступны только функции из утверждённого списка, каждый вызов проверяется на стороне игры.
---

## Вызов функций

```js
import kit, { game } from '/kit/js/kit.js';
await kit.boot({ page: 'my_addon.main' });

const money = await game.actor.money();
const level = await game.level.name();
const title = await game.translate_string('st_ui_trade');
```

Функции возвращают промисы, поскольку ответ передаётся из процесса игры. Функцию можно также вызвать по имени: `game.call('actor.money')`.

Аргументы, права и ограничения каждой функции приведены в [справочнике](wiki:sdk-reference).

## Объекты игры

Предметы, NPC и ящики представлены ссылками с идентификатором:

```js
const target = await game.level.get_target_obj();
if (target) {
	console.log(target.id, target.sec);         // значения доступны сразу
	console.log(await target.health());         // запрос к игре
}
const same = game.object(target.id);
```

Объект может исчезнуть между вызовами. В этом случае вызов завершается ошибкой `E_NOT_FOUND`.

## Пакетные вызовы

```js
const [money, level] = await game.batch([['actor.money'], ['level.name']]);
if (money.ok) show(money.data);
```

Пакет передаётся одним сообщением и содержит до 64 вызовов. Каждый результат имеет вид `{ ok: true, data }` или `{ ok: false, error }`: ошибка одного вызова не влияет на остальные.

## События

```js
const off = game.on('money_change', (e) => console.log(e.delta));
off();   // отмена подписки
```

Полный список событий приведён в [справочнике](wiki:sdk-reference#events). Для отображения здоровья, денег и содержимого инвентаря используйте [подписки на данные](wiki:kit-data) `game.actor()` и `game.inventory('actor')`.

## Хранилище

```js
await game.storage.set('best', { time: 3.4 });
const best = await game.storage.get('best');
```

Для работы с хранилищем требуется право `storage`. Данные записываются в сохранение игры отдельно для каждого аддона.

| Ограничение | Значение |
|---|---|
| Размер одного значения в формате JSON | 16 КБ |
| Общий размер данных аддона | 256 КБ |
| Число ключей | 256 |

## Обработка ошибок

```js
try {
	await game.alife.create_in_actor('medkit', 2);
} catch (e) {
	if (e instanceof kit.GameError) console.log(e.code, e.message);
}
```

Коды ошибок описаны в разделе [«Вопросы и неполадки»](wiki:faq#addon).

## Ограничения

- Аддон может выполнить не более 120 вызовов в секунду.
- Для функций, изменяющих состояние игры, установлены отдельные ограничения. Они указаны в справочнике.
- Для данных, которые требуются постоянно, используйте подписки вместо периодических запросов.

## Проверка в браузере

При открытии страницы вне игры на вызовы отвечает имитация. Она применяет те же правила: проверяет права, аргументы и возвращает те же коды ошибок. Поведение задаётся параметрами адреса:

| Параметр | Действие |
|---|---|
| `?perms=storage,money.write` | Предоставляет только указанные права и права на чтение |
| `?ask=money.write` | Показывает запрос для указанных прав |
| `?debug=1` | Записывает все сообщения в консоль браузера |

@demo src="kit/examples/lockpick/lockpick.html?perms=money.write,ui.notify,storage" addr="https://webui.local/addons/lockpick/lockpick.html" poster="lockpick.webp" caption="Мини-игра «Взлом замка» использует JS SDK для выплаты награды, уведомлений и хранения рекордов." w=900 h=560

Исходный код примера находится в папке [`kit/examples/lockpick`](repo:mods/webui/gamedata/webui/kit/examples/lockpick).

## Автодополнение в редакторе {#types}

Файл [`kit/game.d.ts`](repo:mods/webui/gamedata/webui/kit/game.d.ts) содержит описания типов всех функций. Чтобы использовать его в VS Code, создайте в папке аддона файл `jsconfig.json`:

```json
{
	"compilerOptions": {
		"checkJs": true,
		"paths": { "/kit/*": ["../../kit/*"] }
	},
	"include": ["*.js", "../../kit/game.d.ts"]
}
```

## Собственные функции на Lua {#lua}

Если необходимая функция отсутствует в SDK, её можно зарегистрировать в Lua-скрипте аддона:

```lua
webui_kit_api.register{
	name = "my_addon.weather", perm = "game.read", kind = "read",
	args = {}, ret = "string", doc = "current weather",
	owner = "my_addon",
	fn = function(ctx) return level.get_weather() end,
}
```

Страница вызывает функцию как `game.call('my_addon.weather')`. Параметр `owner` ограничивает доступ страницами указанного аддона и страницами игры. Для собственных событий предназначены функции `webui_kit_api.register_event` и `emit_event`.
