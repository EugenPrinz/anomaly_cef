---
title: Сеть
description: Доступ аддонов webui к интернету - ключи hosts, embeds и sites, запрос согласия игрока, функции game.net.
lead: Доступ к сети закрыт, пока его не разрешит игрок. Аддон заранее указывает сайты в манифесте и может обращаться только к ним.
---

@since net.site_open

## Виды доступа

| Ключ манифеста | Возможность |
|---|---|
| `hosts = api.example.com` | Запросы данных функцией `fetch` к указанному домену и его поддоменам по протоколу HTTPS |
| `embeds = youtube` | Плеер YouTube во фрейме на странице аддона |
| `sites = youtube, google` | Сайт целиком, который отображается отдельным слоем поверх страницы |

Во всех случаях необходимо право `network`:

```ini
[addon]
permissions = network
hosts       = api.example.com
```

Ключ `hosts` принимает до 8 доменов. IP-адреса, `localhost` и имена без точки не допускаются.

## Запрос согласия {#question}

@fig consent-net-ru.webp "В запросе перечислены сайты и последствия. Разрешающие кнопки становятся активными через 5 секунд"

- Ответ «Разрешить всегда» доступен после отметки о доверии к аддону. Решение сохраняется вместе со списком сайтов: при изменении списка запрос появляется снова.
- Ответ «До выхода из игры» действует в текущем сеансе и не сохраняется.
- Команда `webui_network 0` отключает сеть для всех аддонов.

## Запрос доступа из кода

```js
if (await game.net.state() !== 'on') {
	await game.net.request();   // при отказе — ошибка E_PERMISSION
}
const r = await fetch('https://api.example.com/news.json');
const news = await r.json();
```

Функция `game.net.state()` возвращает `on`, `ask`, `off` или `undeclared`. Запрашивайте доступ в ответ на действие игрока, например нажатие кнопки, а не при открытии окна: так назначение запроса понятно из контекста.

Сервер должен разрешать запросы с других источников (CORS). В противном случае `fetch` завершается ошибкой, как и в обычном браузере.

## Плеер YouTube

```js
h('iframe', { src: 'https://www.youtube-nocookie.com/embed/VIDEO_ID', allow: 'autoplay; fullscreen' });
```

Во фрейме допускаются только адреса вида `youtube-nocookie.com/embed/`.

## Сайт целиком {#sites}

```js
const box = el.getBoundingClientRect();
await game.net.site_open('youtube', 'stalker anomaly', box.left, box.top, box.width, box.height);

kit.bridge.on('webui.site', (m) => {
	if (m.url) title.value = m.title;             // также loading, back, forward
	if (m.blocked) toast('Переход на этот сайт запрещён');
	if (m.error) showStub('error');               // страницу не удалось загрузить
	if (m.closed) showStub(m.closed);             // 'permission', 'crash' или 'other'
});

await game.net.site_go('back');                   // back, forward, reload, stop, home
await game.net.site_close();
```

Второй аргумент функции `site_open` содержит поисковый запрос. Пустая строка открывает главную страницу сайта, значение вида `v=<id>` — видео YouTube.

Сайт отображается в отдельном браузере поверх указанной области. Он не имеет доступа к игре и странице аддона, вход в учётные записи отключён, файлы cookie хранятся отдельно.

Страница аддона управляет слоем сайта с помощью следующих функций:

| Функция | Применение |
|---|---|
| `game.net.site_rect` | Обновление положения при изменении размеров или прокрутке страницы |
| `game.net.site_show(false)` | Временное скрытие, например при открытии меню поверх сайта. Воспроизведение приостанавливается |
| `game.net.site_close` | Закрытие сайта |

На странице может быть открыт один сайт. Если модуль другого аддона откроет новый, предыдущий закрывается с причиной `other`.

Полный пример содержится в аддоне [«YouTube и Google»](wiki:addons#youtube), описание функций — в [справочнике](wiki:sdk-reference#ns-net).
