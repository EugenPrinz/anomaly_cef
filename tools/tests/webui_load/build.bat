@echo off
rem builds bench.exe (optimized) and bench_asan.exe (the address checker) into _build\webui_load
setlocal
set here=%~dp0
set root=%here%..\..\..
set out=%root%\_build\webui_load
if not exist "%out%" mkdir "%out%"
call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul
rem the decoders of the engine as they are, without its precompiled header
for %%f in (LzHuf rt_lzo1x_d1 ShaderSourceCRC) do findstr /v /c:"#include \"stdafx.h\"" "%root%\src\xrCore\%%f.cpp" > "%out%\%%f.cpp"
cd /d "%out%"
set src="%here%bench.cpp" "%here%shader_sum.cpp" LzHuf.cpp rt_lzo1x_d1.cpp
set opt=/nologo /std:c++17 /EHsc /W3 /wd5033 /MD /D_CRT_SECURE_NO_WARNINGS /DNOMINMAX /I"%out%" /I"%root%\src\xrCore" /FI"%here%compat.h"
cl %opt% /O2 %src% /Fe:bench.exe /link winmm.lib || exit /b 1
cl %opt% /Od /Zi /fsanitize=address %src% /Fe:bench_asan.exe /link winmm.lib || exit /b 1
