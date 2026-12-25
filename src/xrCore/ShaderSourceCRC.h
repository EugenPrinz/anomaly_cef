#pragma once

// [ext:webui] load_shader_memo: the included files are kept while it is on (a load makes hundreds of shaders of the same
// ones); forget them before it goes on again
#include <atomic>
inline std::atomic<bool> g_shader_memo{false};
XRCORE_API void shader_memo_forget();

XRCORE_API u32 getShaderSourceCrc32(const void* sourceData, u32 sourceSize, LPCSTR shaderPath);
