@echo off
rem the core logic of webui without the engine and CEF: builds and runs the tests (exit code not 0 on a failure)
setlocal
set here=%~dp0
set out=%here%..\..\..\_build\webui_core
if not exist "%out%" mkdir "%out%"
call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul
cl /nologo /std:c++17 /EHsc /W4 /O2 "%here%test_health.cpp" /Fe:"%out%\test_health.exe" /Fo:"%out%\\" >nul || exit /b 1
"%out%\test_health.exe" || exit /b 1
rem the scripts: webui_menu + webui_bridge over a fake engine (LuaJIT of the NuGet package of the build, or LUAJIT)
if "%LUAJIT%"=="" for /d %%d in ("%USERPROFILE%\.nuget\packages\ixray.luajit.binaries.win10.0.19041.0-x64\*") do set LUAJIT=%%d\bin\luajit.exe
pushd "%here%"
"%LUAJIT%" menu_test.lua "%here%..\..\..\mods\webui\gamedata\scripts" || (popd & exit /b 1)
"%LUAJIT%" mode_test.lua "%here%..\..\..\mods\webui\gamedata\scripts" || (popd & exit /b 1)
"%LUAJIT%" slices_test.lua "%here%..\..\..\mods\webui\gamedata\scripts" || (popd & exit /b 1)
"%LUAJIT%" parts_test.lua "%here%..\..\..\mods\webui\gamedata\scripts" || (popd & exit /b 1)
"%LUAJIT%" consent_test.lua "%here%..\..\..\mods\webui\gamedata\scripts" || (popd & exit /b 1)
popd
