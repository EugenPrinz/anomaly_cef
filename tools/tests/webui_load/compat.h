#pragma once
// the few names of xrCore that LzHuf.cpp and the LZO sources use (the bench builds these files of the engine as they are)
#include <windows.h>
#include <stdlib.h>
#include <string.h>
#include <assert.h>
#include <stdio.h>
typedef unsigned char u8;
typedef unsigned int u32;
#define IC __forceinline
#define xr_malloc malloc
#define xr_realloc realloc
#define xr_free(p) (free(p), (p) = 0)
#define VERIFY assert
#define ICF __forceinline
