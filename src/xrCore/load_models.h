#pragma once
// [ext:webui] load_object_files: the models that a save is about to need, and what they name themselves - their
// textures and animations - go into the file cache of Windows ahead of the main thread. Nothing of the engine here
// (tools/tests/webui_load builds it on its own): the index of the files is a copy, the main thread may change its own
// one while this thread looks for a name.
#include "load_io.h"
#include <functional>
#include <unordered_set>

namespace load_io
{
struct file_place
{
	std::string			name;			// the full path in lower case
	unsigned			archive = ~0u;	// in file_index::archives; ~0 - a file of its own
	unsigned long long	at = 0;
	unsigned			packed = 0, real = 0;
};

struct file_index
{
	std::vector<std::string>	archives;
	std::vector<file_place>		files;		// sorted by the name
	std::string					meshes, textures; // the folders, with "\\" at the end

	void sort()
	{
		auto less = [](const file_place& a, const file_place& b) { return a.name < b.name; };
		if (!std::is_sorted(files.begin(), files.end(), less))
			std::sort(files.begin(), files.end(), less);
	}
	size_t from(const std::string& name) const
	{
		return size_t(std::lower_bound(files.begin(), files.end(), name,
			[](const file_place& a, const std::string& n) { return a.name < n; }) - files.begin());
	}
	const file_place* find(const std::string& name) const
	{
		const size_t i = from(name);
		return i < files.size() && files[i].name == name ? &files[i] : nullptr;
	}
};

// "a, b" -> a and b in lower case
inline void split_names(const std::string& list, std::vector<std::string>& out)
{
	for (size_t p = 0; p <= list.size();)
	{
		const size_t e = (std::min)(list.find(',', p), list.size());
		size_t a = p, b = e;
		while (a < b && (unsigned char)list[a] <= ' ')
			++a;
		while (b > a && (unsigned char)list[b - 1] <= ' ')
			--b;
		if (a < b)
		{
			std::string s = list.substr(a, b - a);
			for (char& c : s)
				c = char(tolower((unsigned char)c));
			out.push_back(std::move(s));
		}
		p = e + 1;
	}
}

// the names that a model (.ogf) holds: chunks of [id, size, bytes], the children are models inside of a chunk
inline void model_refs(const unsigned char* p, size_t n, std::vector<std::string>& textures,
					   std::vector<std::string>& motions, int depth = 0)
{
	const unsigned char* const end = p + n;
	auto text = [](const unsigned char*& s, const unsigned char* e) {
		const unsigned char* z = std::find(s, e, (unsigned char)0);
		std::string t((const char*)s, size_t(z - s));
		s = z < e ? z + 1 : e;
		return t;
	};
	while (end - p >= 8)
	{
		unsigned id, size;
		memcpy(&id, p, 4);
		memcpy(&size, p + 4, 4);
		p += 8;
		if (size > size_t(end - p))
			return;
		const unsigned char *s = p, *e = p + size;
		p = e;
		if (id == 2) // OGF_TEXTURE: the texture, the shader
			split_names(text(s, e), textures);
		else if (id == 19) // OGF_S_MOTION_REFS
			split_names(text(s, e), motions);
		else if (id == 24 && size >= 4) // OGF_S_MOTION_REFS2
		{
			unsigned count;
			memcpy(&count, s, 4);
			s += 4;
			while (count-- && s < e)
				split_names(text(s, e), motions);
		}
		else if (id == 9 && depth < 4) // OGF_CHILDREN
			while (e - s >= 8)
			{
				memcpy(&size, s + 4, 4);
				s += 8;
				if (size > size_t(e - s))
					break;
				model_refs(s, size, textures, motions, depth + 1);
				s += size;
			}
	}
}

class object_files
{
public:
	typedef std::function<void(unsigned char* to, unsigned real, const unsigned char* from, unsigned packed)> unpack_fn;
	struct counts { unsigned models = 0, motions = 0, textures = 0; unsigned long long bytes = 0; };

private:
	std::thread			m_thread;
	std::mutex			m_lock;
	bool				m_stop = false;
	std::vector<job_ptr> m_jobs;
	disk_reader*		m_reader = nullptr;
	counts				m_counts;

	bool stopped()
	{
		std::lock_guard<std::mutex> lock(m_lock);
		return m_stop;
	}

	// ahead of the other background jobs: this load needs these files, the lists only guess
	bool give(const job_ptr& j)
	{
		std::lock_guard<std::mutex> lock(m_lock);
		if (m_stop || j->ranges.empty() || !m_reader->submit(j, false, true))
			return false;
		m_jobs.push_back(j);
		return true;
	}

	static void add(const file_index& index, const file_place& f, job& j, unsigned tag)
	{
		range r;
		r.file = j.file(f.archive == ~0u ? f.name.c_str() : index.archives[f.archive].c_str());
		r.at = f.at;
		r.size = f.packed;
		r.tag = tag;
		j.ranges.push_back(r);
	}

	static std::vector<unsigned char> read(const file_index& index, const file_place& f, const unpack_fn& unpack)
	{
		std::vector<unsigned char> in(f.packed), out;
		HANDLE h = CreateFileA(f.archive == ~0u ? f.name.c_str() : index.archives[f.archive].c_str(), GENERIC_READ,
							   FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
		if (h == INVALID_HANDLE_VALUE)
			return out;
		LARGE_INTEGER at;
		at.QuadPart = LONGLONG(f.at);
		DWORD got = 0;
		const bool ok = SetFilePointerEx(h, at, nullptr, FILE_BEGIN) && ReadFile(h, in.data(), f.packed, &got, nullptr) &&
						got == f.packed;
		CloseHandle(h);
		if (!ok || f.packed == f.real)
			return ok ? in : out;
		out.resize(f.real);
		unpack(out.data(), f.real, in.data(), f.packed);
		return out;
	}

	void run(const file_index& index, const std::vector<std::string>& models, unsigned long long budget, const unpack_fn& unpack)
	{
		SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
		counts c;
		std::unordered_set<const file_place*> seen;
		std::vector<const file_place*> found;
		auto take = [&](const file_place* f) {
			if (!f || c.bytes + f->packed > budget || !seen.insert(f).second)
				return false;
			c.bytes += f->packed;
			return true;
		};
		job_ptr j = std::make_shared<job>();
		for (const std::string& m : models)
			if (const file_place* f = index.find(index.meshes + m))
				if (take(f))
				{
					add(index, *f, *j, unsigned(found.size()));
					found.push_back(f);
				}
		j->sort_by_disk();
		if (!give(j))
			return;
		std::vector<std::string> textures, motions;
		for (unsigned i = 0; i < j->ranges.size(); ++i)
		{
			m_reader->wait(*j, i);
			if (stopped())
				return;
			const std::vector<unsigned char> b = read(index, *found[j->ranges[i].tag], unpack);
			model_refs(b.data(), b.size(), textures, motions);
			++c.models;
		}

		j = std::make_shared<job>();
		auto folder = [&](const std::string& prefix) { // "actors\\x\\*.omf": all that lie below
			for (size_t i = index.from(prefix); i < index.files.size(); ++i)
			{
				const file_place& f = index.files[i];
				if (f.name.compare(0, prefix.size(), prefix))
					break;
				if (f.name.size() > 4 && !f.name.compare(f.name.size() - 4, 4, ".omf") && take(&f))
				{
					add(index, f, *j, 0);
					++c.motions;
				}
			}
		};
		for (const std::string& m : motions)
		{
			const size_t star = m.find("\\*.omf");
			if (star != std::string::npos)
			{
				folder(index.meshes + m.substr(0, star + 1));
				continue;
			}
			const file_place* f = index.find(index.meshes + m + ".omf");
			if (take(f))
			{
				add(index, *f, *j, 0);
				++c.motions;
			}
			if (m.size() >= 17 && !m.compare(m.size() - 17, 17, "stalker_animation")) // SkeletonAnimated.cpp adds them
				folder(index.meshes + "actors\\modded_stalker_animations\\");
		}
		const size_t first_texture = j->ranges.size();
		for (const std::string& t : textures)
			for (const char* end : {".dds", "_bump.dds", "_bump#.dds"})
			{
				const file_place* f = index.find(index.textures + t + end);
				if (take(f))
				{
					add(index, *f, *j, 0);
					++c.textures;
				}
			}
		j->sort_by_disk(0, first_texture);
		j->sort_by_disk(first_texture);
		give(j);
		std::lock_guard<std::mutex> lock(m_lock);
		m_counts = c;
	}

public:
	~object_files() { stop(); }

	// models: "actors\\x.ogf" in lower case. The reader must outlive stop()
	void start(disk_reader& reader, std::shared_ptr<const file_index> index, std::vector<std::string> models,
			   unsigned long long budget, unpack_fn unpack)
	{
		stop();
		m_stop = false;
		m_counts = counts();
		m_reader = &reader;
		try
		{
			m_thread = std::thread([=, models = std::move(models)] { run(*index, models, budget, unpack); });
		}
		catch (...) {}
	}

	counts done() // what it has asked the reader for; nothing until it is through with the models
	{
		std::lock_guard<std::mutex> lock(m_lock);
		return m_counts;
	}

	counts stop()
	{
		{
			std::lock_guard<std::mutex> lock(m_lock);
			m_stop = true;
			for (job_ptr& j : m_jobs)
				m_reader->cancel(*j);
			m_jobs.clear();
		}
		if (m_thread.joinable())
			m_thread.join();
		const counts c = m_counts;
		m_counts = counts();
		return c;
	}
};
} // namespace load_io
