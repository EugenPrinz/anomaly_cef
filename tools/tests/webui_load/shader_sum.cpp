// bench shaders: the sums of the shader sources with and without load_shader_memo. ShaderSourceCRC.cpp of the engine as
// it is (without its precompiled header), over a file system of a few lines
#include <map>
#include <string>
#include <vector>
#include <cstdarg>
typedef char string4096[4096];
typedef char string_path[520];
#define XRCORE_API
#define xr_strlwr _strlwr
template <size_t N> void xr_strcpy(char (&d)[N], const char* s) { strncpy_s(d, N, s, _TRUNCATE); }
static void strconcat(int size, char* d, const char* a, const char* b) { _snprintf_s(d, size, _TRUNCATE, "%s%s", a, b); }

static unsigned g_opens = 0;
struct IReader
{
	const std::vector<unsigned char>* data;
	const void* pointer() const { return data->data(); }
	int length() const { return int(data->size()); }
};
static struct files
{
	std::map<std::string, std::vector<unsigned char>> all; // "r3\\common.h"
	IReader* r_open(const char*, const char* name)
	{
		std::string n = name;
		_strlwr_s(&n[0], n.size() + 1);
		auto it = all.find(n);
		if (it == all.end())
			return nullptr;
		++g_opens;
		return new IReader{&it->second};
	}
	void r_close(IReader*& r) { delete r; r = nullptr; }
} FS;
static unsigned g_missing = 0;
static void Msg(const char*, ...) { ++g_missing; }

static u32 crc32(const void* p, u32 len, u32 c)
{
	for (const unsigned char *s = (const unsigned char*)p, *e = s + len; s < e; ++s)
	{
		c ^= *s;
		for (int k = 0; k < 8; ++k)
			c = c & 1 ? 0xedb88320 ^ (c >> 1) : c >> 1;
	}
	return c;
}
// xr_trims.cpp
static void _Trim(char* s)
{
	char* p = s;
	while (*p && (unsigned char)*p <= ' ')
		++p;
	memmove(s, p, strlen(p) + 1);
	for (size_t n = strlen(s); n && (unsigned char)s[n - 1] <= ' ';)
		s[--n] = 0;
}
static const char* _GetItem(const char* src, int index, string_path& dst, char separator)
{
	const char* p = src;
	for (int i = 0; i < index && p; ++i)
		if ((p = strchr(p, separator)) != nullptr)
			++p;
	dst[0] = 0;
	if (p)
	{
		const char* e = strchr(p, separator);
		strncpy_s(dst, p, e ? size_t(e - p) : strlen(p));
	}
	_Trim(dst);
	return dst;
}
#include "ShaderSourceCRC.cpp"

// the game has a shader that includes itself (nothing draws with it): the sum of it never ends, in the engine too
static bool endless(const std::vector<unsigned char>& text, const char* folder, int depth = 0)
{
	bool yes = depth > 30;
	if (!yes)
		eachShaderInclude((const char*)text.data(), u32(text.size()), [&](const char* name) {
			auto it = FS.all.find(std::string(folder) + name);
			if (it == FS.all.end())
				it = FS.all.find(name);
			yes = yes || (it != FS.all.end() && endless(it->second, folder, depth + 1));
		});
	return yes;
}

int test_shaders(std::map<std::string, std::vector<unsigned char>> all)
{
	FS.all = std::move(all);
	unsigned n = 0, wrong = 0, skipped = 0, opens[2] = {};
	for (const char* folder : {"r3\\", "r2\\"})
		for (auto& f : FS.all)
		{
			if (f.first.compare(0, 3, folder) || f.first.size() < 3 || f.first.substr(f.first.size() - 2) == ".h")
				continue;
			if (endless(f.second, folder))
			{
				++skipped;
				continue;
			}
			u32 sum[2];
			unsigned missing[2];
			for (int memo = 0; memo < 2; ++memo)
			{
				g_shader_memo = memo != 0;
				g_opens = g_missing = 0;
				sum[memo] = getShaderSourceCrc32(f.second.data(), u32(f.second.size()), folder);
				opens[memo] += g_opens;
				missing[memo] = g_missing;
			}
			++n;
			wrong += sum[0] != sum[1] || missing[0] != missing[1];
		}
	// a changed file counts once the memo is forgotten, as a new load does it
	bool forgets = true;
	auto h = FS.all.find("r3\\common.h");
	if (h != FS.all.end())
	{
		const char text[] = "#include \"common.h\"\n";
		const u32 was = getShaderSourceCrc32(text, sizeof(text) - 1, "r3\\");
		h->second.push_back('x');
		shader_memo_forget();
		forgets = was != getShaderSourceCrc32(text, sizeof(text) - 1, "r3\\");
	}
	printf("shaders: %u (%u include themselves, left out), different sums: %u, included files opened: %u without the memo, %u with it; forgets: %s\n", n, skipped, wrong,
		   opens[0], opens[1], forgets ? "yes" : "NO");
	return n == 0 || wrong || !forgets;
}
