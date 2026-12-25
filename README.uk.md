<div align="center">

# ☢ anomaly_cef

### Вебінтерфейси для S.T.A.L.K.E.R. Anomaly на Chromium Embedded Framework

[Русский](README.md) · **Українська** · [English](README.en.md)

![status](https://img.shields.io/badge/статус-відкрита%20бета-brightgreen)
![engine](https://img.shields.io/badge/рушій-xray--monolith-555)
![cef](https://img.shields.io/badge/CEF-156.0.34-4285F4)
![render](https://img.shields.io/badge/рендер-DX8%E2%80%93DX11-0a7bbb)
![game](https://img.shields.io/badge/Anomaly-1.5.3-8b0000)
![license](https://img.shields.io/badge/ліцензія-GPLv3%20%2B%20GSC-blue)

<img src="docs/webui/img/item-view.webp" width="860" alt="Модель M4A1 на весь екран із підписами, прив’язаними до деталей">

*Інтерфейси гри — звичайні вебсторінки: HTML, CSS, JS, WebGL і WASM, намальовані просто в текстури рушія.*

▶ [Відео: інтерфейси у грі](https://youtu.be/hDyNGoyn1h0)

</div>

> [!CAUTION]
> Це експеримент, а не готовий мод. До фінальної версії ще далеко: будуть помилки, недороблені вікна та зміни, після яких старі аддони й налаштування можуть перестати працювати. Перед встановленням зробіть копію збережень.

---

## Що це

**anomaly_cef** — експериментальний форк рушія Anomaly 1.5.3 ([xray-monolith](https://github.com/themrdemonized/xray-monolith)),
у якому інтерфейси гри можна робити вебсторінками. CEF малює сторінки поза екраном, одразу в текстури рушія:
поверх HUD, у вікнах, у головному меню, на екрані завантаження і навіть на моделях у світі.

- 🧩 **Аддони замість редагування файлів.** Вікно, віджет HUD, тема чи нова механіка — це тека з `addon.ltx` і сторінками.
  Аддони замінюють і доповнюють вікна один одного без конфліктів, а гравець вмикає та вимикає їх у меню.
- 🛡 **Безпека за замовчуванням.** Аддонам не довіряють: CSP без `eval`, мережу типово закрито, а на небезпечні дозволи гра
  питає згоди гравця під час першого використання.
- 🔁 **Рідний інтерфейс нікуди не подівся.** Під час першого запуску гравець обирає старі або нові вікна. Якщо сторінка
  не завантажилася, гра сама відкриє рідне вікно.

> **Статус:** відкрита бета, лише одиночна гра. Меню, КПК, інвентар і HUD працюють на всіх рендерах, DX8–DX11,
> частина доповнень ще доопрацьовується (див. [таблицю](#аддони-в-комплекті)), API може змінюватися. Плани — на
> [сайті](https://eugenprinz.github.io/anomaly_cef/).

## Можливості

<table>
<tr>
<td width="50%" valign="top"><img src="docs/webui/img/item-view.webp" alt="Модель M4A1 на весь екран із підписами, прив’язаними до деталей"><br><b>Рендеринг 3D-моделей в інтерфейсі.</b> Моделі з гри відображаються на сторінці з власною камерою та освітленням. Елементи інтерфейсу прив’язуються до кісток моделі.</td>
<td width="50%" valign="top"><img src="docs/webui/img/inventory.webp" alt="Сітковий інвентар із панеллю, яку додав інший аддон"><br><b>Розширювані вікна.</b> Вікна створюються на HTML, CSS і JavaScript. Аддони додають до них панелі та елементи, не змінюючи вихідних файлів.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/webui/img/pda-browser.webp" alt="YouTube на екрані 3D-моделі КПК у руках гравця"><br><b>Вебвміст на об’єктах ігрового світу.</b> Сторінки виводяться на екрани 3D-моделей. Підтримуються відео, звук і зовнішні сайти, доступ до мережі потребує дозволу гравця.</td>
<td width="50%" valign="top"><img src="docs/webui/img/hud-layout.webp" alt="Редактор HUD: віджети різних аддонів на одній сітці"><br><b>Модульний HUD.</b> Аддони розміщують віджети на спільному шарі HUD. Розташування та розмір елементів налаштовуються у вбудованому редакторі.</td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

**Рушій**
- три способи відмальовування: `cpu`, `shared`, `gpu` (спільні текстури D3D11);
- синхронізація сторінки та 3D з кадром гри;
- **студійний 3D-перегляд** предметів: власні камера й світло для кожної комірки, без погоди;
- прив'язка елементів до точок світу (голови, предмети) просто з C++;
- постефекти сторінок: розмиття, двоїння, шум, колір, карта спотворень, трясіння камери;
- частота кадрів окремо для кожного вікна;
- швидкий старт: CEF у власному потоці, прогрівання в меню;
- заміри: час кожної ланки, довгі кадри в журналі.

</td>
<td width="50%" valign="top">

**Для модерів**
- **JS SDK гри** з дозволами — функції гри для сторінок, як `lua_help`, але з перевірками; типи `game.d.ts`;
- **UI-kit** на текстурах самої гри: вікна, кнопки, сітки, списки, підказки;
- заміна вікна, розширення чужого вікна (`[extend]`), теми, репліки в діалогах NPC, власні події;
- уроки навчання декларативно, без коду;
- WebAssembly і Web Workers для важкої логіки;
- гаряче перезавантаження сторінок, DevTools з `-dbg`.

</td>
</tr>
</table>

## Аддони в комплекті

| Аддон | Що робить | Увімкнення | Статус |
|---|---|---|---|
| **Головне меню** | головне меню, налаштування, збереження, вибір «старий / новий інтерфейс» | вбудований | ✅ працює |
| **КПК** | завдання, карта рівня та глобальна, мітки, журнал, закріплення завдань | вбудований | ✅ працює |
| **Навчання** | уроки з підсвічуванням елементів, на ваших клавішах | вбудований | ✅ працює |
| **Сітковий інвентар** | сітки, контейнери поруч, повороти, стаки, 3D-моделі | за бажанням | 🧪 тест |
| **Порівняння предметів** | картка «проти вдягненого», вікно на 4 предмети з діаграмою | за бажанням | 🧪 тест |
| **Бартер** | обмін речами з торговцями — нова механіка **без жодного рядка власного Lua** | за бажанням | 🧪 тест |
| **Web HUD** | смуги, набої, компас, редактор розкладки | за бажанням | 🧪 тест |
| **Закріплені завдання** | трекер завдань на HUD | за бажанням | 🧪 тест |
| **Екранні ефекти** | кров, радіація, псі, ушкодження на WebGL + постефекти рушія | за бажанням | 🧪 тест |
| **Взаємодія зі світом** | мітки над предметами та NPC, кругове меню дій | за бажанням | 🧪 тест |
| **HP супротивників** | смужки здоров'я над ворогами | за бажанням | 🧪 тест |
| **Термінал на базі** | сторінка на моніторі у світі, керування вказівником-прицілом | за бажанням | 🧪 тест |
| **Огляд предметів** | 3D-огляд на весь екран, приціли та глушники, покращення | за бажанням | 🧪 тест |
| **Екран завантаження** | екран завантаження за справжнім поступом, з темами й анімацією | за бажанням | 🧪 тест |
| **Розмова (web)** | нове вікно діалогів з NPC | за бажанням | 🧪 тест |
| **YouTube і Google** | відео та пошук в окремому вікні й у вкладці КПК, мережа — лише за згодою гравця | за бажанням | 🧪 тест |

✅ — працює, перевірено в грі · 🧪 — працює, тести тривають.

<div align="center">
<img src="docs/webui/img/item-compare.webp" width="430" alt="Порівняння предметів">
<img src="docs/webui/img/wasm-workers.png" width="430" alt="WebAssembly і Web Workers у грі">
</div>

## Встановлення готової збірки

1. Чиста Anomaly 1.5.3 і встановлені [Modded Exes](https://github.com/themrdemonized/xray-monolith).
2. Завантажити архів зі сторінки [релізів](https://github.com/EugenPrinz/anomaly_cef/releases) і скопіювати `bin`, `gamedata` та `webui` у папку гри із заміною файлів.
3. Запустити гру як зазвичай і під час першого запуску вибрати новий або старий інтерфейс.

Докладно, разом із видаленням, — [на сайті](https://eugenprinz.github.io/anomaly_cef/).

## Збирання з вихідного коду

```powershell
git clone --recursive https://github.com/EugenPrinz/anomaly_cef.git
```

1. Завантажити **CEF 156.0.34** minimal для windows64
   (`cef_binary_156.0.34+g69a489b+chromium-156.0.8078.129_windows64_minimal`) з
   <https://cef-builds.spotifycdn.com/index.html> і розпакувати в `src/3rd party/cef/`.
2. Зібрати обгортку CEF і процес сторінок:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1
   ```
3. Зібрати рушій із модулем (потрібна Visual Studio 2022):
   ```powershell
   & "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe" src\engine-vs2022.sln /p:Configuration=DX11 /p:Platform=x64 /p:EnableWebUI=true /m
   ```
4. Спершу поставити в гру [Modded Exes](https://github.com/themrdemonized/xray-monolith): їхні файли `gamedata` потрібні моду.
   Потім скопіювати (`<игра>` — тека гри): `_build\_game\bin_dbg\AnomalyDX11.exe` → `<игра>\bin\`,
   `mods\webui\gamedata\` → `<игра>\gamedata\`, рантайм CEF (близько 400 МБ):
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 -GameDir "D:\Games\Anomaly"
   ```
5. Запустити `AnomalyDX11.exe`, для налагодження — з `-dbg`. Лаунчер із позначкою AVX запускає інший exe: зберіть і його
   (`/p:Configuration=DX11-AVX`) або зніміть позначку.

Докладно, з перевіркою та відомими проблемами — [docs/webui/BUILD.md](docs/webui/BUILD.md).

## Власний аддон за хвилину

`gamedata/webui/addons/hello/addon.ltx`:

```ini
[addon]
name        = Привіт, Зоно
version     = 1.0
requires    = 2

[hud]
hello_widget = widget.html
```

`widget.html` — звичайна сторінка. Скрипти лише окремими файлами (вбудовані `<script>` заборонено CSP),
дані гри — через JS SDK з UI-kit:

```js
import kit, { h, game, computed } from '/kit/js/kit.js';

await kit.boot({ page: 'hello.widget' });
const actor = game.actor();          // живі дані: оновлюються самі, коли змінюються в грі
document.body.append(h('div', {
  text: computed(() => `Здоров’я: ${Math.round(actor.hp.value * 100)}%`) }));
```

Далі — [посібник з аддонів](docs/webui/addon_api.md) і [UI-kit із SDK](mods/webui/gamedata/webui/kit/README.md).

## Документація

| | Русский | Українська | English |
|---|---|---|---|
| Зміст | [docs/webui](docs/webui/README.md) | [uk](docs/webui/uk/README.md) | [en](docs/webui/en/README.md) |
| Збирання та встановлення | [BUILD](docs/webui/BUILD.md) | [BUILD](docs/webui/uk/BUILD.md) | [BUILD](docs/webui/en/BUILD.md) |
| Аддони: формат, дозволи, безпека | [addon_api](docs/webui/addon_api.md) | [addon_api](docs/webui/uk/addon_api.md) | [addon_api](docs/webui/en/addon_api.md) |
| UI-kit і JS SDK | [kit](mods/webui/gamedata/webui/kit/README.md) | [kit](docs/webui/uk/kit.md) | [kit](docs/webui/en/kit.md) |
| API рушія (Lua, консоль) | [engine](docs/webui/ru/engine_api.md) | [engine](docs/webui/uk/engine_api.md) | [engine](src/xrGame/ext/webui/README.md) |

Хочете допомогти — прочитайте [правила для контриб'юторів](CONTRIBUTING.uk.md).

## Консоль

| Команда | |
|---|---|
| `webui_mode web\|native` | уся гра на нових або рідних інтерфейсах |
| `webui_window <id> web\|native\|default` | режим одного вікна, наприклад `webui_window pda native` |
| `webui_addon <папка> on\|off` | увімкнути чи вимкнути аддон (за назвою його теки); без аргументів — список |
| `webui_permission <аддон> <право> ask\|on\|off` | дозволи аддона |
| `webui_list` | вікна, аддони, віджети, конфлікти |
| `webui_reload`, `webui_autoreload 1` | перечитати аддони та сторінки з диска |
| `webui_stats` | заміри кадрів і затримок за ланками |
| `webui_devtools <вьюха>` | DevTools сторінки (лише з `-dbg`) |

## Обмеження

- Лише одиночна гра та Windows x64. 3D-моделі предметів — на DX11; на DX8–DX10 сторінки працюють зі звичайними іконками.
- Процеси Chromium працюють без пісочниці ОС (у CEF 156 вона вимагає запускати гру через `bootstrap.exe`),
  тому аддони мають той самий рівень довіри, що й Lua-моди. Мережу типово закрито: аддон має доступ
  лише до свого списку сайтів і лише за згодою гравця.
- Рантайм CEF додає до гри близько 400 МБ.

## Ліцензії

- Наш код webui (`src/xrGame/ext/webui/`, `webui_*` у рендері та рушії, `mods/webui/`, `docs/webui/`, `tools/*webui*`) —
  **GNU GPL v3** ([LICENSE](LICENSE)).
- Рушій X-Ray і все інше дерево — код GSC Game World на умовах [License.txt](License.txt): лише некомерційне
  використання. Сторонні бібліотеки — під власними ліцензіями.
- CEF — BSD, Chromium — власні ліцензії (`LICENSE.txt`, `CREDITS.html` у дистрибутиві CEF).

Докладно — [NOTICE.md](NOTICE.md). Проєкт некомерційний і не пов'язаний із GSC Game World. S.T.A.L.K.E.R. — торговельна
марка GSC Game World.

## Подяки

[GSC Game World](https://www.gsc-game.com/) — за X-Ray і Зону · команді Anomaly ·
[themrdemonized/xray-monolith](https://github.com/themrdemonized/xray-monolith) та авторам modded exes ·
[CEF](https://bitbucket.org/chromiumembedded/cef) і Chromium.
