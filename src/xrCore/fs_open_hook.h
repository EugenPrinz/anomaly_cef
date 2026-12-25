#pragma once
#include <atomic>
// [ext:webui] told of each file opened from the archives or the disk while a level loads (xrEngine\load_par.cpp sets
// it): the name as the file system keeps it, the archive (0xffffffff - a loose file), the place in it, the size there,
// the QueryPerformanceCounter ticks of the opening (reading and unpacking). Any thread
inline void (*g_fs_opened)(const char* name, unsigned vfs, unsigned ptr, unsigned size, long long ticks) = nullptr;

// load_big_reads, on while a level loads: the bytes of a file of an archive are asked for at once. Without it they come
// by page faults, a few pages at a time, and a hard drive pays for each of them
inline std::atomic<bool> g_fs_big_reads{false};

// a hint for Windows about a piece of a mapped file; nothing breaks if it is refused. Windows 7 has no such function
inline void fs_prefetch_view(const void* p, size_t size)
{
	struct range { void* at; size_t size; }; // WIN32_MEMORY_RANGE_ENTRY
	typedef BOOL (WINAPI* prefetch_fn)(HANDLE, ULONG_PTR, range*, ULONG);
	static const prefetch_fn fn =
		(prefetch_fn)(void*)GetProcAddress(GetModuleHandleA("kernel32.dll"), "PrefetchVirtualMemory");
	if (!fn || !size)
		return;
	range r = {(void*)p, size};
	fn(GetCurrentProcess(), 1, &r, 0);
}
