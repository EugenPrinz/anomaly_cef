#include "stdafx.h"
#include "ShaderSourceCRC.h"
#include <functional>
#include <map>
#include <mutex>
#include <string>
#include <vector>

namespace
{
void addShaderSourceCrc32(const void* sourceData, u32 sourceSize, LPCSTR shaderPath, u32& crc);

IReader* openShaderInclude(LPCSTR shaderPath, LPCSTR includeName)
{
	string_path includePath;
	strconcat(sizeof(includePath), includePath, shaderPath ? shaderPath : "", includeName);

	IReader* reader = FS.r_open("$game_shaders$", includePath);
	if (reader)
		return reader;

	return FS.r_open("$game_shaders$", includeName);
}

bool getIncludeName(LPCSTR sourceLine, string_path& includeName)
{
	string4096 line;
	xr_strcpy(line, sourceLine);
	_Trim(line);

	if (!line[0] || line[0] != '#' || !strstr(line, "#include"))
		return false;

	if (!_GetItem(line, 1, includeName, '"'))
		return false;

	xr_strlwr(includeName);
	return true;
}

// [ext:webui]
struct known_include
{
	bool						found = false;
	std::string					text;
	std::vector<std::string>	includes;
};
std::map<std::string, known_include>	g_includes; // by the name, for the folder g_includes_path
std::string								g_includes_path;
std::mutex								g_includes_lock;

void eachShaderInclude(const char* sourceData, u32 sourceSize, const std::function<void(LPCSTR)>& fn);

// the same bytes in the same order as without the memo
void addKnownIncludeCrc32(LPCSTR shaderPath, LPCSTR includeName, u32& crc)
{
	auto it = g_includes.find(includeName);
	if (it == g_includes.end())
	{
		known_include k;
		if (IReader* reader = openShaderInclude(shaderPath, includeName))
		{
			k.found = true;
			k.text.assign(static_cast<const char*>(reader->pointer()), reader->length());
			FS.r_close(reader);
			eachShaderInclude(k.text.data(), u32(k.text.size()), [&](LPCSTR name) { k.includes.push_back(name); });
		}
		it = g_includes.emplace(includeName, std::move(k)).first;
	}
	const known_include& k = it->second; // stays where it is when the map grows
	if (!k.found)
	{
		Msg("! Shader source CRC: can't find include '%s', skipping it for cache validation", includeName);
		return;
	}
	crc = crc32(k.text.data(), u32(k.text.size()), crc);
	for (const std::string& name : k.includes)
		addKnownIncludeCrc32(shaderPath, name.c_str(), crc);
}

void addIncludedShaderCrc32(LPCSTR shaderPath, LPCSTR includeName, u32& crc)
{
	if (g_shader_memo) // [ext:webui]
	{
		std::lock_guard<std::mutex> lock(g_includes_lock);
		if (g_includes_path != (shaderPath ? shaderPath : ""))
		{
			g_includes.clear();
			g_includes_path = shaderPath ? shaderPath : "";
		}
		addKnownIncludeCrc32(shaderPath, includeName, crc);
		return;
	}

    IReader* includeReader = openShaderInclude(shaderPath, includeName);
    if (!includeReader)
    {
        Msg("! Shader source CRC: can't find include '%s', skipping it for cache validation", includeName);
        return;
    }

    addShaderSourceCrc32(includeReader->pointer(), includeReader->length(), shaderPath, crc);
    FS.r_close(includeReader);
}

void eachShaderInclude(const char* sourceData, u32 sourceSize, const std::function<void(LPCSTR)>& fn)
{
	const char* cursor = sourceData;
	const char* const sourceEnd = sourceData + sourceSize;

	while (cursor < sourceEnd)
	{
		const char* const lineBegin = cursor;
		while (cursor < sourceEnd && *cursor != '\r' && *cursor != '\n')
			++cursor;

		const size_t lineLength = cursor - lineBegin;

		while (cursor < sourceEnd && (*cursor == '\r' || *cursor == '\n'))
			++cursor;

		if (lineLength >= sizeof(string4096))
			continue;

		string4096 line;
		CopyMemory(line, lineBegin, lineLength);
		line[lineLength] = 0;

		string_path includeName;
		if (getIncludeName(line, includeName))
			fn(includeName);
	}
}

void parseShaderIncludes(const char* sourceData, u32 sourceSize, LPCSTR shaderPath, u32& crc)
{
	eachShaderInclude(sourceData, sourceSize, [&](LPCSTR name) { addIncludedShaderCrc32(shaderPath, name, crc); });
}

void addShaderSourceCrc32(const void* sourceData, u32 sourceSize, LPCSTR shaderPath, u32& crc)
{
	crc = crc32(sourceData, sourceSize, crc);
	parseShaderIncludes(static_cast<const char*>(sourceData), sourceSize, shaderPath, crc);
}
} // namespace

void shader_memo_forget() // [ext:webui]
{
	std::lock_guard<std::mutex> lock(g_includes_lock);
	g_includes.clear();
}

u32 getShaderSourceCrc32(const void* sourceData, u32 sourceSize, LPCSTR shaderPath)
{
	u32 crc = 0;
	addShaderSourceCrc32(sourceData, sourceSize, shaderPath, crc);
	return crc;
}
