# [ext:webui] builds what the game needs from CEF, out of the MSBuild solution:
# - libcef_dll_wrapper.lib - the C++ wrapper of libcef, with /MD like the engine (xrEngine links it);
# - webui_helper.exe       - the subprocess of CEF (goes to bin\cef\ of the game).
# tools\build_webui_cef.ps1 runs it: _build\cef\ is the build folder.
cmake_minimum_required(VERSION 3.21)
project(webui_cef)

set(CEF_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../../../3rd party/cef")
get_filename_component(CEF_ROOT "${CEF_ROOT}" ABSOLUTE)
list(APPEND CMAKE_MODULE_PATH "${CEF_ROOT}/cmake")

# the engine: /MD, no sandbox (the browser process is the game exe, it links no cef_sandbox)
set(USE_SANDBOX OFF CACHE BOOL "" FORCE)
set(CEF_RUNTIME_LIBRARY_FLAG "/MD" CACHE STRING "" FORCE)

find_package(CEF REQUIRED)

add_subdirectory(${CEF_LIBCEF_DLL_WRAPPER_PATH} libcef_dll_wrapper)

ADD_LOGICAL_TARGET("libcef_lib" "${CEF_LIB_DEBUG}" "${CEF_LIB_RELEASE}")

add_executable(webui_helper WIN32 webui_helper.cpp webui_helper.exe.manifest)
SET_EXECUTABLE_TARGET_PROPERTIES(webui_helper)
add_dependencies(webui_helper libcef_dll_wrapper)
target_link_libraries(webui_helper libcef_lib libcef_dll_wrapper ${CEF_STANDARD_LIBS})
