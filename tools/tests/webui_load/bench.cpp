// The parts of the parallel loading that need no game: tools\tests\webui_load\run.ps1
//   bench list <game> <level> <out>   the textures of a level with their places in the archives
//   bench sched                       the frame schedule and the statistics of the gaps (fails with code 1)
//   bench stress <seconds>            the reader and the workers under load, cancels and stops (built with ASan)
//   bench disk <list> <way> <count> <skip>   cold reads: random12 | order1 | behind12
//   bench reads <game> <level> <from> <count> [seconds]   the files of appdata\load_lists\<level>.txt, cold, opened as the
//                                     engine opens them (a view of the archive) without and with load_big_reads
//   bench sounds [game]               the list of the sounds: kept, stale, damaged; the checksums of the archives of the game
//   bench shaders <game>              the sums of the shader sources with and without load_shader_memo
//   bench models [game]               the names in the models (load_object_files): damaged ones, all the models of the game,
//                                     the reader of the files of objects with stops at any moment
#include "load_io.h"
#include "load_models.h"
#include "fs_open_hook.h"
#include "../xrSound/sound_info.h"
#include <cstdio>
#include <map>
#include <random>
#include <set>
#include <functional>
#include <filesystem>
#include <fstream>
#include <sstream>

void _decompressLZ(unsigned char** dest, unsigned* dest_sz, void* src, unsigned src_sz);
extern "C" int __cdecl lzo1x_decompress(const unsigned char*, size_t, unsigned char*, size_t*, void*);

using namespace load_io;
namespace fs = std::filesystem;

static int g_failed = 0;
#define CHECK(x) do { if (!(x)) { ++g_failed; printf("FAILED %s:%d: %s\n", __FILE__, __LINE__, #x); } } while (0)

static void threads(unsigned n, const std::function<void(unsigned)>& fn)
{
	std::vector<std::thread> t;
	for (unsigned i = 0; i < n; ++i)
		t.emplace_back(fn, i);
	for (auto& x : t)
		x.join();
}

// ---------------------------------------------------------------- the archives

struct entry { std::string archive; unsigned at, packed, real, crc; };

static bool chunk(FILE* f, unsigned id, std::vector<unsigned char>& out)
{
	fseek(f, 0, SEEK_SET);
	unsigned h[2];
	while (fread(h, 4, 2, f) == 2)
	{
		if ((h[0] & 0x7fffffff) != id)
		{
			fseek(f, long(h[1]), SEEK_CUR);
			continue;
		}
		out.resize(h[1]);
		if (fread(out.data(), 1, h[1], f) != h[1])
			return false;
		if (h[0] & 0x80000000)
		{
			unsigned char* d = nullptr;
			unsigned n = 0;
			_decompressLZ(&d, &n, out.data(), h[1]);
			out.assign(d, d + n);
			free(d);
		}
		return true;
	}
	return false;
}

static void read_archive(const std::string& path, std::map<std::string, entry>& to)
{
	FILE* f = nullptr;
	if (fopen_s(&f, path.c_str(), "rb"))
		return;
	std::vector<unsigned char> h;
	if (chunk(f, 1, h))
		for (size_t p = 0; p + 18 <= h.size();)
		{
			const unsigned n = *(unsigned short*)&h[p];
			p += 2;
			const unsigned* v = (const unsigned*)&h[p];
			std::string name((const char*)&h[p + 12], n - 16);
			for (char& c : name)
				c = c == '/' ? '\\' : char(tolower((unsigned char)c));
			to[name] = entry{path, *(unsigned*)&h[p + n - 4], v[1], v[0], v[2]};
			p += n;
		}
	fclose(f);
}

static std::vector<unsigned char> load(const entry& e)
{
	FILE* f = nullptr;
	std::vector<unsigned char> in(e.packed), out;
	if (fopen_s(&f, e.archive.c_str(), "rb"))
		return out;
	_fseeki64(f, e.at, SEEK_SET);
	fread(in.data(), 1, in.size(), f);
	fclose(f);
	if (e.packed == e.real)
		return in;
	out.resize(e.real);
	size_t n = e.real;
	lzo1x_decompress(in.data(), in.size(), out.data(), &n, nullptr);
	return out;
}

static int make_list(const std::string& game, const std::string& level, const char* out)
{
	std::map<std::string, entry> tex, lev;
	for (const char* dir : {"textures", "addons", "mods", "patches"})
	{
		if (!fs::exists(game + "\\db\\" + dir))
			continue;
		std::vector<std::string> a;
		for (auto& e : fs::directory_iterator(game + "\\db\\" + dir))
			if (e.path().extension().string().compare(0, 3, ".db") == 0)
				a.push_back(e.path().string());
		std::sort(a.begin(), a.end());
		for (auto& p : a)
			read_archive(p, tex);
	}
	for (auto& e : fs::directory_iterator(game + "\\db\\levels"))
		if (e.path().filename().string().find(level) != std::string::npos)
			read_archive(e.path().string(), lev);
	auto find_end = [](std::map<std::string, entry>& m, const std::string& tail) -> const entry* {
		for (auto& x : m)
			if (x.first.size() >= tail.size() && x.first.compare(x.first.size() - tail.size(), tail.size(), tail) == 0)
				return &x.second;
		return nullptr;
	};
	const entry* l = find_end(lev, level + "\\level");
	if (!l)
		return printf("no level file of %s\n", level.c_str()), 1;
	std::vector<unsigned char> data = load(*l), shaders;
	for (size_t p = 0; p + 8 <= data.size();)
	{
		const unsigned id = *(unsigned*)&data[p], n = *(unsigned*)&data[p + 4];
		if ((id & 0x7fffffff) == 2)
			shaders.assign(data.begin() + p + 8, data.begin() + p + 8 + n);
		p += 8 + size_t(n);
	}
	std::set<std::string> names;
	const unsigned count = shaders.size() > 4 ? *(unsigned*)shaders.data() : 0;
	size_t p = 4;
	for (unsigned i = 0; i < count && p < shaders.size(); ++i)
	{
		std::string s((const char*)&shaders[p]);
		p += s.size() + 1;
		const size_t slash = s.find('/');
		if (slash == std::string::npos)
			continue;
		std::stringstream list(s.substr(slash + 1));
		for (std::string t; std::getline(list, t, ',');)
		{
			for (char& c : t)
				c = c == '/' ? '\\' : char(tolower((unsigned char)c));
			for (const char* tail : {"", "_bump", "_bump#"})
				names.insert(t + tail);
		}
	}
	// the order of the engine: by the name
	std::ofstream o(out);
	unsigned n = 0;
	unsigned long long packed = 0, real = 0;
	std::map<std::string, const entry*> by_tail;
	for (auto& x : tex)
	{
		const size_t at = x.first.find("textures\\");
		if (at != std::string::npos)
			by_tail[x.first.substr(at + 9)] = &x.second;
	}
	for (const std::string& t : names)
	{
		const entry* e = find_end(lev, level + "\\" + t + ".dds");
		if (!e)
		{
			auto it = by_tail.find(t + ".dds");
			e = it == by_tail.end() ? nullptr : it->second;
		}
		if (!e)
			continue;
		o << e->archive << '\t' << e->at << '\t' << e->packed << '\t' << e->real << '\n';
		++n;
		packed += e->packed;
		real += e->real;
	}
	printf("%s: %u shaders, %u texture files, %.0f MB packed, %.0f MB unpacked\n", level.c_str(), count, n, packed / 1e6,
		   real / 1e6);
	return n ? 0 : 1;
}

// ---------------------------------------------------------------- the frame schedule

static int test_sched()
{
	{ // even steps: a check each 5 ms gives a frame each 33.3 ms on the grid, whatever the jitter of the checks
		frame_schedule s;
		s.reset(30);
		double t = 1000, first = t;
		std::vector<double> at;
		std::mt19937 rnd(1);
		while (at.size() < 300)
		{
			if (s.due(t))
			{
				s.presented(t);
				at.push_back(t);
			}
			t += 1 + rnd() % 5;
		}
		CHECK(std::fabs((at.back() - first) - 299 * s.period) < 6); // no drift
		for (size_t i = 1; i < at.size(); ++i)
			CHECK(at[i] - at[i - 1] > s.period - 6 && at[i] - at[i - 1] < s.period + 6);
		CHECK(s.skipped == 0);
	}
	{ // a long step: one frame at its end, no burst, back on the same grid
		frame_schedule s;
		s.reset(30);
		s.presented(0);
		s.presented(s.next);
		CHECK(s.due(1000));
		s.presented(1000);
		CHECK(!s.due(1001) && s.left(1000) >= s.period * 0.5 && s.left(1000) <= s.period * 1.5);
		const double n = s.next / s.period;
		CHECK(std::fabs(n - std::floor(n + 0.5)) < 1e-6);
		CHECK(s.skipped >= 27 && s.skipped <= 29);
	}
	{ // a frame just before the next slot: that slot is skipped
		frame_schedule s;
		s.reset(30);
		s.presented(0);
		s.presented(s.period * 1.9);
		CHECK(std::fabs(s.next - s.period * 3) < 1e-6);
	}
	{ // a frame out of turn does not move the grid
		frame_schedule s;
		s.reset(30);
		s.presented(0);
		const double n = s.next;
		s.presented(10);
		CHECK(s.next == n);
	}
	{ // the gaps get the step that took the most of them
		frame_stats st;
		st.present(1);
		st.begin_step("short", 2);
		st.begin_step("spawn stalker", 10);
		st.begin_step("after", 190);
		st.present(200);
		st.begin_step("across", 210);
		st.present(230);
		st.present(500); // goes on through the frame
		st.present(530);
		CHECK(st.gaps.size() == 2 && 0 == strcmp(st.gaps[0].name, "spawn stalker") && 0 == strcmp(st.gaps[1].name, "across"));
		CHECK(st.late == 2 && st.frames == 4 && st.longest == 270);
	}
	// a real clock: this thread presents while 12 workers keep the processor busy
	for (int low = 0; low < 2; ++low)
	{
		std::atomic<bool> stop{false};
		std::vector<std::thread> busy;
		for (int i = 0; i < 12; ++i)
			busy.emplace_back([&] {
				if (low)
					SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
				volatile double x = 1;
				while (!stop)
					x = std::sqrt(x + 1);
			});
		HANDLE ev = CreateEventA(nullptr, TRUE, FALSE, nullptr);
		// as upload_in_order in ResourceManager.cpp: the workers below, the thread of the frames above the normal
		thread_priority mine(low ? THREAD_PRIORITY_ABOVE_NORMAL : THREAD_PRIORITY_NORMAL);
		frame_timer timer;
		frame_schedule s;
		s.reset(30);
		frame_stats st;
		for (const double from = now_ms(); now_ms() - from < 8000;)
		{
			if (s.due(now_ms()))
			{
				const double t = now_ms();
				s.presented(t);
				st.present(t);
			}
			timer.wait(ev, s.left(now_ms()));
		}
		stop = true;
		for (auto& b : busy)
			b.join();
		CloseHandle(ev);
		printf("real clock, 12 busy workers, priorities %s: %u frames, %.2f ms average, longest %.1f ms, over 40 ms: %u\n",
			   low ? "as in the engine" : "all normal", st.frames, st.sum / st.frames, st.longest, st.late);
		if (low)
			CHECK(std::fabs(st.sum / st.frames - 33.33) < 0.5 && st.late <= st.frames / 50);
	}
	printf(g_failed ? "schedule: %d FAILED\n" : "schedule: ok\n", g_failed);
	return g_failed ? 1 : 0;
}

// ---------------------------------------------------------------- the reader and the workers

static int stress(double seconds)
{
	const fs::path dir = fs::temp_directory_path() / "webui_load_stress";
	fs::create_directories(dir);
	std::vector<std::string> files;
	for (int i = 0; i < 4; ++i)
	{
		files.push_back((dir / ("f" + std::to_string(i))).string());
		std::ofstream(files.back(), std::ios::binary) << std::string(3000000, char('a' + i));
	}
	files.push_back((dir / "missing").string());
	std::mt19937 rnd(7);
	unsigned rounds = 0, cancels = 0, stops = 0;
	const double from = now_ms();
	while (now_ms() - from < seconds * 1000)
	{
		auto reader = std::make_unique<disk_reader>((rnd() & 3) == 0);
		for (int k = 0; k < 6; ++k, ++rounds)
		{
			job_ptr back = std::make_shared<job>(), j = std::make_shared<job>();
			back->files = j->files = files;
			for (int i = 0; i < 60; ++i)
				back->ranges.push_back({unsigned(rnd() % 5), rnd() % 2900000, unsigned(rnd() % 200000), 0u});
			const unsigned n = 200 + rnd() % 400;
			for (unsigned i = 0; i < n; ++i)
				j->ranges.push_back({unsigned(rnd() % 5), rnd() % 3100000, unsigned(rnd() % 4 ? rnd() % 60000 : 0), i});
			j->sort_by_disk();
			CHECK(reader->submit(back, false));
			CHECK(reader->submit(j, true));
			const int what = rnd() % 4;
			std::vector<std::atomic<int>> seen(n);
			std::atomic<bool> early{false};
			// what the game does: a loader thread with the workers under it, this thread makes frames meanwhile and
			// adds to the "map of textures" the workers do not see (they have the snapshot)
			std::map<int, std::string> textures;
			std::atomic<bool> done{false};
			std::thread loader([&] {
				process_behind(*reader, *j, 12, threads, [&](unsigned tag) {
					++seen[tag];
					if (what > 1 && !j->cancelled) // the range is read when its work starts
					{
						bool found = false;
						const unsigned d = j->done;
						for (unsigned i = 0; i < d && !found; ++i)
							found = j->ranges[i].tag == tag;
						if (!found && !j->cancelled)
							early = true;
					}
				});
				done = true;
			});
			if (what == 0)
			{
				Sleep(rnd() % 4);
				reader->cancel(*j);
				++cancels;
			}
			if (what == 1 && k == 5)
			{
				Sleep(rnd() % 4);
				reader->stop(); // the game quits: the workers must not hang
				++stops;
			}
			for (int i = 0; !done; ++i)
			{
				textures[i] = "webui";
				Sleep(0);
			}
			loader.join();
			CHECK(!early);
			for (auto& s : seen)
				CHECK(s == 1);
		}
	}
	fs::remove_all(dir);
	printf("stress: %u rounds, %u cancels, %u stops, %s\n", rounds, cancels, stops, g_failed ? "FAILED" : "ok");
	return g_failed ? 1 : 0;
}

// ---------------------------------------------------------------- the disk

static std::vector<entry> g_list;

static void read_list(const char* path)
{
	std::ifstream in(path);
	for (std::string l; std::getline(in, l);)
	{
		std::stringstream s(l);
		entry e;
		std::getline(s, e.archive, '\t');
		s >> e.at >> e.packed >> e.real;
		g_list.push_back(e);
	}
}

// Windows drops the cached pages of a file when it is opened without buffering and nobody else has it open
static void drop_cache()
{
	std::set<std::string> a;
	for (auto& e : g_list)
		a.insert(e.archive);
	for (auto& p : a)
	{
		HANDLE h = CreateFileA(p.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_FLAG_NO_BUFFERING, nullptr);
		if (h != INVALID_HANDLE_VALUE)
			CloseHandle(h);
	}
}

// as CLocatorAPI::file_from_archive: a view of the archive, unpacked into memory
static std::map<std::string, HANDLE> g_maps;
static void open_file(const entry& e)
{
	const unsigned g = 65536, from = e.at / g * g;
	unsigned char* v = (unsigned char*)MapViewOfFile(g_maps[e.archive], FILE_MAP_READ, 0, from, e.at - from + e.packed);
	if (!v)
		return;
	std::vector<unsigned char> out(e.real);
	size_t n = e.real;
	if (e.packed == e.real)
		memcpy(out.data(), v + (e.at - from), n);
	else
		lzo1x_decompress(v + (e.at - from), e.packed, out.data(), &n, nullptr);
	UnmapViewOfFile(v);
}

static int disk(const char* list, const std::string& way, unsigned count, unsigned skip)
{
	read_list(list);
	// a slice of the list, evenly over it: each way gets textures of its own, so a warm cache can't help the next
	std::vector<entry> part;
	const unsigned step = (std::max)(1u, unsigned(g_list.size()) / count);
	for (unsigned i = skip; i < g_list.size() && part.size() < count; i += step)
		part.push_back(g_list[i]);
	drop_cache();
	g_list = part;
	std::vector<HANDLE> files;
	for (auto& e : g_list)
		if (!g_maps.count(e.archive))
		{
			HANDLE f = CreateFileA(e.archive.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, 0, nullptr);
			g_maps[e.archive] = CreateFileMappingA(f, nullptr, PAGE_READONLY, 0, 0, nullptr);
			files.push_back(f);
		}
	double mb = 0;
	for (auto& e : g_list)
		mb += e.packed / 1e6;
	auto go = [&](const std::string& w) {
		const double t = now_ms();
		if (w == "random12")
		{
			std::atomic<size_t> next{0};
			threads(12, [&](unsigned) { for (size_t i; (i = next++) < g_list.size();) open_file(g_list[i]); });
		}
		else
		{
			job_ptr j = std::make_shared<job>();
			for (unsigned i = 0; i < g_list.size(); ++i)
				j->ranges.push_back({j->file(g_list[i].archive.c_str()), g_list[i].at, g_list[i].packed, i});
			j->sort_by_disk();
			disk_reader r;
			r.submit(j, true);
			process_behind(r, *j, 12, threads, [&](unsigned tag) { open_file(g_list[tag]); });
		}
		return now_ms() - t;
	};
	const double cold = go(way), warm = go(way);
	printf("%-9s %4zu files %4.0f MB: cold %6.0f ms, %5.1f ms a file, %4.0f MB/s;  again from the cache %5.0f ms\n",
		   way.c_str(), g_list.size(), mb, cold, cold / g_list.size(), mb * 1000 / cold, warm);
	return 0;
}

// ---------------------------------------------------------------- the reads of the engine (load_big_reads)

static std::map<std::string, entry> read_game(const std::string& game, const std::string& level)
{
	std::map<std::string, entry> all;
	std::vector<std::string> a;
	for (auto& e : fs::recursive_directory_iterator(game + "\\db"))
	{
		const std::string p = e.path().string();
		if (e.is_regular_file() && e.path().extension().string().compare(0, 3, ".db") == 0 &&
			(p.find("\\levels\\") == std::string::npos || p.find(level) != std::string::npos))
			a.push_back(p);
	}
	std::sort(a.begin(), a.end());
	for (auto& p : a)
		read_archive(p, all);
	return all;
}

static int reads(const std::string& game, const std::string& level, size_t from, size_t count, double seconds)
{
	const std::map<std::string, entry> all = read_game(game, level);
	std::map<std::string, const entry*> by_tail; // the archives start at different folders
	for (auto& x : all)
		for (size_t p = 0;;)
		{
			by_tail[x.first.substr(p)] = &x.second;
			p = x.first.find('\\', p);
			if (p++ == std::string::npos)
				break;
		}
	std::vector<const entry*> files;
	std::ifstream f(game + "\\appdata\\load_lists\\" + level + ".txt");
	for (std::string l; std::getline(f, l) && files.size() < from + count;)
	{
		size_t p = l.find("gamedata\\");
		while (p != std::string::npos)
		{
			p = l.find('\\', p);
			if (p++ == std::string::npos)
				break;
			auto it = by_tail.find(l.substr(p));
			if (it != by_tail.end())
			{
				files.push_back(it->second);
				break;
			}
		}
	}
	files.erase(files.begin(), files.begin() + std::min(from, files.size()));
	if (files.empty())
		return printf("no files\n"), 1;
	// blocks of 20 files take turns, and change places in the next pass: what else uses the disk then slows both alike
	double ms[2] = {}, mb[2] = {};
	unsigned n[2] = {};
	std::vector<unsigned> sums(files.size());
	const double begin = now_ms();
	for (int pass = 0; pass < 4 && now_ms() - begin < seconds * 1000; ++pass)
	{
		struct arc { HANDLE f, m; unsigned long long size; };
		std::map<std::string, arc> open;
		for (auto* e : files)
			open[e->archive];
		for (auto& x : open)
		{
			// an opening without buffering drops the file from the cache
			HANDLE h = CreateFileA(x.first.c_str(), GENERIC_READ, 7, 0, OPEN_EXISTING, FILE_FLAG_NO_BUFFERING, 0);
			CloseHandle(h);
			x.second.f = CreateFileA(x.first.c_str(), GENERIC_READ, 3, 0, OPEN_EXISTING, 0, 0);
			x.second.m = CreateFileMappingA(x.second.f, 0, PAGE_READONLY, 0, 0, 0);
			LARGE_INTEGER s;
			GetFileSizeEx(x.second.f, &s);
			x.second.size = s.QuadPart;
		}
		for (size_t i = 0; i < files.size() && now_ms() - begin < seconds * 1000; ++i)
		{
			const entry* e = files[i];
			const int big = int(i / 20 + pass) & 1;
			const double b = now_ms();
			const arc& a = open[e->archive];
			const unsigned long long s = e->at & ~65535ull;
			const unsigned long long z = std::min<unsigned long long>((e->at + (unsigned long long)e->packed + 65535) & ~65535ull, a.size);
			const char* v = (const char*)MapViewOfFile(a.m, FILE_MAP_READ, 0, DWORD(s), size_t(z - s));
			if (!v)
				return printf("no view\n"), 1;
			if (big)
				fs_prefetch_view(v + (e->at - s), e->packed);
			unsigned sum = 1;
			for (unsigned k = 0; k < e->packed; ++k)
				sum = sum * 31 + (unsigned char)v[e->at - s + k];
			UnmapViewOfFile(v);
			ms[big] += now_ms() - b;
			mb[big] += e->packed / 1048576.0;
			++n[big];
			CHECK(!sums[i] || sums[i] == sum);
			sums[i] = sum;
		}
		for (auto& x : open)
		{
			CloseHandle(x.second.m);
			CloseHandle(x.second.f);
		}
	}
	for (int k = 0; k < 2; ++k)
		printf("%-15s %4u files, %6.1f MB: %6.0f ms, %5.1f ms a file, %4.0f MB/s\n", k ? "load_big_reads" : "page faults", n[k],
			   mb[k], ms[k], ms[k] / std::max(1u, n[k]), mb[k] * 1000 / std::max(1.0, ms[k]));
	return g_failed != 0;
}

// ---------------------------------------------------------------- the list of the sounds (load_sound_info)

static int sounds(const char* game)
{
	using namespace sound_info;
	const std::string path = "sound_info_test.bin";
	remove(path.c_str());
	const data a = {1000, 1, comment_ok, 7, 1.5f, 2, 30, 40}, b = {2000, 2, comment_missing, 0, 1, 1, 300, 300};
	const stamp s = {500, 0x1234, 0};
	auto same = [](const data& x, const data& y) { return !memcmp(&x, &y, sizeof(x)); };
	data d;
	{
		store t;
		t.open(path.c_str());
		CHECK(t.size() == 0 && !t.find("a", s, d));
		t.put("a", s, a);
		t.put("folder\\b", s, b);
		data bad = a;
		bad.max_dist = NAN;
		t.put("bad", s, bad);
		CHECK(!t.find("bad", s, d));
		CHECK(t.find("a", s, d, true) && t.known == 1);
		const std::vector<std::string> used = t.used();
		CHECK(used.size() == 1 && used[0] == "a" && t.used().empty());
		std::vector<std::thread> many; // a load asks from the main thread, nothing says it stays so
		for (int k = 0; k < 8; ++k)
			many.emplace_back([&, k] {
				data x;
				for (int i = 0; i < 3000; ++i)
				{
					const std::string n = std::to_string(k) + "_" + std::to_string(i);
					t.put(n.c_str(), {unsigned(i), unsigned(k), 0}, a);
					CHECK(t.find(n.c_str(), {unsigned(i), unsigned(k), 0}, x) && same(x, a));
					if (i % 1500 == 0)
						t.save();
				}
			});
		for (auto& x : many)
			x.join();
		t.save();
	}
	std::vector<char> file;
	{
		store t;
		t.open(path.c_str());
		CHECK(t.size() == 24002);
		CHECK(t.find("a", s, d) && same(d, a));
		CHECK(t.find("folder\\b", s, d) && same(d, b));
		CHECK(!t.find("a", {501, 0x1234, 0}, d) && !t.find("a", {500, 0x1235, 0}, d) && !t.find("a", {500, 0x1234, 1}, d));
		t.put("a", {501, 0x1234, 0}, b); // the file has changed: the new entry takes the place of the old one
		CHECK(!t.find("a", s, d) && t.find("a", {501, 0x1234, 0}, d) && same(d, b) && t.size() == 24002);
		std::ifstream f(path, std::ios::binary);
		file.assign(std::istreambuf_iterator<char>(f), {});
	}
	std::mt19937 rnd(3);
	for (int i = 0; i < 60; ++i) // a cut or a changed byte: an empty list, no crash
	{
		std::vector<char> x = file;
		if (i & 1)
			x.resize(i == 1 ? 0 : rnd() % x.size());
		else
			x[i == 0 ? 0 : rnd() % x.size()] ^= 0x41;
		std::ofstream(path, std::ios::binary).write(x.data(), x.size());
		store t;
		t.open(path.c_str());
		CHECK(t.size() == 0);
	}
	remove(path.c_str());
	if (game)
	{
		unsigned table[256];
		for (unsigned i = 0; i < 256; ++i)
		{
			unsigned c = i;
			for (int k = 0; k < 8; ++k)
				c = c & 1 ? 0xedb88320 ^ (c >> 1) : c >> 1;
			table[i] = c;
		}
		std::vector<const entry*> ogg;
		const std::map<std::string, entry> all = read_game(game, "no level");
		std::set<std::pair<unsigned, unsigned>> stamps;
		unsigned zero = 0, right = 0, packed = 0, wrong = 0;
		for (auto& x : all)
			if (x.first.size() > 4 && !x.first.compare(x.first.size() - 4, 4, ".ogg"))
			{
				ogg.push_back(&x.second);
				zero += !x.second.crc;
				stamps.insert({x.second.crc, x.second.real});
			}
		std::shuffle(ogg.begin(), ogg.end(), rnd);
		auto sum = [&](const std::vector<unsigned char>& v) {
			unsigned c = ~0u;
			for (unsigned char x : v)
				c = table[(c ^ x) & 255] ^ (c >> 8);
			return ~c;
		};
		const double t = now_ms();
		for (size_t i = 0; i < ogg.size() && now_ms() - t < 15000; ++i)
		{
			if (sum(load(*ogg[i])) == ogg[i]->crc)
				++right;
			else
			{
				entry raw = *ogg[i];
				raw.real = raw.packed;
				sum(load(raw)) == ogg[i]->crc ? ++packed : ++wrong;
			}
		}
		printf("sounds in the archives: %zu, without a checksum %u, different size and checksum %zu; checked: %u right for the "
			   "file, %u for its packed bytes, %u wrong\n", ogg.size(), zero, stamps.size(), right, packed, wrong);
	}
	printf(g_failed ? "%d FAILED\n" : "the list of the sounds: ok\n", g_failed);
	return g_failed != 0;
}

// ---------------------------------------------------------------- the shaders and the models

// the archives start at different folders: "...\\meshes\\x" -> "meshes\\x"
static std::map<std::string, entry> read_folders(const std::string& game, const std::vector<std::string>& folders)
{
	std::map<std::string, entry> out;
	for (auto& x : read_game(game, "no level"))
		for (const std::string& f : folders)
		{
			const size_t p = ("\\" + x.first).find("\\" + f);
			if (p != std::string::npos)
			{
				out[x.first.substr(p)] = x.second;
				break;
			}
		}
	return out;
}

int test_shaders(std::map<std::string, std::vector<unsigned char>> all);

static int shaders(const std::string& game)
{
	std::map<std::string, std::vector<unsigned char>> all;
	for (auto& x : read_folders(game, {"shaders\\"}))
		all[x.first.substr(8)] = load(x.second);
	const std::string loose = game + "\\gamedata\\shaders\\";
	if (fs::exists(loose))
		for (auto& e : fs::recursive_directory_iterator(loose))
			if (e.is_regular_file())
			{
				std::string n = e.path().string().substr(loose.size());
				for (char& c : n)
					c = char(tolower((unsigned char)c));
				std::ifstream f(e.path(), std::ios::binary);
				all[n].assign(std::istreambuf_iterator<char>(f), {});
			}
	return test_shaders(std::move(all));
}

static void put(std::vector<unsigned char>& to, unsigned id, const std::string& data)
{
	const unsigned h[2] = {id, unsigned(data.size())};
	to.insert(to.end(), (const unsigned char*)h, (const unsigned char*)(h + 2));
	to.insert(to.end(), data.begin(), data.end());
}

template <size_t N> std::string bytes(const char (&s)[N]) { return std::string(s, N - 1); }

static int models(const char* game)
{
	auto text = [](const std::vector<unsigned char>& v) { return std::string(v.begin(), v.end()); };
	std::vector<unsigned char> child, children, model;
	put(child, 1, "header");
	put(child, 2, bytes("Act\\Face , act\\eyes\0models\\model\0"));
	put(children, 0, text(child));
	put(children, 1, text(child));
	put(model, 1, "header");
	put(model, 9, text(children));
	put(model, 19, bytes("actors\\a, actors\\b\\*.omf\0"));
	put(model, 24, bytes("\2\0\0\0actors\\c\0actors\\d\0"));
	std::vector<std::string> t, m;
	model_refs(model.data(), model.size(), t, m);
	CHECK((t == std::vector<std::string>{"act\\face", "act\\eyes", "act\\face", "act\\eyes"}));
	CHECK((m == std::vector<std::string>{"actors\\a", "actors\\b\\*.omf", "actors\\c", "actors\\d"}));
	std::mt19937 rnd(5);
	for (int i = 0; i < 20000; ++i)
	{
		std::vector<unsigned char> x(model.begin(), model.begin() + rnd() % (model.size() + 1));
		x.shrink_to_fit();
		for (unsigned k = rnd() % 4; k-- && !x.empty();)
			x[rnd() % x.size()] = (unsigned char)rnd();
		t.clear();
		m.clear();
		model_refs(x.data(), x.size(), t, m);
		CHECK(t.size() + m.size() < 1000);
	}
	if (game)
	{
		auto index = std::make_shared<file_index>();
		index->meshes = "meshes\\";
		index->textures = "textures\\";
		std::map<std::string, unsigned> archives;
		const std::map<std::string, entry> all = read_folders(game, {"meshes\\", "textures\\"});
		std::vector<const std::pair<const std::string, entry>*> ogf;
		for (auto& x : all)
		{
			auto a = archives.emplace(x.second.archive, unsigned(archives.size())).first;
			if (a->second == index->archives.size())
				index->archives.push_back(x.second.archive);
			index->files.push_back({x.first, a->second, x.second.at, x.second.packed, x.second.real});
			if (!x.first.compare(0, 7, "meshes\\") && x.first.size() > 4 && !x.first.compare(x.first.size() - 4, 4, ".ogf"))
				ogf.push_back(&x);
		}
		index->sort();
		std::sort(ogf.begin(), ogf.end(), [](auto a, auto b) { // the order of the disk
			return a->second.archive != b->second.archive ? a->second.archive < b->second.archive : a->second.at < b->second.at;
		});
		const size_t from = ogf.size() > 1500 ? rnd() % (ogf.size() - 1500) : 0;
		unsigned done = 0, no_textures = 0, tex[2] = {}, mot[2] = {};
		const double began = now_ms();
		for (size_t i = from; i < ogf.size() && now_ms() - began < 15000; ++i, ++done)
		{
			t.clear();
			m.clear();
			const std::vector<unsigned char> b = load(ogf[i]->second);
			model_refs(b.data(), b.size(), t, m);
			no_textures += t.empty();
			for (auto& n : t)
				++tex[index->find(index->textures + n + ".dds") != nullptr];
			for (auto& n : m)
				if (n.find('*') == std::string::npos)
					++mot[index->find(index->meshes + n + ".omf") != nullptr];
		}
		printf("models: %zu in the archives, %u looked at, %u name no texture; textures named: %u found, %u not; animations: %u "
			   "found, %u not\n", ogf.size(), done, no_textures, tex[1], tex[0], mot[1], mot[0]);
		CHECK(done && tex[1] > tex[0]);

		auto unpack = [](unsigned char* to, unsigned real, const unsigned char* p, unsigned packed) {
			size_t n = real;
			lzo1x_decompress(p, packed, to, &n, nullptr);
		};
		std::vector<std::string> names;
		for (size_t i = from; i < ogf.size() && names.size() < 150; ++i)
			names.push_back(ogf[i]->first.substr(7));
		names.push_back("no\\such.ogf");
		object_files::counts c;
		const double start = now_ms();
		unsigned rounds = 0;
		for (; now_ms() - start < 15000 && rounds < 200; ++rounds) // stops at any moment, the reader goes on
		{
			disk_reader r;
			object_files o;
			o.start(r, index, names, 300ull << 20, unpack);
			std::this_thread::sleep_for(std::chrono::milliseconds(rnd() % 60));
			if (rounds & 1)
				o.start(r, index, names, 300ull << 20, unpack); // a new load begins before the old one is over
			o.stop();
		}
		{
			disk_reader r;
			object_files o;
			o.start(r, index, names, 300ull << 20, unpack);
			for (int i = 0; i < 100 && !c.models; ++i)
			{
				std::this_thread::sleep_for(std::chrono::milliseconds(100));
				c = o.done();
			}
			CHECK(c.models == names.size() - 1 && c.textures && c.bytes <= 300ull << 20);
			o.stop();
		}
		printf("the files of 150 models: %u models, %u animations, %u textures, %.0f MB; %u stops\n", c.models, c.motions,
			   c.textures, double(c.bytes) / 1048576.0, rounds);
	}
	printf(g_failed ? "%d FAILED\n" : "the files of the objects: ok\n", g_failed);
	return g_failed != 0;
}

// the job of the small loose files of a load list (appdata\load_lists\common.txt), as load_par::queue_list makes it:
// half of the files opened one by one in the order of the load, half read by the reader first; the cache dropped before
static int small_files(const char* list)
{
	std::ifstream f(list, std::ios::binary);
	std::vector<std::string> half[2];
	unsigned long long size[2] = {};
	unsigned n = 0;
	for (std::string l; std::getline(f, l);)
	{
		while (!l.empty() && l.back() == '\r')
			l.pop_back();
		std::error_code ec;
		if (l.size() < 3 || l[0] != '0')
			continue;
		const auto bytes = std::filesystem::file_size(l.substr(2), ec);
		if (ec || !bytes || bytes >= 256 * 1024)
			continue;
		size[n & 1] += bytes;
		half[n++ & 1].push_back(l.substr(2));
	}
	for (auto& h : half)
		for (auto& p : h)
		{
			HANDLE d = CreateFileA(p.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_FLAG_NO_BUFFERING, nullptr);
			if (d != INVALID_HANDLE_VALUE)
				CloseHandle(d);
		}
	auto open_all = [](const std::vector<std::string>& files) {
		const double t = load_io::now_ms();
		std::vector<char> b(256 * 1024);
		for (auto& p : files)
		{
			std::ifstream i(p, std::ios::binary);
			i.read(b.data(), b.size());
		}
		return load_io::now_ms() - t;
	};
	const double cold = open_all(half[0]);

	auto j = std::make_shared<load_io::job>();
	j->files = half[1];
	std::sort(j->files.begin(), j->files.end());
	for (unsigned i = 0; i < j->files.size(); ++i)
	{
		load_io::range r;
		r.file = i;
		r.at = 0;
		r.size = 256 * 1024; // past the end of the file
		j->ranges.push_back(r);
	}
	load_io::disk_reader reader;
	const double t = load_io::now_ms();
	CHECK(!j->ranges.empty() && reader.submit(j, true));
	if (!j->ranges.empty())
		reader.wait(*j, unsigned(j->ranges.size()) - 1);
	const double read = load_io::now_ms() - t;
	CHECK(j->bytes == size[1]);
	CHECK(j->ended > 0);
	const double after = open_all(half[1]);
	printf("one by one: %u files, %.0f KB, %.0f ms\n", unsigned(half[0].size()), size[0] / 1024.0, cold);
	printf("the reader: %u files, %.0f KB, %.0f ms; then one by one %.0f ms\n", unsigned(half[1].size()), size[1] / 1024.0, read, after);
	printf(g_failed ? "%d FAILED\n" : "small files: ok\n", g_failed);
	return g_failed != 0;
}

int main(int argc, char** argv)
{
	const std::string what = argc > 1 ? argv[1] : "";
	if (what == "list" && argc > 4)
		return make_list(argv[2], argv[3], argv[4]);
	if (what == "sched")
		return test_sched();
	if (what == "stress")
		return stress(argc > 2 ? atof(argv[2]) : 20);
	if (what == "disk" && argc > 5)
		return disk(argv[2], argv[3], atoi(argv[4]), atoi(argv[5]));
	if (what == "reads" && argc > 5)
		return reads(argv[2], argv[3], atoi(argv[4]), atoi(argv[5]), argc > 6 ? atof(argv[6]) : 12);
	if (what == "sounds")
		return sounds(argc > 2 ? argv[2] : nullptr);
	if (what == "models")
		return models(argc > 2 ? argv[2] : nullptr);
	if (what == "shaders" && argc > 2)
		return shaders(argv[2]);
	if (what == "small" && argc > 2)
		return small_files(argv[2]);
	printf("bench list|sched|stress|disk|reads|sounds|models|shaders|small\n");
	return 2;
}
