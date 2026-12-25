#pragma once
// [ext:webui] the header of a saved game (level, time, health) costs the unpacking of the whole save: tens of ms each on
// the main thread, 0.4 s for the list of the "load" window. Here a thread reads and unpacks a save ahead; the
// CSavedGameWrapper of the same file, made later on the main thread, takes it instead of reading (saved_game_wrapper.cpp).
// Lua: webui.save_warm(name), webui.save_warm_state(name) (webui_menu_saves.script).
#include <windows.h>
#include <condition_variable>
#include <deque>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#include "../../../xrServerEntities/alife_space.h" // ALIFE_VERSION, SAVE_EXTENSION

namespace webui_saves
{
enum state { none = 0, working = 1, ready = 2, failed = 3 };

struct item
{
	state		st = none;
	void*		data = nullptr;	// xr_malloc
	u32			size = 0;
	FILETIME	time = {};
	u64			length = 0;
};
struct shared
{
	std::mutex					mx;
	std::condition_variable		cv;
	std::map<std::string, item>	items;	// full path -> what the thread has of it
	std::deque<std::string>		queue;
	bool						running = false;	// the thread lives (it ends when the queue is empty)
};
// never destroyed: the thread may still read while the process ends
inline shared& all()
{
	static shared* s = new shared();
	return *s;
}

inline bool stamp(HANDLE f, FILETIME& time, u64& length)
{
	LARGE_INTEGER n;
	if (!GetFileTime(f, nullptr, nullptr, &time) || !GetFileSizeEx(f, &n))
		return false;
	length = u64(n.QuadPart);
	return true;
}

// the thread: the file whole, then unpacked. The game may write the same save meanwhile (every share allowed): a file
// that changed during the read is dropped
inline bool read(const std::string& path, item& out)
{
	HANDLE f = CreateFileA(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
						   OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
	if (f == INVALID_HANDLE_VALUE)
		return false;
	FILETIME t1 = {};
	u64 l1 = 0;
	std::vector<u8> raw;
	DWORD got = 0;
	bool ok = stamp(f, out.time, out.length) && out.length > 3 * sizeof(u32) && out.length < (256u << 20);
	if (ok)
	{
		raw.resize(size_t(out.length));
		ok = ReadFile(f, raw.data(), DWORD(raw.size()), &got, nullptr) && got == raw.size() && stamp(f, t1, l1) &&
			l1 == out.length && 0 == CompareFileTime(&t1, &out.time);
	}
	CloseHandle(f);
	if (!ok)
		return false;
	const u32* head = reinterpret_cast<const u32*>(raw.data()); // as CSavedGameWrapper reads it: -1, the version, the size
	if (head[0] != u32(-1) || head[1] < ALIFE_VERSION || !head[2] || head[2] > (1u << 30))
		return false;
	out.size = head[2];
	out.data = xr_malloc(out.size);
	rtc_decompress(out.data, out.size, raw.data() + 3 * sizeof(u32), u32(raw.size() - 3 * sizeof(u32)));
	return true;
}

inline void thread_main()
{
	SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
	shared& s = all();
	std::unique_lock<std::mutex> lock(s.mx);
	while (!s.queue.empty())
	{
		const std::string path = s.queue.front();
		s.queue.pop_front();
		lock.unlock();
		item it;
		it.st = read(path, it) ? ready : failed;
		lock.lock();
		item& at = s.items[path];
		if (at.data)
			xr_free(at.data);
		at = it;
	}
	s.running = false;
}

inline std::string full_path(LPCSTR name)
{
	string_path file, path;
	strconcat(sizeof(file), file, name, SAVE_EXTENSION);
	FS.update_path(path, "$game_saves$", file);
	return path;
}

// the main thread: read it ahead (nothing when it is being read or waits already). At most 4 unpacked saves wait
inline void warm(LPCSTR name)
{
	if (!name || !*name)
		return;
	const std::string path = full_path(name);
	shared& s = all();
	std::lock_guard<std::mutex> lock(s.mx);
	if (s.items.count(path))
		return;
	if (s.items.size() >= 4)
		for (auto it = s.items.begin(); it != s.items.end();)
			if (it->second.st == working)
				++it;
			else
			{
				if (it->second.data)
					xr_free(it->second.data);
				it = s.items.erase(it);
			}
	s.items[path].st = working;
	s.queue.push_back(path);
	if (!s.running)
	{
		s.running = true;
		std::thread(thread_main).detach();
	}
}

inline int warm_state(LPCSTR name)
{
	if (!name || !*name)
		return none;
	const std::string path = full_path(name);
	shared& s = all();
	std::lock_guard<std::mutex> lock(s.mx);
	auto it = s.items.find(path);
	return it == s.items.end() ? none : it->second.st;
}

// CSavedGameWrapper: the unpacked save, or null (read it as always). The caller frees it (xr_free)
inline void* take(LPCSTR path, u32& size)
{
	shared& s = all();
	std::lock_guard<std::mutex> lock(s.mx);
	auto it = s.items.find(path);
	if (it == s.items.end() || it->second.st == working)
		return nullptr;
	item got = it->second;
	s.items.erase(it);
	if (got.st != ready)
		return nullptr;
	WIN32_FILE_ATTRIBUTE_DATA now;
	if (!GetFileAttributesExA(path, GetFileExInfoStandard, &now) || CompareFileTime(&now.ftLastWriteTime, &got.time) ||
		((u64(now.nFileSizeHigh) << 32) | now.nFileSizeLow) != got.length)
	{
		xr_free(got.data); // saved again since
		return nullptr;
	}
	size = got.size;
	return got.data;
}
} // namespace webui_saves
