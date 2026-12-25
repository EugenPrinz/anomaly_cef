#pragma once
// [ext:webui] the parts of a load that need nothing of the engine (tools/tests/webui_load builds them on their own):
// - disk_reader: one thread that reads the given pieces of files in the given order into the file cache of Windows.
//   A hard drive reads pieces in the order of the disk several times faster than a dozen threads that seek. It
//   touches no data of the engine: the files are opened again by the usual code afterwards, out of the cache
// - frame_schedule: when the loading screen shows its next frame (a fixed grid, 30 a second)
// - frame_stats: how even these frames were, and which step of the load was behind each long gap

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <condition_variable>
#include <cstring>
#include <deque>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace load_io
{
inline double now_ms()
{
	static const double per_ms = [] {
		LARGE_INTEGER f;
		QueryPerformanceFrequency(&f);
		return 1000.0 / double(f.QuadPart);
	}();
	LARGE_INTEGER t;
	QueryPerformanceCounter(&t);
	return double(t.QuadPart) * per_ms;
}

// a piece of a file: the whole of a loose file (at 0) or its place in an archive
struct range
{
	unsigned			file = 0;	// index in job::files
	unsigned long long	at = 0;
	unsigned			size = 0;	// 0 - nothing to read: ready at its turn
	unsigned			tag = 0;	// the caller's
};

struct job
{
	std::vector<std::string>	files;
	std::vector<range>			ranges;
	std::atomic<unsigned>		done{0};	// the ranges [0, done) are read
	std::atomic<bool>			cancelled{false};
	std::atomic<unsigned long long> bytes{0};
	double						read_ms = 0;	// written by the reader, valid when finished()
	std::atomic<double>			ended{0};		// now_ms() of the last range

	unsigned file(const char* path) // an index for the path; the callers add few files
	{
		for (size_t i = files.size(); i-- > 0;)
			if (files[i] == path)
				return unsigned(i);
		files.push_back(path);
		return unsigned(files.size() - 1);
	}
	void sort_by_disk(size_t from = 0, size_t to = size_t(-1))
	{
		to = (std::min)(to, ranges.size());
		if (from < to)
			std::sort(ranges.begin() + from, ranges.begin() + to, [](const range& a, const range& b) {
				return a.file != b.file ? a.file < b.file : a.at < b.at;
			});
	}
	bool finished() const { return done.load(std::memory_order_acquire) >= ranges.size(); }
};
typedef std::shared_ptr<job> job_ptr;

// another reader of the disk holds it (webui maps the files of CEF at the start of the game): the background jobs wait,
// the urgent ones do not (a load needs its files now)
inline std::atomic<int> g_disk_hold{0};

class disk_reader
{
	std::mutex				m_lock;
	std::condition_variable	m_work, m_done;
	std::deque<job_ptr>		m_urgent, m_background;
	bool					m_stop = false;
	const bool				m_quiet;
	std::thread				m_thread;

	void read(job& j, const range& r, std::vector<std::pair<std::string, HANDLE>>& open, std::vector<char>& buf)
	{
		if (!r.size)
			return;
		const std::string& path = j.files[r.file];
		HANDLE h = INVALID_HANDLE_VALUE;
		for (auto& o : open)
			if (o.first == path)
				h = o.second;
		if (h == INVALID_HANDLE_VALUE)
		{
			h = CreateFileA(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
							OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
			if (h == INVALID_HANDLE_VALUE)
				return; // the usual code reports it, if it needs the file at all
			if (open.size() >= 32)
			{
				CloseHandle(open.front().second);
				open.erase(open.begin());
			}
			open.emplace_back(path, h);
		}
		LARGE_INTEGER at;
		at.QuadPart = LONGLONG(r.at);
		if (!SetFilePointerEx(h, at, nullptr, FILE_BEGIN))
			return;
		for (unsigned left = r.size; left && !j.cancelled.load(std::memory_order_relaxed);)
		{
			DWORD got = 0;
			if (!ReadFile(h, buf.data(), (std::min)(left, unsigned(buf.size())), &got, nullptr) || !got)
				return;
			left -= got;
			j.bytes.fetch_add(got, std::memory_order_relaxed);
		}
	}

	void run()
	{
		if (m_quiet) // the disk serves everyone else first
			SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN);
		std::vector<std::pair<std::string, HANDLE>> open;
		std::vector<char> buf(m_quiet ? 256 * 1024 : 1024 * 1024);
		std::unique_lock<std::mutex> lock(m_lock);
		for (;;)
		{
			m_work.wait(lock, [&] { return m_stop || !m_urgent.empty() || !m_background.empty(); });
			if (m_stop)
				break;
			// one range at a time: an urgent job gets in between the ranges of a background one
			std::deque<job_ptr>& queue = m_urgent.empty() ? m_background : m_urgent;
			if (&queue == &m_background && g_disk_hold.load(std::memory_order_relaxed) > 0)
			{
				m_work.wait_for(lock, std::chrono::milliseconds(50));
				continue;
			}
			job_ptr j = queue.front();
			const unsigned i = j->done.load(std::memory_order_relaxed);
			if (j->cancelled || i >= j->ranges.size())
			{
				queue.pop_front();
				m_done.notify_all();
				continue;
			}
			lock.unlock();
			const double t = now_ms();
			read(*j, j->ranges[i], open, buf);
			const double took = now_ms() - t;
			lock.lock();
			j->read_ms += took;
			if (i + 1 == j->ranges.size() && !j->cancelled)
				j->ended = now_ms();
			j->done.store(i + 1, std::memory_order_release); // under the lock: no wakeup is lost
			m_done.notify_all();
		}
		m_done.notify_all();
		lock.unlock();
		for (auto& o : open)
			CloseHandle(o.second);
	}

public:
	explicit disk_reader(bool quiet = false) : m_quiet(quiet) {} // quiet: reads while the game is played
	~disk_reader() { stop(); }

	// j must not be changed after this. false - no thread: the caller goes the usual way
	bool submit(const job_ptr& j, bool urgent, bool first = false) // first: before the others of its kind
	{
		std::lock_guard<std::mutex> lock(m_lock);
		if (m_stop)
			return false;
		if (!m_thread.joinable())
		{
			try { m_thread = std::thread([this] { run(); }); }
			catch (...) { return false; }
		}
		std::deque<job_ptr>& queue = urgent ? m_urgent : m_background;
		queue.insert(first ? queue.begin() : queue.end(), j);
		m_work.notify_one();
		return true;
	}

	// until the range i of the job is read (or the job is cancelled, or the reader stops)
	void wait(job& j, unsigned i)
	{
		if (j.done.load(std::memory_order_acquire) > i || j.cancelled)
			return;
		std::unique_lock<std::mutex> lock(m_lock);
		m_done.wait(lock, [&] { return m_stop || j.cancelled || j.done.load(std::memory_order_relaxed) > i; });
	}

	void cancel(job& j)
	{
		std::lock_guard<std::mutex> lock(m_lock);
		j.cancelled = true;
		m_done.notify_all();
	}

	void stop()
	{
		{
			std::lock_guard<std::mutex> lock(m_lock);
			m_stop = true;
			for (auto& q : {&m_urgent, &m_background})
				for (job_ptr& j : *q)
					j->cancelled = true;
			m_work.notify_all();
			m_done.notify_all();
		}
		if (m_thread.joinable())
			m_thread.join();
	}
};

// the priority of this thread for a while: the workers of a load go below the thread that shows the frames and the
// processes of the browser, else a dozen of them take the processor and the frames come late (bench sched shows it)
struct thread_priority
{
	int was;
	explicit thread_priority(int p) : was(GetThreadPriority(GetCurrentThread())) { SetThreadPriority(GetCurrentThread(), p); }
	~thread_priority()
	{
		if (was != THREAD_PRIORITY_ERROR_RETURN)
			SetThreadPriority(GetCurrentThread(), was);
	}
	thread_priority(const thread_priority&) = delete;
	void operator=(const thread_priority&) = delete;
};

// a wait to a fraction of a millisecond (Windows 10 1803 and later; the usual timer before it)
class frame_timer
{
	HANDLE m_timer;
public:
	frame_timer()
	{
		m_timer = CreateWaitableTimerExW(nullptr, nullptr, 0x2 /*CREATE_WAITABLE_TIMER_HIGH_RESOLUTION*/, TIMER_ALL_ACCESS);
		if (!m_timer)
			m_timer = CreateWaitableTimerW(nullptr, FALSE, nullptr);
	}
	~frame_timer()
	{
		if (m_timer)
			CloseHandle(m_timer);
	}
	frame_timer(const frame_timer&) = delete;
	void operator=(const frame_timer&) = delete;

	// until the event is set (true) or the time is over (false)
	bool wait(HANDLE event, double ms)
	{
		LARGE_INTEGER due;
		due.QuadPart = -LONGLONG((std::max)(ms, 0.0) * 10000.0);
		if (!m_timer || !SetWaitableTimer(m_timer, &due, 0, nullptr, nullptr, FALSE))
			return WaitForSingleObject(event, DWORD(ms) + 1) == WAIT_OBJECT_0;
		const HANDLE h[2] = {event, m_timer};
		return WaitForMultipleObjects(2, h, FALSE, INFINITE) == WAIT_OBJECT_0;
	}
};

// n workers take the ranges of a job in its order, each one when the reader has it in the cache. work(tag) runs once
// for each range. Called on a thread that may block; in_parallel(n, fn(i)) runs fn on n threads and waits for them
template <typename Parallel, typename Work>
void process_behind(disk_reader& reader, job& j, unsigned workers, const Parallel& in_parallel, const Work& work)
{
	std::atomic<unsigned> next{0};
	in_parallel(workers, [&](unsigned) {
		thread_priority low(THREAD_PRIORITY_BELOW_NORMAL);
		for (;;)
		{
			const unsigned i = next.fetch_add(1);
			if (i >= j.ranges.size())
				return;
			reader.wait(j, i);
			work(j.ranges[i].tag);
		}
	});
}

// the frames of the loading screen on a fixed grid: next = previous + period. After a long step the missed frames are
// skipped, not caught up; a slot closer than half a period to the late frame is skipped too, so two frames never come
// one right after the other
struct frame_schedule
{
	double		period = 1000.0 / 30.0;
	double		next = 0;
	bool		started = false;
	unsigned	skipped = 0;

	void reset(double fps)
	{
		*this = frame_schedule();
		period = 1000.0 / (std::max)(fps, 1.0);
	}
	bool due(double t) const { return !started || t >= next; }
	double left(double t) const { return started ? (std::max)(0.0, next - t) : 0.0; }
	void presented(double t)
	{
		if (!started)
		{
			started = true;
			next = t + period;
			return;
		}
		if (t < next)
			return; // a frame out of turn: the grid stays
		next += period;
		if (next < t + period * 0.5)
		{
			const double n = std::ceil((t + period * 0.5 - next) / period);
			next += n * period;
			skipped += unsigned(n);
		}
	}
};

// the gaps between the frames, with the step of the load that took the most of each long one. One thread uses it
struct frame_stats
{
	struct named
	{
		char		name[80];
		unsigned	count;
		double		total, worst;
	};
	double				last = 0, longest = 0, sum = 0;
	unsigned			frames = 0, late = 0; // late: a gap over late_ms
	double				late_ms = 40, long_ms = 100;
	std::vector<named>	gaps;	// over long_ms, by the step

	char	step[80] = "", worst_step[80] = "";
	double	step_at = 0, worst_ms = 0;

	static void copy(char (&to)[80], const char* from)
	{
		strncpy_s(to, from ? from : "", _TRUNCATE);
	}
	void close_step(double t)
	{
		const double took = step[0] ? t - (std::max)(step_at, last) : 0; // the part of the step in this gap
		if (took > worst_ms)
		{
			worst_ms = took;
			copy(worst_step, step);
		}
		step_at = t;
	}
	void begin_step(const char* name, double t)
	{
		close_step(t);
		copy(step, name);
	}
	void present(double t)
	{
		close_step(t);
		if (last)
		{
			const double gap = t - last;
			++frames;
			sum += gap;
			longest = (std::max)(longest, gap);
			late += gap > late_ms;
			if (gap > long_ms)
			{
				const char* who = worst_step[0] ? worst_step : "?";
				auto it = std::find_if(gaps.begin(), gaps.end(), [&](const named& n) { return 0 == strcmp(n.name, who); });
				if (it == gaps.end())
				{
					named n = {};
					copy(n.name, who);
					it = gaps.insert(gaps.end(), n);
				}
				++it->count;
				it->total += gap;
				it->worst = (std::max)(it->worst, gap);
			}
		}
		last = t;
		worst_ms = 0;
		worst_step[0] = 0;
	}
	void sort_gaps()
	{
		std::sort(gaps.begin(), gaps.end(), [](const named& a, const named& b) { return a.total > b.total; });
	}
};
} // namespace load_io
