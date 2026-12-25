---
title: Lua API движка
description: Lua API webui для S.T.A.L.K.E.R. Anomaly - управление страницами, обмен сообщениями, синхронизация кадров, 3D-модели, страницы в мире, эффекты.
lead: Lua API предназначен для задач, которые не охватывает JS SDK: страниц на моделях в игровом мире, переноса оригинальных окон, отображения 3D-моделей и взаимодействия с другими скриптами.
---

## Пример {#example}

```lua
-- gamedata\scripts\my_page.script
local VIEW = "my_page"

function open()
	webui.open(VIEW, "addons/my_addon/page.html")
	webui.hud(VIEW, true)
	webui.focus(VIEW, true)
	webui_bridge.on(VIEW, function(msg)
		if msg.type == "close" then webui.close(VIEW) end
		if msg.type == "hello" then webui_bridge.send(VIEW, { type = "answer", text = "ok" }) end
	end)
end
```

На странице используются методы `kit.bridge.send('hello')` и `kit.bridge.on('answer', fn)`.

## Модуль `webui` {#webui}

Первый параметр большинства функций — имя вида (view), то есть экземпляра браузера. Имя состоит из символов `[a-z0-9_-]` и содержит до 48 знаков. Страница указывается путём относительно `gamedata\webui\`.

### Страницы и ввод {#views}

| Функция | Описание |
|---|---|
| `webui.available()` | Возвращает `true`, если браузер доступен. При первом вызове запускает его |
| `webui.last_error()` | Причина недоступности браузера |
| `webui.open(name, page)` | Открывает страницу размером с экран. Высота страницы — 1080 пикселей CSS при любом разрешении |
| `webui.open(name, page, w, h)` | Открывает страницу заданного размера, от 16 до 4096 пикселей. Применяется для моделей |
| `webui.close(name)`, `webui.is_open(name)` | Закрывает страницу; проверяет, открыта ли она |
| `webui.navigate(name, page)`, `webui.reload(name)` | Открывает другую страницу; перезагружает текущую |
| `webui.hud(name, on)` | Отображает страницу поверх уровня, под интерфейсом игры |
| `webui.menu(name, on)` | Отображает страницу поверх главного меню |
| `webui.focus(name, on)`, `webui.is_focused(name)` | Передаёт странице мышь и клавиатуру; проверяет наличие фокуса |
| `webui.keep_esc(name, on)` | Передаёт клавишу `Esc` странице без снятия фокуса |
| `webui.hidden(name, on)` | Скрывает страницу, не закрывая её |
| `webui.frame_rate(name, n)` | Ограничивает частоту кадров страницы, от 1 до 240. Значение 0 возвращает настройку по умолчанию |

### Обмен данными {#messages}

| Функция | Описание |
|---|---|
| `webui.send(name, json)` | Передаёт странице строку JSON. В скриптах удобнее [`webui_bridge.send`](#bridge) |
| `webui.eval(name, js)` | Выполняет код JavaScript на странице |
| `webui.url(page)`, `webui.page_url(name)` | Полный адрес страницы; адрес, открытый в указанном виде |

### Окна и аддоны {#registry}

| Функция | Описание |
|---|---|
| `webui.mode()`, `webui.set_mode("web"\|"native")` | Режим интерфейса |
| `webui.window_mode(id)`, `webui.set_window_mode(id, mode)` | Режим отдельного окна. Пустая строка возвращает общий режим |
| `webui.route(id)` | Страница, которую следует открыть для окна, или пустая строка, если используется оригинальное окно |
| `webui.window_page(id)` | Страница, зарегистрированная для окна, независимо от режима |
| `webui.register_window(id, page, priority, addon)` | Регистрирует страницу окна. Отмена — `webui.unregister_window(id)` |
| `webui.addons()`, `webui.windows()`, `webui.conflicts()` | Сведения об аддонах, окнах и конфликтах в формате JSON |
| `webui.addon_enabled(folder)`, `webui.set_addon_enabled(folder, on)` | Состояние аддона |
| `webui.addon_of(url)` | Папка аддона, которому принадлежит страница |
| `webui.permission(addon, perm)`, `webui.set_permission(addon, perm, state)` | Право аддона |
| `webui.reload_addons()` | Перечитывает манифесты и перезагружает страницы |
| `webui.api_version()` | Версия API |

### Диагностика {#diagnostics}

| Функция | Описание |
|---|---|
| `webui.views()` | Список открытых видов в формате JSON |
| `webui.stats(name)` | Счётчики кадров и времени отрисовки |
| `webui.paint_mode(name)` | Текущий режим отрисовки |
| `webui.debug()` | Возвращает `true`, если игра запущена с ключом `-dbg` |
| `webui.devtools(name)` | Открывает DevTools |

## Модуль `webui_bridge` {#bridge}

Модуль преобразует сообщения между таблицами Lua и JSON и вызывает зарегистрированные обработчики.

```lua
webui_bridge.on("my_page", function(msg, raw, seq) end)       -- сообщения страницы
webui_bridge.on_events("my_page", function(kind, data) end)   -- события вида
webui_bridge.send("my_page", { type = "hello", items = { 1, 2 } })
webui_bridge.open_window("inventory", { web = open_page, native = open_native })
```

| Событие | Когда происходит |
|---|---|
| `loaded` | Страница загружена и готова принимать сообщения |
| `load_error` | Страницу не удалось загрузить |
| `blur` | Страница вернула ввод игре |
| `closed` | Вид закрыт |
| `reloaded` | Страницы перезагружены командой `webui_reload` |

Сообщения и события всех видов можно получать через обработчики игры:

```lua
webui_bridge.ensure_callbacks()
RegisterScriptCallback("on_webui_message", function(name, msg, raw, seq) end)
RegisterScriptCallback("on_webui_event", function(name, kind, data) end)
```

| Функция | Описание |
|---|---|
| `webui_bridge.source(view)` | Аддон, страница которого отправила обрабатываемое сообщение |
| `webui_bridge.context(view)` | Полные сведения об отправителе: вид, аддон, адрес, права |
| `webui_bridge.permitted(view, perm)` | Проверяет право страницы |

Строки Lua используют кодировку Windows-1251. Преобразование в UTF-8 и обратно выполняется автоматически.

## Объект `window.webui` {#js}

Объект доступен на каждой странице, открытой в игре. Страницам на основе UI-кита обращаться к нему напрямую не требуется.

```js
webui.on((msg) => { /* сообщение от Lua */ });
webui.send({ type: 'buy', id });
webui.sendFrame({ type: 'cells', cells });   // сообщение, связанное с кадром страницы
webui.blur();                                // вернуть ввод игре
webui.close();                               // закрыть страницу
```

В обычном браузере объект отсутствует. Проверяйте его наличие, если страница должна открываться вне игры.

## Синхронизация кадров {#frames}

Если Lua-скрипт отображает объекты, связанные с элементами страницы, их положение должно изменяться одновременно. Для этого страница отправляет данные методом `sendFrame`, который связывает сообщение с кадром:

1. Страница изменяет разметку и вызывает `sendFrame` в той же задаче, например в `requestAnimationFrame`.
2. Lua-скрипт получает сообщение с номером `seq`.
3. Когда соответствующий кадр появляется на экране, вызывается обработчик `webui_bridge.on_frame(name, fn)` с этим же номером.

Анимация `transform` и `opacity` средствами CSS с кадрами не связывается. Не используйте её для перемещения элементов, за которыми следуют модели. Номер кадра передаётся через область 2×2 пикселя в левом верхнем углу страницы, поэтому не размещайте там значимые элементы.

| Функция | Описание |
|---|---|
| `webui.frame_seq(name)` | Номер кадра страницы, показанного на экране |
| `webui.frame_sync(name, on)` | Разрешает задержать кадр страницы, не более чем на два кадра игры, до получения его сообщения |

## 3D-модели в ячейках {#icons3d}

Модуль `webui_icons3d` отображает модели предметов в областях страницы, например в [сетке предметов](wiki:kit-grid#models).

```lua
local icons = webui_icons3d.new("inv", { on_missing = function(sec) end })

webui_bridge.on("inv", function(msg, raw, seq)
	if msg.type == "cells" then icons:layout(seq, msg.cells, msg.hover) end
end)

function actor_on_update()
	icons:update()
end
```

Ячейка описывается таблицей `{ k, sec, x, y, w, h }`: ключ, секция предмета и положение в долях экрана. Метод `icons:reset()` вызывается при событии `loaded`, метод `icons:destroy()` — при закрытии страницы.

В DirectX 11 модели отображаются с собственной камерой и освещением, поэтому время суток, погода и эффекты постобработки на них не влияют. Модель автоматически поворачивается и масштабируется по размеру ячейки. Загрузка выполняется в фоне: пока модель не готова, страница показывает значок.

Для отдельных моделей доступны функции `webui.preview_set(view, key, visual)`, `preview_place`, `preview_rotate`, `preview_light`, `preview_remove` и `preview_clear`. Наличие поддержки проверяет `webui.preview_available()`.

## Страницы и элементы в игровом мире {#world}

| Функция | Описание |
|---|---|
| `webui.texture(name)` | Имя текстуры страницы для `obj:set_shader(id, shader, texture, false)` |
| `webui.world_surface(view, origin, du, dv)` | Связывает страницу с плоскостью в мире, чтобы она получала события мыши. `origin` — положение левого верхнего угла, `du` и `dv` — векторы ширины и высоты |
| `webui.world_hit(view)` | Точка страницы под курсором |
| `webui.anchors(view, list)` | Передаёт странице экранные координаты до 32 точек мира в каждом кадре |
| `webui.pin(view, key, x, y, w, h, ax, ay)` | Закрепляет область страницы за точкой мира. Отмена — `webui.unpin(view, key)` |
| `webui.set_dof(near, focus, far)`, `webui.restore_dof()` | Глубина резкости |
| `webui.model_radius(path)`, `model_size`, `model_center` | Размеры модели |

Точка для `webui.anchors` задаётся объектом или координатами:

```lua
webui.anchors("my_hud", {
	{ key = "npc", id = npc:id(), bone = "bip01_head", up = 0.3, los = true },
	{ key = "mark", pos = { x = 10, y = 0, z = 5 } },
})
```

Страница получает сообщение `{ type: 'anchors', a: [[key, x, y, dist, flags], …] }`. Координаты указаны в пикселях CSS, расстояние — в метрах. Поле `flags` содержит сумму значений: 1 — точка на экране, 2 — в прямой видимости, 4 — объект не существует, 8 — объект доступен для использования.

## Экранные эффекты {#effects}

Для вызова эффектов со страницы требуются права `screen.fx` и `camera.fx`. Они предоставляются без запроса. Эффекты прекращаются при закрытии страницы и отключении аддона.

| Функция | Описание |
|---|---|
| `webui.pp_set(view, slot, params, fade_ms)` | Постобработка с плавным переходом. На каждую страницу предусмотрено четыре слота, от 0 до 3. Параметры: `blur`, `gray`, `duality`, `noise`, `color_base`, `color_gray`, `color_add` |
| `webui.pp_clear(view, slot, fade_ms)` | Отменяет эффект. Значение `slot`, равное -1, отменяет все эффекты страницы |
| `webui.displace(map_view, strength)` | Искажает кадр по карте, которую рисует отдельная страница. Каналы R и G задают сдвиг, B — размытие, A — маску. Требуется DirectX 11 и включённый параметр искажений |
| `webui.cam_shake(view, amplitude, period_ms, duration_ms)` | Покачивание камеры до 1,5°. Не влияет на управление и прицеливание |

## Экран загрузки {#loading}

Страница, зарегистрированная для окна `loading`, отображается вместо оригинального экрана загрузки. Она получает сообщения `load.begin`, `load.stage`, `load.tip`, `load.level`, `load.precache`, `load.wait_key`, `load.dismissed` и `load.end`. После завершения загрузки страница отправляет `load.done`, чтобы закрыть экран. Если сообщение не поступило, экран закрывается автоматически через 800 мс. Когда экран убран, страница получает `load.hidden`: с этого момента можно готовить фон следующей загрузки.
