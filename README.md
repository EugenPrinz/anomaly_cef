<div align="center">

# ☢ anomaly_cef

### Веб-интерфейсы для S.T.A.L.K.E.R. Anomaly на Chromium Embedded Framework

**Русский** · [Українська](README.uk.md) · [English](README.en.md)

![status](https://img.shields.io/badge/статус-эксперимент-orange)
![engine](https://img.shields.io/badge/движок-xray--monolith-555)
![cef](https://img.shields.io/badge/CEF-156.0.34-4285F4)
![render](https://img.shields.io/badge/рендер-DX11-0a7bbb)
![game](https://img.shields.io/badge/Anomaly-1.5.3-8b0000)
![license](https://img.shields.io/badge/лицензия-GPLv3%20%2B%20GSC-blue)

<img src="docs/webui/img/inventory-3d.png" width="860" alt="Сеточный инвентарь с живыми 3D-моделями предметов">

*Интерфейсы игры — обычные веб-страницы: HTML, CSS, JS, WebGL и WASM, нарисованные прямо в текстуры движка.*

</div>

---

## Что это

**anomaly_cef** — экспериментальный форк движка Anomaly 1.5.3 ([xray-monolith](https://github.com/themrdemonized/xray-monolith)),
в котором интерфейсы игры можно делать веб-страницами. CEF рисует страницы вне экрана, прямо в текстуры движка:
поверх HUD, в окнах, в главном меню, на экране загрузки и даже на моделях в мире.

- 🧩 **Аддоны вместо правки файлов.** Окно, виджет HUD, тема или новая механика — это папка с `addon.ltx` и страницами.
  Аддоны заменяют и дополняют окна друг друга без конфликтов, игрок включает и выключает их в меню.
- 🛡 **Безопасность по умолчанию.** Аддоны недоверенные: CSP без `eval`, сеть закрыта, опасные права игра спрашивает
  у игрока при первом использовании.
- 🔁 **Родной интерфейс никуда не делся.** При первом запуске игрок выбирает старые или новые окна. Если страница не
  загрузилась, игра сама откроет родное окно.

> **Статус:** ранний эксперимент, только одиночная игра. Многое работает в игре, многое ещё в шлифовке, API может меняться.

## Возможности

<table>
<tr>
<td width="50%" valign="top">

**Движок**
- три способа отрисовки: `cpu`, `shared`, `gpu` (общие текстуры D3D11);
- синхронизация страницы и 3D с кадром игры;
- **студийное 3D-превью** предметов: своя камера и свет на ячейку, без погоды;
- привязка элементов к точкам мира (головы, предметы) прямо из C++;
- пост-эффекты страниц: размытие, двоение, шум, цвет, карта искажений, тряска камеры;
- частота кадров отдельно для каждого окна;
- быстрый старт: CEF в своём потоке, прогрев в меню;
- замеры: время каждого звена, долгие кадры в логе.

</td>
<td width="50%" valign="top">

**Для моддеров**
- **JS SDK игры** с правами — функции игры для страниц, как `lua_help`, но с проверками; типы `game.d.ts`;
- **UI-кит** на текстурах самой игры: окна, кнопки, сетки, списки, подсказки;
- замена окна, расширение чужого окна (`[extend]`), темы, фразы в диалогах NPC, свои события;
- уроки обучения декларативно, без кода;
- WebAssembly и Web Workers для тяжёлой логики;
- горячая перезагрузка страниц, DevTools с `-dbg`.

</td>
</tr>
</table>

## Аддоны в комплекте

| Аддон | Что делает | |
|---|---|---|
| **Главное меню** | главное меню, настройки, сохранения, выбор «старый / новый интерфейс» | встроенный |
| **КПК** | задания, карта уровня и глобальная, метки, журнал, закрепление заданий | встроенный |
| **Обучение** | уроки с подсветкой элементов, на ваших клавишах | встроенный |
| **Сеточный инвентарь** | сетки, контейнеры рядом, повороты, стаки, 3D-модели | тест |
| **Сравнение предметов** | карточка «против надетого», окно на 4 предмета с диаграммой | тест |
| **Бартер** | обмен вещами с торговцами — новая механика **без единой строки своего Lua** | тест |
| **Web HUD** | полосы, патроны, компас, редактор раскладки (F8) | тест |
| **Закреплённые задания** | трекер заданий на HUD | тест |
| **Экранные эффекты** | кровь, радиация, пси, урон на WebGL + пост-эффекты движка | тест |
| **Взаимодействие с миром** | метки над предметами и NPC, круговое меню действий | тест |
| **HP противников** | полоски здоровья над врагами | тест |
| **Терминал на базе** | страница на мониторе в мире, работа указателем-прицелом | тест |
| **Экран загрузки** | экран загрузки по реальному прогрессу, с темами и анимацией | в работе |
| **Разговор (web)** | новое окно диалогов с NPC | в работе |

<div align="center">
<img src="docs/webui/img/item-compare.webp" width="430" alt="Сравнение предметов">
<img src="docs/webui/img/wasm-workers.png" width="430" alt="WebAssembly и Web Workers в игре">
</div>

## Быстрый старт

```powershell
git clone --recursive https://github.com/EugenPrinz/anomaly_cef.git
```

1. Скачать **CEF 156.0.34** minimal для windows64
   (`cef_binary_156.0.34+g69a489b+chromium-156.0.8078.129_windows64_minimal`) с
   <https://cef-builds.spotifycdn.com/index.html> и распаковать в `src/3rd party/cef/`.
2. Собрать обвязку CEF и процесс страниц:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1
   ```
3. Собрать движок с модулем (нужна Visual Studio 2022):
   ```powershell
   & "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe" src\engine-vs2022.sln /p:Configuration=DX11 /p:Platform=x64 /p:EnableWebUI=true /m
   ```
4. Установить в игру: `_build\_game\bin_dbg\AnomalyDX11.exe` → `<игра>\bin\`, `mods\webui\gamedata\` → `<игра>\gamedata\`,
   рантайм CEF (около 400 МБ):
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 -GameDir "D:\Games\Anomaly"
   ```
5. Запускать именно `AnomalyDX11.exe` (не AVX-версию из лаунчера), для отладки — с `-dbg`.

Подробно, с проверкой и известными проблемами — [docs/webui/BUILD.md](docs/webui/BUILD.md).

## Свой аддон за минуту

`gamedata/webui/addons/hello/addon.ltx`:

```ini
[addon]
name        = Привет, Зона
version     = 1.0
requires    = 2

[hud]
hello_widget = widget.html
```

`widget.html` — обычная страница. Скрипты только отдельными файлами (встроенные `<script>` запрещены CSP),
данные игры — через JS SDK кита:

```js
import kit, { h, game, computed } from '/kit/js/kit.js';

await kit.boot({ page: 'hello.widget' });
const actor = game.actor();          // живые данные: обновляются сами, когда меняются в игре
document.body.append(h('div', {
  text: computed(() => `Здоровье: ${Math.round(actor.hp.value * 100)}%`) }));
```

Дальше — [руководство по аддонам](docs/webui/addon_api.md) и [UI-кит с SDK](mods/webui/gamedata/webui/kit/README.md).

## Документация

| | Русский | Українська | English |
|---|---|---|---|
| Оглавление | [docs/webui](docs/webui/README.md) | [uk](docs/webui/uk/README.md) | [en](docs/webui/en/README.md) |
| Сборка и установка | [BUILD](docs/webui/BUILD.md) | [BUILD](docs/webui/uk/BUILD.md) | [BUILD](docs/webui/en/BUILD.md) |
| Аддоны: формат, права, безопасность | [addon_api](docs/webui/addon_api.md) | [addon_api](docs/webui/uk/addon_api.md) | [addon_api](docs/webui/en/addon_api.md) |
| UI-кит и JS SDK | [kit](mods/webui/gamedata/webui/kit/README.md) | [kit](docs/webui/uk/kit.md) | [kit](docs/webui/en/kit.md) |
| API движка (Lua, консоль) | [engine](docs/webui/ru/engine_api.md) | [engine](docs/webui/uk/engine_api.md) | [engine](src/xrGame/ext/webui/README.md) |

## Консоль

| Команда | |
|---|---|
| `webui_mode web\|native` | вся игра на новых или родных интерфейсах |
| `webui_window <id> web\|native\|default` | режим одного окна, например `webui_window pda native` |
| `webui_addon <папка> on\|off` | включить или выключить аддон; без аргументов — список |
| `webui_permission <аддон> <право> ask\|on\|off` | права аддона |
| `webui_list` | окна, аддоны, виджеты, конфликты |
| `webui_reload`, `webui_autoreload 1` | перечитать аддоны и страницы с диска |
| `webui_stats` | замеры кадров и задержек по звеньям |
| `webui_devtools <вьюха>` | DevTools страницы (только с `-dbg`) |

## Ограничения

- Только одиночная игра и Windows x64. Полностью — на DX11 (DX10 — только `cpu`, DX9 — без страниц).
- Процессы Chromium работают без песочницы ОС (в CEF 156 она требует запуска игры через `bootstrap.exe`),
  поэтому аддоны имеют тот же уровень доверия, что и Lua-моды. Удалённый контент закрыт.
- Рантайм CEF добавляет к игре около 400 МБ.

## Лицензии

- Наш код webui (`src/xrGame/ext/webui/`, `webui_*` в рендере и движке, `mods/webui/`, `docs/webui/`, `tools/*webui*`) —
  **GNU GPL v3** ([LICENSE](LICENSE)).
- Движок X-Ray и всё остальное дерево — код GSC Game World на условиях [License.txt](License.txt): только некоммерческое
  использование. Сторонние библиотеки — под своими лицензиями.
- CEF — BSD, Chromium — свои лицензии (`LICENSE.txt`, `CREDITS.html` в дистрибутиве CEF).

Подробно — [NOTICE.md](NOTICE.md). Проект некоммерческий и не связан с GSC Game World. S.T.A.L.K.E.R. — торговая марка
GSC Game World.

## Благодарности

[GSC Game World](https://www.gsc-game.com/) — за X-Ray и Зону · команде Anomaly ·
[themrdemonized/xray-monolith](https://github.com/themrdemonized/xray-monolith) и авторам modded exes ·
[CEF](https://bitbucket.org/chromiumembedded/cef) и Chromium.
