#pragma once
// [ext:webui] the parallel loading: frames of the web loading page from inside the long steps of a load (30 a second),
// the textures on threads of their own, one reader of the disk, the timing of the steps. load_par.cpp has the notes
// and the console switches; with all of them off (and with the native loading screen) a load goes as before.
#include <atomic>
#include <functional>
#include <string>
#include <vector>
#include "webui_textures.h"

namespace load_par
{
enum part : unsigned
{
	timing		= 1 << 0,	// load_timing: the lines "* [load] ..." of the log
	disk_order	= 1 << 1,	// load_disk_order: the textures are read by one thread in the order of the disk
	textures	= 1 << 2,	// load_textures_async: this thread shows frames while the textures load
	prefetch	= 1 << 3,	// load_slice_*: frames between the objects and the models of the prefetch,
	scripts		= 1 << 4,	// the Lua scripts,
	alife		= 1 << 5,	// the objects of a save,
	spawn		= 1 << 6,	// the objects made in the first frame,
	update		= 1 << 7,	// their first updates,
	level		= 1 << 8,	// the shaders and the geometry of the level
	read_ahead	= 1 << 9,	// load_read_ahead: the files of the last load of the level go into the cache of Windows
	big_reads	= 1 << 10,	// load_big_reads: a file of an archive is asked of the disk at once, not by page faults
	sound_list	= 1 << 11,	// load_sound_info: the lengths of the sounds out of a list, the files when they play
	collision	= 1 << 12,	// load_collision_async: the collision model is read and built while this thread shows frames
	batch		= 1 << 13,	// load_textures_batch: the textures of the objects made in a frame load together, after them
	object_files = 1 << 14,	// load_object_files: the files of the objects of the save go into the cache of Windows
	shader_memo	= 1 << 15,	// load_shader_memo: a file that many shaders include is read once
	slices		= prefetch | scripts | alife | spawn | update | level,
	frames		= slices | textures | collision,
	everything	= (1 << 16) - 1,
};

// the parts that are on, while a load runs; 0 between the loads
inline std::atomic<unsigned> g_active{0};
// the workers load the textures while the main thread draws. The main thread only
inline bool g_uploading = false;
// a texture_batch is open: the textures made meanwhile wait for its end, and how many of them there are
inline std::atomic<bool> g_batch{false};
inline std::atomic<unsigned> g_batch_textures{0};

enum timer { t_file, t_texture, t_model, t_script, t_spawn, t_count };

double	now();						// ms
bool	pulse_now(bool force);		// true - a frame was shown
void	step_now(const char* what, const char* name);
void	add_time(timer t, double ms);
bool	main_thread();
bool	batch_begin();
void	batch_end();
bool	page_shown();				// a web loading page takes the frames of this load

// between two pieces of work of the main thread, never inside a frame of the render: a frame of the loading page if
// it is due. On another thread - nothing
inline void pulse(part p)
{
	if (g_active & p)
		pulse_now(false);
}
// the name of what the main thread does from now on: a long gap between the frames gets it in the log
inline void step(const char* what, const char* name = nullptr)
{
	if (g_active)
		step_now(what, name);
}

// fn on a thread of its own while this one shows the frames of the loading page; without the page or the part - as usual.
// The main thread waits: fn may use what only this step of the load touches
void behind(part p, const char* what, const std::function<void()>& fn);

// the models of the objects that come online in this load ("actors\\x.ogf"): they, their textures and animations
void read_models(std::vector<std::string> models);

// the textures made while it lives load at its end, all together (DeferredUpload). Whoever draws with one of them earlier
// loads it by the bind. The main thread only
class texture_batch
{
	bool m_on;
public:
	texture_batch() : m_on((g_active & batch) && !g_batch && batch_begin()) {}
	~texture_batch()
	{
		if (m_on)
			batch_end();
	}
	texture_batch(const texture_batch&) = delete;
	void operator=(const texture_batch&) = delete;
};

// the time of a piece of work, for the lines of the log (the outermost one of a kind counts)
class scope
{
	static int& depth(timer t)
	{
		static thread_local int d[t_count] = {};
		return d[t];
	}
	timer	m_t;
	bool	m_on;
	double	m_from;
public:
	explicit scope(timer t) : m_t(t), m_on((g_active & timing) != 0), m_from(0)
	{
		if (m_on && 0 == depth(t)++)
			m_from = now();
	}
	~scope()
	{
		if (m_on && 0 == --depth(m_t))
			add_time(m_t, now() - m_from);
	}
	scope(const scope&) = delete;
	void operator=(const scope&) = delete;
};

// x_ray.cpp
void	register_commands();
void	begin();					// the first LoadBegin
void	stage(int n);				// LoadStage; -1 - the loader is done
void	level_known(const char* folder);
bool	skip_draw();				// a frame of a stage out of turn: the page has its next one in a moment
void	presented();
void	frame_begin();				// each frame after the loader until the loading screen goes
double	frame_left();				// ms until the next frame is due
int		fps();						// load_fps
} // namespace load_par

namespace load_io { class disk_reader; }
namespace load_par { load_io::disk_reader& reader(); }
