# Збирання та встановлення webui

[Русский](../BUILD.md) · **Українська** · [English](../en/BUILD.md)

*Переклад з російської; у разі розбіжностей правильним є російський текст.*

Модуль `src\xrGame\ext\webui` (API — його `README.md`, аддони — `docs\webui\addon_api.md`) за замовчуванням вимкнено.
Він вмикається властивістю MSBuild `EnableWebUI=true`: вона діє і на `xrGame`, і на компонування exe. Без неї збирається
звичайний рушій xray-monolith без CEF.

## Що потрібно

- Windows x64, Visual Studio 2022 (MSVC v143) з компонентом CMake.
- Anomaly 1.5.3.
- CEF **156.0.34** minimal для windows64:
  `cef_binary_156.0.34+g69a489b+chromium-156.0.8078.129_windows64_minimal`
  (sha1 `e349d652bb2762df551f9b67535475ec89947841`) з <https://cef-builds.spotifycdn.com/index.html>.

## Кроки

0. Після клонування підтягнути підмодуль (профайлер optick):
   ```powershell
   git submodule update --init
   ```
1. Розпакувати CEF у `src\3rd party\cef\` (так, щоб існував `src\3rd party\cef\include\cef_app.h`). У git його немає.
2. Зібрати обгортку CEF (`libcef_dll_wrapper.lib`, /MD) і процес сторінок `webui_helper.exe` у `_build\cef\`:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1
   ```
   Повторювати після змін у `src\xrGame\ext\webui\helper\` (там JS-міст сторінок `window.webui`) або після оновлення CEF.
3. Зібрати рушій (сторінки є на DX8–DX11; шляхи `shared`/`gpu` — DX10 і DX11, на DX8 і DX9 — `cpu`; студійний 3D-перегляд — лише DX11, на решті замість моделей іконки гри):
   ```powershell
   $msb = "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe"
   & $msb src\engine-vs2022.sln /p:Configuration=DX11 /p:Platform=x64 /p:EnableWebUI=true /m /nologo /v:minimal
   ```
   Результат — `_build\_game\bin_dbg\AnomalyDX11.exe` (+ `.pdb`).

## Встановлення в гру

`<игра>` нижче — тека гри.

1. Скопіювати `_build\_game\bin_dbg\AnomalyDX11.exe` у `<игра>\bin\` (старий exe краще зберегти).
2. Скопіювати вміст `mods\webui\gamedata\` у `<игра>\gamedata\`.
3. Покласти рантайм CEF і `webui_helper.exe` у `<игра>\bin\cef\` (близько 400 МБ):
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 -GameDir "D:\Games\Anomaly"
   ```
   `-Remove` прибирає `bin\cef\` (тоді exe працює з `webui.available() == false`, рідні інтерфейси на місці).

З позначкою AVX лаунчер запускає `AnomalyDX11AVX.exe`. Зберіть і його (`/p:Configuration=DX11-AVX`) або зніміть позначку. Стокові
exe не знають ні webui, ні шейдерних функцій форку і падають на `hud_cursor.s` (`attempt to call method 'clamp'`). Для
налагодження запускайте `bin\AnomalyDX11.exe -dbg` напряму.

Профіль браузера — `<игра>\webui_cache\`, **не** в `appdata\`: під час старту рушій сканує `appdata` і падає на
файлах Chromium. Журнал CEF — `appdata\logs\webui_cef.log`.

## Перевірка

- Запуск з `-dbg` — DevTools сторінок (`webui_devtools <вьюха>`), аудит викликів SDK у журналі.
- Без завантаженого рівня: запуск з `-webui_bench` — у головному меню гра проганяє `demo/bench.html` в усіх режимах
  відмальовування, пише рядки `* webui stats bench [...]` у журнал і виходить (вікно гри має бути активним).
- На рівні: `webui_stats` (кадри, затримки за ланками), `webui_bench_json 30` (вартість JSON на 50/300/1000 предметів),
  `webui_list`, `webui_paint cpu|shared|gpu`. Журнал гри записується на диск під час виходу або за командою `flush`.

## Відомі проблеми збирання

- `error C1902` (program database manager mismatch) — у пам'яті висить `mspdbsrv.exe` від іншої версії MSVC. Закрийте
  інші збирання та VS, виконайте `Stop-Process -Name mspdbsrv -Force` і повторіть.
- `warning LNK4042` для `lj_vm.obj` (LuaJIT) — це нормально.

## Архів релізу

`tools\pack_webui.ps1 -Version <версія> -Zip` збирає архів для гравців у `_build\release\`: exe, рантайм CEF з ліцензіями, файли
`mods\webui`, список файлів для видалення. Скрипт зупиняється, якщо в архів потрапив файл `gamedata\` вихідного репозиторію або
демо з `mods\webui_demo`.
