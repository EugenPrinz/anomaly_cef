# Сборка и установка webui

**Русский** · [Українська](uk/BUILD.md) · [English](en/BUILD.md)

Модуль `src\xrGame\ext\webui` (API — его `README.md`, аддоны — `docs\webui\addon_api.md`) по умолчанию выключен.
Включается свойством MSBuild `EnableWebUI=true`: оно действует и на `xrGame`, и на линковку exe. Без него собирается
обычный движок xray-monolith без CEF.

## Что нужно

- Windows x64, Visual Studio 2022 (MSVC v143) с компонентом CMake.
- Anomaly 1.5.3.
- CEF **156.0.34** minimal для windows64:
  `cef_binary_156.0.34+g69a489b+chromium-156.0.8078.129_windows64_minimal`
  (sha1 `e349d652bb2762df551f9b67535475ec89947841`) с <https://cef-builds.spotifycdn.com/index.html>.

## Шаги

0. После клонирования подтянуть подмодуль (профайлер optick):
   ```powershell
   git submodule update --init
   ```
1. Распаковать CEF в `src\3rd party\cef\` (так, чтобы был `src\3rd party\cef\include\cef_app.h`). В git его нет.
2. Собрать обвязку CEF (`libcef_dll_wrapper.lib`, /MD) и процесс страниц `webui_helper.exe` в `_build\cef\`:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build_webui_cef.ps1
   ```
   Повторять после правок в `src\xrGame\ext\webui\helper\` (там JS-мост страниц `window.webui`) или смены CEF.
3. Собрать движок (пути `shared`/`gpu` и студийное 3D-превью — только DX11; DX10 — только `cpu`, DX9 — без страниц):
   ```powershell
   $msb = "C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe"
   & $msb src\engine-vs2022.sln /p:Configuration=DX11 /p:Platform=x64 /p:EnableWebUI=true /m /nologo /v:minimal
   ```
   Результат — `_build\_game\bin_dbg\AnomalyDX11.exe` (+ `.pdb`).

## Установка в игру

1. Скопировать `_build\_game\bin_dbg\AnomalyDX11.exe` в `<игра>\bin\` (старый exe лучше сохранить).
2. Скопировать содержимое `mods\webui\gamedata\` в `<игра>\gamedata\`.
3. Положить рантайм CEF и `webui_helper.exe` в `<игра>\bin\cef\` (около 400 МБ):
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\deploy_webui_cef.ps1 -GameDir "D:\Games\Anomaly"
   ```
   `-Remove` убирает `bin\cef\` (exe тогда работает с `webui.available() == false`, родные интерфейсы на месте).

Запускать нужно именно `AnomalyDX11.exe`: AVX-версия и другие стоковые exe из лаунчера не знают ни webui, ни функций
шейдеров форка и падают на `hud_cursor.s` (`attempt to call method 'clamp'`). В лаунчере снимите галочку AVX или
запускайте `bin\AnomalyDX11.exe -dbg` напрямую.

Профиль браузера — `<игра>\webui_cache\`, **не** под `appdata\`: движок сканирует `appdata` при старте и падает на
файлах Chromium. Лог CEF — `appdata\logs\webui_cef.log`.

## Проверка

- Запуск с `-dbg` — DevTools страниц (`webui_devtools <вьюха>`), аудит вызовов SDK в логе.
- Без уровня: запуск с `-webui_bench` — в главном меню игра крутит `demo/bench.html` во всех режимах отрисовки, пишет
  строки `* webui stats bench [...]` в лог и выходит (окно игры должно быть активным).
- В уровне: `webui_stats` (кадры, задержки по звеньям), `webui_bench_json 30` (стоимость JSON на 50/300/1000 предметов),
  `webui_list`, `webui_paint cpu|shared|gpu`. Лог игры пишется на диск при выходе или по команде `flush`.

## Известные проблемы сборки

- `error C1902` (program database manager mismatch) — в памяти висит `mspdbsrv.exe` от другой версии MSVC. Закрыть
  другие сборки и VS, `Stop-Process -Name mspdbsrv -Force`, повторить.
- `warning LNK4042` для `lj_vm.obj` (LuaJIT) — штатное.
