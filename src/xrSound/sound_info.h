#pragma once
// [ext:webui] load_sound_info: what CSoundRender_Source needs to know of a sound before it plays (its length, the
// channels, the distances of its comment), kept in appdata\sound_info.bin. The engine opens each ogg whole for that, and
// an NPC makes all of its phrases when it spawns: 2123 files for one load of the Agroprom. With the list a file is
// opened when it plays. An entry holds as long as the file system tells the same size, checksum and time of the file.
// Nothing of the engine here: tools\tests\webui_load tests it on its own.
#include <atomic>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace sound_info
{
// CLocatorAPI::file: size_real, crc (the archives have it), modif (the loose files have it)
struct stamp
{
	unsigned size, crc, modif;
	bool operator==(const stamp& o) const { return size == o.size && crc == o.crc && modif == o.modif; }
};

enum comment : unsigned { comment_ok, comment_missing, comment_invalid };

struct data
{
	unsigned	bytes;		// of the unpacked sound
	unsigned	channels;
	unsigned	comment;
	unsigned	game_type;
	float		volume, min_dist, max_dist, max_ai_dist;

	bool valid() const // what LoadWave accepts; false for a NaN too
	{
		return channels >= 1 && channels <= 255 && comment <= comment_invalid && max_dist >= 0.1f && max_ai_dist >= 0.1f;
	}
};

class store
{
	struct entry { stamp file; data info; };
	static const unsigned magic = 0x49444e53, version = 1; // "SNDI"

	std::mutex								m_lock;
	std::unordered_map<std::string, entry>	m_all;
	std::string								m_path;
	std::vector<std::string>				m_used;
	bool									m_changed = false;

	static unsigned long long checksum(const char* p, size_t n)
	{
		unsigned long long h = 14695981039346656037ull;
		for (size_t i = 0; i < n; ++i)
			h = (h ^ (unsigned char)p[i]) * 1099511628211ull;
		return h;
	}

	bool read(const std::vector<char>& b)
	{
		unsigned head[3];
		unsigned long long sum;
		const size_t from = sizeof(head) + sizeof(sum);
		if (b.size() < from)
			return false;
		memcpy(head, b.data(), sizeof(head));
		memcpy(&sum, b.data() + sizeof(head), sizeof(sum));
		if (head[0] != magic || head[1] != version || sum != checksum(b.data() + from, b.size() - from))
			return false;
		size_t p = from;
		for (unsigned i = 0; i < head[2]; ++i)
		{
			unsigned short n;
			entry e;
			if (b.size() - p < sizeof(n))
				return false;
			memcpy(&n, &b[p], sizeof(n));
			p += sizeof(n);
			if (b.size() - p < n + sizeof(e))
				return false;
			std::string name(b.data() + p, n);
			memcpy(&e, b.data() + p + n, sizeof(e));
			p += n + sizeof(e);
			if (e.info.valid())
				m_all[std::move(name)] = e;
		}
		return p == b.size();
	}

public:
	std::atomic<unsigned> known{0}, opened{0}; // for the log of a load

	// once; a file that is missing, damaged or of another version is an empty list
	void open(const char* path)
	{
		std::lock_guard<std::mutex> lock(m_lock);
		if (!m_path.empty())
			return;
		m_path = path;
		FILE* f = nullptr;
		if (fopen_s(&f, path, "rb") || !f)
			return;
		std::vector<char> b;
		fseek(f, 0, SEEK_END);
		const long size = ftell(f);
		if (size > 0 && size < 64 * 1024 * 1024)
		{
			b.resize(size_t(size));
			fseek(f, 0, SEEK_SET);
			if (fread(b.data(), 1, b.size(), f) != b.size())
				b.clear();
		}
		fclose(f);
		if (!read(b))
			m_all.clear();
	}

	// use: a sound is made of it, its file is not opened yet (see used)
	bool find(const char* name, const stamp& file, data& to, bool use = false)
	{
		std::lock_guard<std::mutex> lock(m_lock);
		auto it = m_all.find(name);
		if (it == m_all.end() || !(it->second.file == file))
			return false;
		to = it->second.info;
		if (use)
		{
			++known;
			m_used.push_back(it->first);
		}
		return true;
	}

	// the sounds made without their files since the last call
	std::vector<std::string> used()
	{
		std::lock_guard<std::mutex> lock(m_lock);
		std::vector<std::string> out;
		out.swap(m_used);
		return out;
	}

	void put(const char* name, const stamp& file, const data& info)
	{
		const size_t n = strlen(name);
		if (!info.valid() || n > 0xffff)
			return;
		std::lock_guard<std::mutex> lock(m_lock);
		m_all[name] = {file, info};
		m_changed = true;
	}

	// into a new file that takes the place of the old one: a crash leaves one of the two whole
	void save()
	{
		std::lock_guard<std::mutex> lock(m_lock);
		if (!m_changed || m_path.empty())
			return;
		m_changed = false; // once per change, even if the disk is full
		std::vector<char> b;
		auto add = [&](const void* p, size_t n) { b.insert(b.end(), (const char*)p, (const char*)p + n); };
		for (auto& x : m_all)
		{
			const unsigned short n = (unsigned short)x.first.size();
			add(&n, sizeof(n));
			add(x.first.data(), n);
			add(&x.second, sizeof(x.second));
		}
		const unsigned head[3] = {magic, version, unsigned(m_all.size())};
		const unsigned long long sum = checksum(b.data(), b.size());
		const std::string temp = m_path + ".tmp";
		FILE* f = nullptr;
		if (fopen_s(&f, temp.c_str(), "wb") || !f)
			return;
		bool ok = fwrite(head, sizeof(head), 1, f) == 1 && fwrite(&sum, sizeof(sum), 1, f) == 1 &&
			(b.empty() || fwrite(b.data(), b.size(), 1, f) == 1);
		ok = fclose(f) == 0 && ok;
		if (!ok || !MoveFileExA(temp.c_str(), m_path.c_str(), MOVEFILE_REPLACE_EXISTING))
			remove(temp.c_str());
	}

	size_t size()
	{
		std::lock_guard<std::mutex> lock(m_lock);
		return m_all.size();
	}
};

inline store				g_store;		// load_par.cpp opens it and saves it after a load, the sound at its end
inline std::atomic<bool>	g_on{false};	// load_sound_info, from the first load on
} // namespace sound_info
