// [ext:webui] The parallel loading (load_par.h). What goes where, and why:
// - Lua, A-Life, the objects, the physics and the shared caches of the ini files and strings stay on the main thread:
//   nothing proves them safe elsewhere. Their loops ask for a frame between two items (pulse)
// - a frame of a load draws the loading screen only. It is made on the main thread: A-Life brings objects online from
//   the second thread of the engine too (Device.seqParallel, while the main thread renders), a frame from there would
//   use the D3D context and RCache under the hands of the render
// - other threads read files (load_io::disk_reader: bytes into the cache of Windows, nothing of the engine) and make
//   the textures, as DeferredUpload always did
// The measurements behind it: docs\webui\notes\2026-12-18_loading.md, tools\tests\webui_load.
#include "stdafx.h"
#include "../xrCore/load_io.h"
#include "../xrCore/load_models.h"
#include "../xrCore/fs_open_hook.h"
#include "../xrCore/rt_compressor.h"
#include "../xrCore/ShaderSourceCRC.h"
#include "../xrSound/sound_info.h"
#include "load_par.h"
#include "igame_level.h"
#include "x_ray.h"
#include "xr_ioconsole.h"
#include "xr_ioc_cmd.h"
#include <direct.h>
#include <map>
#include <memory>
#include <set>
#include <unordered_set>

extern ENGINE_API BOOL g_bRendering;
extern ENGINE_API BOOL g_appLoaded;

namespace load_par
{
namespace
{
	Flags32		g_parts = {everything}; // on by default since 2026-12-24 (load_parallel 0: the old way)
	int			g_fps = 30;
	DWORD		g_main = 0;
	bool		g_in_pulse = false;
	unsigned	g_presents = 0;
	load_io::frame_schedule	g_sched;
	load_io::frame_stats	g_stats;

	double		g_begin = 0, g_stage_at = 0;
	double		g_ready = 0;		// the third frame after the loader is drawn: from here on the screen only waits for the key
	int			g_stage = 0;
	double		g_stage_gap = 0;	// the longest gap of the stage

	struct counters
	{
		std::atomic<unsigned long long>	us[t_count][2] = {};	// [the main thread, the others]
		std::atomic<unsigned>			n[t_count][2] = {};
		std::atomic<unsigned long long>	bytes{0};
	} g_count;
	struct snapshot
	{
		double		ms[t_count][2];
		unsigned	n[t_count][2];
		double		mb;
	} g_before;

	snapshot take()
	{
		snapshot s;
		for (int t = 0; t < t_count; ++t)
			for (int k = 0; k < 2; ++k)
			{
				s.ms[t][k] = double(g_count.us[t][k].load()) / 1000.0;
				s.n[t][k] = g_count.n[t][k].load();
			}
		s.mb = double(g_count.bytes.load()) / 1048576.0;
		return s;
	}

	// what the counters say since the last call
	void print_counters(const char* title, double wall)
	{
		const snapshot s = take();
		auto ms = [&](timer t, int k) { return s.ms[t][k] - g_before.ms[t][k]; };
		auto n = [&](timer t, int k) { return s.n[t][k] - g_before.n[t][k]; };
		Msg("* [load] %s: %.0f ms, no frame for %.0f ms at most; main thread: files %u in %.0f ms, models %u in %.0f ms, "
			"textures %u in %.0f ms, scripts %u in %.0f ms, objects %u in %.0f ms; other threads: files %u in %.0f ms, "
			"textures %u in %.0f ms; %.0f MB opened", title, wall, g_stage_gap, n(t_file, 0), ms(t_file, 0), n(t_model, 0),
			ms(t_model, 0), n(t_texture, 0), ms(t_texture, 0), n(t_script, 0), ms(t_script, 0), n(t_spawn, 0),
			ms(t_spawn, 0), n(t_file, 1), ms(t_file, 1), n(t_texture, 1), ms(t_texture, 1), s.mb - g_before.mb);
		g_before = s;
		g_stage_gap = 0;
	}

	// ---------------------------------------------------------------- the frames after the loader

	int			g_frame = 0;
	double		g_frame_at = 0, g_update_end = 0;

	// the last of the updates of a frame: what follows is the render
	struct update_end_mark : public pureFrame
	{
		void _BCL OnFrame() override
		{
			if (!g_active)
				return;
			g_update_end = now();
			step_now("the render of a frame", nullptr);
		}
	} g_update_end_mark;

	// ---------------------------------------------------------------- the reader of the disk and the files to read ahead

	std::unique_ptr<load_io::disk_reader>	g_reader;
	std::unique_ptr<load_io::disk_reader>	g_after;		// what reads after the load: the sounds
	load_io::object_files					g_objects;		// goes before g_reader, it uses it
	std::vector<load_io::job_ptr>			g_ahead;		// the background jobs of this load
	load_io::job_ptr						g_ahead_small;	// of any level: a wrong guess of the level leaves it
	std::vector<load_io::job_ptr>			g_small;		// the small files of the lists
	unsigned long long						g_ahead_bytes = 0;

	struct known_file
	{
		int			unused;	// the loads (the first ones after the start of the game) that did not open it
		std::string	name;
	};
	std::mutex								g_record_lock;
	std::unordered_set<std::string>			g_record_seen;
	std::vector<std::string>				g_record;		// the files of the phase in the order of their opening
	std::string								g_key;			// the phase: "common" until the level is known, then the level
	std::string								g_guess;		// the level read ahead before it is known: the last one
	std::set<std::string>					g_known_keys;	// the phases recorded since the start of the game

	std::string list_path(const std::string& key)
	{
		string_path dir;
		FS.update_path(dir, "$app_data_root$", "load_lists\\");
		_mkdir(dir);
		return std::string(dir) + key + ".txt";
	}

	std::vector<known_file> read_list(const std::string& key)
	{
		std::vector<known_file> out;
		FILE* f = nullptr;
		if (fopen_s(&f, list_path(key).c_str(), "rb") || !f)
			return out;
		char line[600];
		while (fgets(line, sizeof(line), f) && out.size() < 20000)
		{
			line[strcspn(line, "\r\n")] = 0;
			if (line[0] >= '0' && line[0] <= '9' && line[1] == '\t' && line[2])
				out.push_back({line[0] - '0', line + 2});
		}
		fclose(f);
		return out;
	}

	void write_list(const std::string& key, const std::vector<known_file>& files)
	{
		FILE* f = nullptr;
		if (fopen_s(&f, list_path(key).c_str(), "wb") || !f)
			return;
		for (const known_file& k : files)
			fprintf(f, "%d\t%s\n", k.unused, k.name.c_str());
		fclose(f);
	}

	// the end of a phase: its files first, in their order, then the ones of the earlier loads (NPCs differ from load to
	// load) until they went unused three times
	void save_record()
	{
		std::vector<std::string> now_files;
		{
			std::lock_guard<std::mutex> lock(g_record_lock);
			now_files.swap(g_record);
			g_record_seen.clear();
		}
		if (g_key.empty() || now_files.empty())
			return;
		const bool first = g_known_keys.empty() || (g_known_keys.size() == 1 && g_known_keys.count("common"));
		g_known_keys.insert(g_key);
		std::unordered_set<std::string> used(now_files.begin(), now_files.end());
		std::vector<known_file> out;
		for (std::string& n : now_files)
			out.push_back({0, std::move(n)});
		for (known_file& k : read_list(g_key))
			if (!used.count(k.name) && k.unused + int(first) < 3) // a later load finds much of it in memory
				out.push_back({k.unused + int(first), std::move(k.name)});
		write_list(g_key, out);
	}

	void opened(const char* name, unsigned, unsigned, unsigned size, long long ticks)
	{
		static const double per_ms = [] { LARGE_INTEGER f; QueryPerformanceFrequency(&f); return 1000.0 / double(f.QuadPart); }();
		if (g_active & timing)
		{
			add_time(t_file, double(ticks) * per_ms);
			g_count.bytes.fetch_add(size, std::memory_order_relaxed);
		}
		if ((g_active & read_ahead) && size < 512u * 1024 * 1024 && !strstr(name, "\\appdata\\"))
		{
			std::lock_guard<std::mutex> lock(g_record_lock);
			if (g_record_seen.insert(name).second)
				g_record.push_back(name);
		}
	}

	// where the bytes of a file are; a loose file is given once
	void place(const CLocatorAPI::file& d, load_io::job& j, std::map<unsigned, unsigned>& archives, load_io::range& r)
	{
		r.size = d.vfs == 0xffffffff ? d.size_real : d.size_compressed;
		r.at = d.vfs == 0xffffffff ? 0 : d.ptr;
		if (d.vfs == 0xffffffff)
		{
			j.files.push_back(d.name);
			r.file = unsigned(j.files.size() - 1);
			return;
		}
		auto a = archives.find(d.vfs);
		if (a == archives.end())
		{
			j.files.push_back(*FS.m_archives[d.vfs].path);
			a = archives.emplace(d.vfs, unsigned(j.files.size() - 1)).first;
		}
		r.file = a->second;
	}

	// the files of the list into the cache, in the order they were needed in, and in the order of the disk within each
	// 300 MB of it. Bytes only: the engine opens the files later as it always does.
	// The small loose files (scripts, ini files) go first, before the textures: the main thread opens them one by one
	// and waits for each, there are over a thousand of them and 12 MB in all
	void queue_list(const std::string& key)
	{
		const std::vector<known_file> files = read_list(key);
		if (files.empty())
			return;
		MEMORYSTATUSEX m = {sizeof(m)};
		GlobalMemoryStatusEx(&m);
		// half of the free memory for all the lists of a load: Windows would drop the first files for the last ones
		const unsigned long long budget = m.ullAvailPhys / 2 > g_ahead_bytes ? m.ullAvailPhys / 2 - g_ahead_bytes : 0;
		std::map<unsigned, unsigned> archives; // the archive -> its place in job::files
		load_io::job_ptr j = std::make_shared<load_io::job>(), loose = std::make_shared<load_io::job>();
		unsigned long long total = 0, window = 0;
		size_t from = 0;
		for (const known_file& k : files)
		{
			const CLocatorAPI::file* d = FS.exist(k.name.c_str());
			if (!d)
				continue;
			sound_info::data known; // the load opens no sound that is in the list
			if (sound_info::g_on && sound_info::g_store.find(d->name, {d->size_real, d->crc, d->modif}, known))
				continue;
			load_io::range r;
			r.size = d->vfs == 0xffffffff ? d->size_real : d->size_compressed;
			if (total + r.size > budget)
				break;
			total += r.size;
			if (d->vfs == 0xffffffff && r.size < 256 * 1024)
			{
				loose->files.push_back(d->name);
				r.file = unsigned(loose->files.size() - 1);
				loose->ranges.push_back(r);
				continue;
			}
			place(*d, *j, archives, r);
			j->ranges.push_back(r);
			window += r.size;
			if (window > 300ull * 1024 * 1024)
			{
				j->sort_by_disk(from);
				from = j->ranges.size();
				window = 0;
			}
		}
		j->sort_by_disk(from);
		if (!loose->ranges.empty())
		{
			std::sort(loose->files.begin(), loose->files.end()); // by the folders; each range is a whole file
			for (load_io::range& r : loose->ranges)
				r.size = 256 * 1024; // to the end of the file, whichever it is now
			if (reader().submit(loose, true))
				g_small.push_back(loose);
		}
		if (j->ranges.empty() || !reader().submit(j, false))
			return;
		g_ahead.push_back(j);
		g_ahead_bytes += total;
		Msg("* [load] read ahead [%s]: %u files, %.0f MB", key.c_str(), unsigned(j->ranges.size()), double(total) / 1048576.0);
	}

	// load_object_files: the small files that a load opens one by one, the scripts and the ini files of the smart terrains.
	// The ones of the list of the last load are read with it
	void queue_small_files()
	{
		std::unordered_set<std::string> listed;
		if (g_active & read_ahead)
			for (known_file& k : read_list("common"))
				listed.insert(std::move(k.name));
		load_io::job_ptr j = std::make_shared<load_io::job>();
		std::map<unsigned, unsigned> archives;
		auto folder = [&](LPCSTR path, LPCSTR sub, LPCSTR ext) {
			string_path dir;
			FS.update_path(dir, path, sub);
			xr_strlwr(dir);
			FS.each_file(dir, [&](const CLocatorAPI::file& f) {
				LPCSTR e = strrchr(f.name, '.');
				if (!e || strcmp(e, ext) || listed.count(f.name))
					return;
				load_io::range r;
				place(f, *j, archives, r);
				j->ranges.push_back(r);
			});
		};
		folder("$game_scripts$", "", ".script");
		folder("$game_config$", "scripts\\", ".ltx");
		j->sort_by_disk();
		if (!j->ranges.empty() && reader().submit(j, false))
			g_ahead_small = j;
	}

	// load_sound_info: a load opens no sounds, so it leaves none of them in the cache, and the first phrase of an NPC
	// would wait for the disk in the middle of the game. They are read here, after the load, behind everyone else
	void read_sounds()
	{
		MEMORYSTATUSEX m = {sizeof(m)};
		GlobalMemoryStatusEx(&m);
		unsigned long long left = m.ullAvailPhys / 4;
		load_io::job_ptr j = std::make_shared<load_io::job>();
		std::map<unsigned, unsigned> archives;
		for (const std::string& name : sound_info::g_store.used())
		{
			const CLocatorAPI::file* d = FS.exist(name.c_str());
			load_io::range r;
			if (!d || d->size_compressed > left)
				continue;
			place(*d, *j, archives, r);
			left -= r.size;
			j->ranges.push_back(r);
		}
		if (j->ranges.empty())
			return;
		j->sort_by_disk();
		g_after = std::make_unique<load_io::disk_reader>(true);
		g_after->submit(j, false);
	}

	void cancel_ahead()
	{
		for (load_io::job_ptr& j : g_ahead)
			reader().cancel(*j);
	}

	void finish()
	{
		const double t = now();
		g_fs_opened = nullptr;
		if (g_active & timing)
		{
			g_stats.sort_gaps();
			if (g_ready > g_begin)
				Msg("* [load] the level is ready after %.0f ms (the total below has the wait for the key too)", g_ready - g_begin);
			Msg("* [load] done: %.0f ms, %u frames, %.1f ms apart on average, later than 40 ms: %.1f%%, the longest gap %.0f ms",
				t - g_begin, g_stats.frames, g_stats.frames ? g_stats.sum / g_stats.frames : 0.0,
				g_stats.frames ? 100.0 * g_stats.late / g_stats.frames : 0.0, g_stats.longest);
			for (size_t i = 0; i < g_stats.gaps.size() && i < 25; ++i)
				Msg("* [load] gaps over 100 ms: %4u, %6.0f ms together, %6.0f ms the longest: %s", g_stats.gaps[i].count,
					g_stats.gaps[i].total, g_stats.gaps[i].worst, g_stats.gaps[i].name);
		}
		if (g_active & read_ahead)
		{
			cancel_ahead();
			const std::string level = g_key;
			save_record();
			if (level != "common")
				write_list("last_level", {{0, level}});
		}
		if (sound_info::g_on)
		{
			sound_info::g_store.save();
			read_sounds();
			if (g_active & timing)
				Msg("* [load] sounds: %u out of the list, %u opened to add them, the list has %u", sound_info::g_store.known.load(),
					sound_info::g_store.opened.load(), u32(sound_info::g_store.size()));
		}
		if (g_active & object_files)
		{
			const load_io::object_files::counts c = g_objects.stop();
			Msg("* [load] files of the objects: %u models, %u animations, %u textures, %.0f MB", c.models, c.motions, c.textures,
				double(c.bytes) / 1048576.0);
			if (g_ahead_small)
				reader().cancel(*g_ahead_small);
			g_ahead_small.reset();
		}
		for (load_io::job_ptr& j : g_small)
		{
			reader().cancel(*j);
			if (j->ended > 0)
				Msg("* [load] small files: %u, %.0f KB in %.0f ms, ready %.0f ms after the start", u32(j->ranges.size()),
					double(j->bytes) / 1024.0, j->read_ms, j->ended - g_begin);
			else
				Msg("* [load] small files: %u of %u were ready", u32(j->done), u32(j->ranges.size()));
		}
		for (load_io::job_ptr& j : g_ahead)
			if (j->ended > 0)
				Msg("* [load] read ahead: %u files, ready %.0f ms after the start", u32(j->ranges.size()), j->ended - g_begin);
			else
				Msg("* [load] read ahead: %u of %u files were ready", u32(j->done), u32(j->ranges.size()));
		g_shader_memo = false;
		shader_memo_forget();
		g_fs_big_reads = false;
		g_active = 0;
		g_reader.reset(); // stops its thread
		g_ahead.clear();
		g_small.clear();
	}

	// load_parallel 1|0: every part of it at once (the parts are saved, this is not)
	class CCC_LoadParallel : public IConsole_Command
	{
	public:
		CCC_LoadParallel(LPCSTR n) : IConsole_Command(n) {}
		void Execute(LPCSTR args) override
		{
			if (EQ(args, "1") || EQ(args, "on"))
				g_parts.assign(everything);
			else if (EQ(args, "0") || EQ(args, "off"))
				g_parts.assign(timing);
			else
				InvalidSyntax();
		}
		void Status(TStatus& s) override { xr_strcpy(s, g_parts.get() == everything ? "on" : (g_parts.get() & ~timing) ? "parts" : "off"); }
		void Info(TInfo& i) override { xr_strcpy(i, "'on/off' or '1/0': all load_* parts at once, from the next load on"); }
		void Save(IWriter*) override {}
	};
} // namespace

double now() { return load_io::now_ms(); }
bool main_thread() { return GetCurrentThreadId() == g_main; }
bool page_shown() { return g_webui_load_active && g_webui_load_pulse && g_webui_load_active(); }
double frame_left() { return g_sched.left(now()); }

load_io::disk_reader& reader()
{
	if (!g_reader)
		g_reader = std::make_unique<load_io::disk_reader>();
	return *g_reader;
}

void add_time(timer t, double ms)
{
	const int k = main_thread() ? 0 : 1;
	g_count.us[t][k].fetch_add((unsigned long long)(ms * 1000.0), std::memory_order_relaxed);
	g_count.n[t][k].fetch_add(1, std::memory_order_relaxed);
}

void step_now(const char* what, const char* name)
{
	if (!main_thread())
		return;
	char text[80];
	_snprintf_s(text, _TRUNCATE, name ? "%s %s" : "%s", what, name);
	g_stats.begin_step(text, now());
}

bool pulse_now(bool force)
{
	// g_bRendering: a script or a model that loads inside of the render, its frame goes on
	if (!main_thread() || g_in_pulse || g_bRendering || (!force && !g_sched.due(now())) || !page_shown())
		return false;
	char was[80];
	load_io::frame_stats::copy(was, g_stats.step);
	const unsigned before = g_presents;
	g_in_pulse = true;
	g_stats.begin_step("a frame of the loading page", now());
	g_webui_load_pulse();
	g_in_pulse = false;
	const double t = now();
	if (g_presents == before)
	{
		g_sched.started = true;
		g_sched.next = t + 250; // nothing to show it with (a lost device waits in Begin): not again at the next item
	}
	g_stats.begin_step(was, t);
	return g_presents != before;
}

bool skip_draw()
{
	return (g_active & frames) && !g_in_pulse && main_thread() && page_shown() && !g_sched.due(now());
}

void presented()
{
	if (!g_active || !main_thread())
		return;
	++g_presents;
	const double t = now();
	if (g_stats.last)
		g_stage_gap = _max(g_stage_gap, t - g_stats.last);
	g_sched.presented(t);
	g_stats.present(t);
}

void begin()
{
	if (g_active)
		finish();
	g_main = GetCurrentThreadId();
	g_active = g_parts.get();
	sound_info::g_on = (g_active & sound_list) != 0; // stays on after the load: NPCs come later too
	g_fs_big_reads = (g_active & big_reads) != 0;
	g_after.reset(); // the load needs the disk
	if (!g_active)
		return;
	if (sound_info::g_on)
	{
		string_path path;
		FS.update_path(path, "$app_data_root$", "sound_info.bin");
		sound_info::g_store.open(path);
		sound_info::g_store.known = sound_info::g_store.opened = 0;
		sound_info::g_store.used();
	}
	g_begin = g_stage_at = now();
	g_stage = g_frame = 0;
	g_stage_gap = g_frame_at = g_update_end = 0;
	g_sched.reset(g_fps);
	g_stats = load_io::frame_stats();
	g_before = take();
	static bool once = false;
	if (!once)
	{
		once = true;
		Device.seqFrame.Add(&g_update_end_mark, REG_PRIORITY_LOW - 0x1000000);
	}
	// the window handles no messages during a long step: after 5 s Windows would show a frozen copy of it instead
	if (g_active & frames)
		DisableProcessWindowsGhosting();
	if (g_active & (timing | read_ahead))
		g_fs_opened = &opened;
	step_now("the start of the load", nullptr);
	g_shader_memo = (g_active & shader_memo) != 0;
	if (g_active & object_files)
		queue_small_files();
	if (g_active & read_ahead)
	{
		g_ahead_bytes = 0;
		{
			std::lock_guard<std::mutex> lock(g_record_lock);
			g_record.clear();
			g_record_seen.clear();
		}
		g_key = "common";
		if (!g_known_keys.count(g_key))
			queue_list(g_key);
		// the level is known late. The first load of a session is most likely the level of the last one; later the last
		// level is the one that is left, or it is in the cache already
		const std::vector<known_file> last = g_known_keys.empty() ? read_list("last_level") : std::vector<known_file>();
		g_guess = last.empty() ? std::string() : last.front().name;
		if (!g_guess.empty())
			queue_list(g_guess);
	}
}

void behind(part p, const char* what, const std::function<void()>& fn)
{
	step_now(what, nullptr);
	HANDLE ready = (g_active & p) && main_thread() && page_shown() ? CreateEventA(nullptr, TRUE, FALSE, nullptr) : nullptr;
	std::thread worker;
	if (ready)
	{
		try { worker = std::thread([&] { fn(); SetEvent(ready); }); }
		catch (...) {}
	}
	if (worker.joinable())
	{
		load_io::thread_priority above(THREAD_PRIORITY_ABOVE_NORMAL);
		load_io::frame_timer timer;
		while (!timer.wait(ready, _max(frame_left(), 1.0)))
			pulse(p);
		worker.join();
	}
	else
		fn();
	if (ready)
		CloseHandle(ready);
}

bool batch_begin()
{
#ifndef STATIC_RENDERER_R4
	return false;
#endif
	// before g_appLoaded the loader keeps the textures back itself (r4_loader.cpp). Once the loading screen is gone, the
	// spawn antifreeze makes textures on its own thread. upload_in_order, the end of a batch, is of DX11 only
	if (!main_thread() || !g_appLoaded || !load_screen_renderer.b_registered)
		return false;
	g_batch_textures = 0;
	g_batch = true;
	Device.m_pRender->DeferredLoad(TRUE);
	return true;
}

void batch_end()
{
	g_batch = false;
	Device.m_pRender->DeferredLoad(FALSE); // first: what is made from now on loads at once
	if (g_batch_textures)
		Device.m_pRender->ResourcesDeferredUpload();
}

void read_models(std::vector<std::string> models)
{
	if (!(g_active & object_files) || !main_thread() || models.empty())
		return;
	auto index = std::make_shared<load_io::file_index>();
	for (auto& a : FS.m_archives)
		index->archives.push_back(a.path.size() ? *a.path : "");
	auto folder = [&](LPCSTR path, std::string& dir) {
		string_path d;
		FS.update_path(d, path, "");
		dir = xr_strlwr(d);
		FS.each_file(d, [&](const CLocatorAPI::file& f) {
			const bool loose = f.vfs == 0xffffffff;
			index->files.push_back({f.name, loose ? ~0u : f.vfs, loose ? 0ull : f.ptr, loose ? f.size_real : f.size_compressed,
									f.size_real});
		});
	};
	folder("$game_meshes$", index->meshes);
	folder("$game_textures$", index->textures);
	index->sort();
	MEMORYSTATUSEX m = {sizeof(m)};
	GlobalMemoryStatusEx(&m);
	g_objects.start(reader(), index, std::move(models), m.ullAvailPhys / 4,
		[](unsigned char* to, unsigned real, const unsigned char* from, unsigned packed) { rtc_decompress(to, real, from, packed); });
}

void stage(int n)
{
	if (!g_active)
		return;
	const double t = now();
	if (g_active & timing)
	{
		string64 title;
		xr_sprintf(title, g_stage ? "stage %d" : "before stage 1", g_stage);
		print_counters(title, t - g_stage_at);
	}
	g_stage = n;
	g_stage_at = t;
	string64 name;
	xr_sprintf(name, n < 0 ? "after the loader" : "stage %d", n);
	step_now(name, nullptr);
}

void level_known(const char* folder)
{
	if (!(g_active & read_ahead) || !folder)
		return;
	std::string level = folder;
	while (!level.empty() && (level.back() == '\\' || level.back() == '/'))
		level.pop_back();
	if (level.empty() || level == g_key || level.find_first_of("\\/:") != std::string::npos)
		return;
	save_record();
	g_key = level;
	if (level != g_guess)
	{
		cancel_ahead();
		queue_list(level);
	}
}

void frame_begin()
{
	if (!g_active || !g_appLoaded)
		return;
	const double t = now();
	if (g_frame && (g_active & timing) && t - g_frame_at > 100)
	{
		string128 title;
		xr_sprintf(title, "frame %d after the loader (updates %.0f ms, render %.0f ms)", g_frame, g_update_end - g_frame_at,
				   t - g_update_end);
		print_counters(title, t - g_frame_at);
	}
	if (g_frame == 3)
		g_ready = t;
	if (!load_screen_renderer.b_registered)
	{
		finish();
		return;
	}
	++g_frame;
	g_frame_at = t;
	step_now("the updates of a frame", nullptr);
}

void register_commands()
{
	CMD3(CCC_Mask, "load_timing", &g_parts, timing);
	CMD3(CCC_Mask, "load_disk_order", &g_parts, disk_order);
	CMD3(CCC_Mask, "load_textures_async", &g_parts, textures);
	CMD3(CCC_Mask, "load_slice_prefetch", &g_parts, prefetch);
	CMD3(CCC_Mask, "load_slice_scripts", &g_parts, scripts);
	CMD3(CCC_Mask, "load_slice_alife", &g_parts, alife);
	CMD3(CCC_Mask, "load_slice_spawn", &g_parts, spawn);
	CMD3(CCC_Mask, "load_slice_update", &g_parts, update);
	CMD3(CCC_Mask, "load_slice_level", &g_parts, level);
	CMD3(CCC_Mask, "load_read_ahead", &g_parts, read_ahead);
	CMD3(CCC_Mask, "load_big_reads", &g_parts, big_reads);
	CMD3(CCC_Mask, "load_sound_info", &g_parts, sound_list);
	CMD3(CCC_Mask, "load_collision_async", &g_parts, collision);
	CMD3(CCC_Mask, "load_textures_batch", &g_parts, batch);
	CMD3(CCC_Mask, "load_object_files", &g_parts, object_files);
	CMD3(CCC_Mask, "load_shader_memo", &g_parts, shader_memo);
	CMD4(CCC_Integer, "load_fps", &g_fps, 10, 60);
	CMD1(CCC_LoadParallel, "load_parallel");
}

int fps() { return g_fps; }
} // namespace load_par
