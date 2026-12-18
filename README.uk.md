<div align="center">

# ☢ anomaly_cef

### Вебінтерфейси для S.T.A.L.K.E.R. Anomaly на Chromium Embedded Framework

[Русский](README.md) · **Українська** · [English](README.en.md)

![status](https://img.shields.io/badge/статус-експеримент-orange)
![engine](https://img.shields.io/badge/рушій-xray--monolith-555)
![cef](https://img.shields.io/badge/CEF-156.0.34-4285F4)
![render](https://img.shields.io/badge/рендер-DX11-0a7bbb)
![game](https://img.shields.io/badge/Anomaly-1.5.3-8b0000)
![license](https://img.shields.io/badge/ліцензія-GPLv3%20%2B%20GSC-blue)

<img src="docs/webui/img/inventory-3d.png" width="860" alt="Сітковий інвентар із живими 3D-моделями предметів">

*Інтерфейси гри — звичайні вебсторінки: HTML, CSS, JS, WebGL і WASM, намальовані просто в текстури рушія.*

</div>

---

## Що це

**anomaly_cef** — експериментальний форк рушія Anomaly 1.5.3 ([xray-monolith](https://github.com/themrdemonized/xray-monolith)),
у якому інтерфейси гри можна робити вебсторінками. CEF малює сторінки поза екраном, одразу в текстури рушія:
поверх HUD, у вікнах, у головному меню, на екрані завантаження і навіть на моделях у світі.

- 🧩 **Аддони замість редагування файлів.** Вікно, віджет HUD, тема чи нова механіка — це тека з `addon.ltx` і сторінками.
  Аддони замінюють і доповнюють вікна один одного без конфліктів, а гравець вмикає та вимикає їх у меню.
- 🛡 **Безпека за замовчуванням.** Аддонам не довіряють: CSP без `eval`, мережу закрито, а на небезпечні дозволи гра
  питає згоди гравця під час першого використання.
- 🔁 **Рідний інтерфейс нікуди не подівся.** Під час першого запуску гравець обирає старі або нові вікна. Якщо сторінка
  не завантажилася, гра сама відкриє рідне вікно.

> **Статус:** ранній експеримент, лише одиночна гра. Багато що вже працює в грі, багато що ще шліфується, API може змінюватися.

## Можливості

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

| Аддон | Що робить | |
|---|---|---|
| **Головне меню** | головне меню, налаштування, збереження, вибір «старий / новий інтерфейс» | вбудований |
| **КПК** | завдання, карта рівня та глобальна, мітки, журнал, закріплення завдань | вбудований |
| **Навчання** | уроки з підсвічуванням елементів, на ваших клавішах | вбудований |
| **Сітковий інвентар** | сітки, контейнери поруч, повороти, стаки, 3D-моделі | тест |
| **Порівняння предметів** | картка «проти вдягненого», вікно на 4 предмети з діаграмою | тест |
| **Бартер** | обмін речами з торговцями — нова механіка **без жодного рядка власного Lua** | тест |
| **Web HUD** | смуги, набої, компас, редактор розкладки (F8) | тест |
| **Закріплені завдання** | трекер завдань на HUD | тест |
| **Екранні ефекти** | кров, радіація, псі, ушкодження на WebGL + постефекти рушія | тест |
| **Взаємодія зі світом** | мітки над предметами та NPC, кругове меню дій | тест |
| **HP супротивників** | смужки здоров'я над ворогами | тест |
| **Термінал на базі** | сторінка на моніторі у світі, керування вказівником-прицілом | тест |
| **Екран завантаження** | екран завантаження за справжнім поступом, з темами й анімацією | у розробці |
| **Розмова (web)** | нове вікно діалогів з NPC | у розробці |

<div align="center">
<img src="docs/webui/img/item-compare.webp" width="430" alt="Порівняння предметів">
<img src="docs/webui/img/wasm-workers.png" width="430" alt="WebAssembly і Web Workers у грі">
</div>

## Швидкий старт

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
4. Встановити в гру (`<игра>` — тека гри): `_build\_game\bin_dbg\AnomalyDX11.exe` → `<игра>\bin\`,
   `mods\webui\gamedata\` → `<игра>\gamedata\`, рантайм CEF (близько 400 МБ):
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 -GameDir "D:\Games\Anomaly"
   ```
5. Запускати саме `AnomalyDX11.exe` (не AVX-версію з лаунчера), для налагодження — з `-dbg`.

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

- Лише одиночна гра та Windows x64. Повністю — на DX11 (DX10 — лише `cpu`, DX9 — без сторінок).
- Процеси Chromium працюють без пісочниці ОС (у CEF 156 вона вимагає запускати гру через `bootstrap.exe`),
  тому аддони мають той самий рівень довіри, що й Lua-моди. Віддалений вміст закрито.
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
