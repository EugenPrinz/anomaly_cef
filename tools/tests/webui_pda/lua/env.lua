-- The stand-ins of the X-Ray script environment that webui_pda.script and the native PDA scripts need, for LuaJIT outside
-- the game. The real configs, texts and scripts of an Anomaly install are read (GAME), the engine is faked.
--   GAME  the Anomaly install with gamedata\configs and gamedata\scripts unpacked (set by run_tests.py)
--   REPO  the repository (its mods\webui\gamedata\scripts)
local ffi = require("ffi")
ffi.cdef [[int QueryPerformanceCounter(int64_t*); int QueryPerformanceFrequency(int64_t*);]]
local qc, qf = ffi.new("int64_t[1]"), ffi.new("int64_t[1]")
ffi.C.QueryPerformanceFrequency(qf)
function ms() ffi.C.QueryPerformanceCounter(qc) return tonumber(qc[0]) * 1000 / tonumber(qf[0]) end

local SCRIPTS = GAME .. "/gamedata/scripts/"
local CONFIGS = GAME .. "/gamedata/configs/"
unpack = unpack or table.unpack
bit_or = bit.bor
FS = { FS_ListFiles = 1, FS_RootOnly = 4 }

-- script callbacks (axr_main)
local cbs = {}
function AddScriptCallback(n) cbs[n] = cbs[n] or {} end
function RegisterScriptCallback(n, fn) cbs[n] = cbs[n] or {} table.insert(cbs[n], fn) end
function UnregisterScriptCallback() end
function SendScriptCallback(n, ...) for _, fn in ipairs(cbs[n] or {}) do fn(...) end end

-- the log: printf of _g.script formats %s only
LOG = {}
function printf(fmt, ...)
	local p, i = { ... }, 0
	fmt = tostring(fmt):gsub("%%s", function() i = i + 1 return tostring(p[i]) end)
	LOG[#LOG + 1] = fmt
	if not QUIET then print(fmt) end
end
printf_me = printf

-- helpers of _g.script / _g_patches.script that the native scripts use
function is_empty(t) return not t or next(t) == nil end
function is_not_empty(t) return not is_empty(t) end
function try(fn, ...) local r = { pcall(fn, ...) } if r[1] then return unpack(r, 2) end LOG[#LOG + 1] = "! try: " .. tostring(r[2]) end
function trim(s) return (s:gsub("^%s*(.-)%s*$", "%1")) end
function one_space(s) return (s:gsub("  *", " ")) end
function str_explode(s, d)
	local t = {}
	if d == " " then for w in s:gmatch("%S+") do t[#t + 1] = w end return t end
	for w in (s .. d):gmatch("(.-)" .. d:gsub("%p", "%%%0")) do t[#t + 1] = trim(w) end
	return t
end
function str_explode_lim(s) local a, b = s:match("^(%S+)%s*(.*)$") return { a, b ~= "" and b or nil } end
function k2t_table(t) local k = {} for x in pairs(t) do k[#k + 1] = x end for x in pairs(t) do t[x] = nil end for i, x in ipairs(k) do t[i] = x end end
function clamp(v, a, b) return math.max(a, math.min(b, v)) end
function iempty_table(t) for i = #t, 1, -1 do t[i] = nil end return t end
function size_table(t) local n = 0 for _ in pairs(t) do n = n + 1 end return n end
function strformat(text, ...) local i, p = 0, { ... } return (text:gsub("%%s", function() i = i + 1 return tostring(p[i]) end)) end
function spairs(t, order)
	local k = {}
	for x in pairs(t) do k[#k + 1] = x end
	table.sort(k, order and function(a, b) return order(t, a, b) end)
	local i = 0
	return function() i = i + 1 if k[i] ~= nil then return k[i], t[k[i]] end end
end

-- a script as the game loads it: a namespace of its own over _G
function mod(name, path)
	local m = setmetatable({}, { __index = _G })
	_G[name] = m
	local fn = assert(loadfile(path or (SCRIPTS .. name .. ".script")))
	setfenv(fn, m)()
	return m
end

-- files
function read_file(p) local h = io.open(p, "rb") if not h then return nil end local s = h:read("*a") h:close() return s end
local fs = {}
function fs:update_path(root, name)
	name = name:gsub("\\", "/")
	if root == "$game_levels$" then return LEVELS .. "/" .. name end
	return CONFIGS .. name
end
function fs:exist(root, name) return read_file(self:update_path(root, name)) ~= nil end
function fs:r_open() return nil end
function fs:file_list_open_ex() return { Size = function() return 0 end } end
function fs:file_list_open(_, path)
	local n = path:find("playlist_1") and 3 or 0
	return { Size = function() return n end, GetAt = function(_, i) return ("Track_number_%d.ogg"):format(i + 1) end }
end
function getFS() return fs end

-- the levels: their level.ltx are in the archives of the install; made here from the global map (the [level_map] of each
-- level of game_maps_single.ltx, the bounds in the ratio of its global_rect)
LEVELS = os.getenv("TEMP"):gsub("\\", "/") .. "/webui_pda_levels"
do
	local gm = read_file(CONFIGS .. "game_maps_single.ltx") or ""
	os.execute('mkdir "' .. LEVELS:gsub("/", "\\") .. '" 2>nul')
	for name, body in gm:gmatch("%[([%w_]+)%]([^%[]*)") do
		local r = { body:match("global_rect%s*=%s*([%-%d%.]+)%s*,%s*([%-%d%.]+)%s*,%s*([%-%d%.]+)%s*,%s*([%-%d%.]+)") }
		if #r == 4 then
			local w, h = (r[3] - r[1]) * 2.5, (r[4] - r[2]) * 2.5
			os.execute('mkdir "' .. (LEVELS .. "/" .. name):gsub("/", "\\") .. '" 2>nul')
			local f = io.open(LEVELS .. "/" .. name .. "/level.ltx", "wb")
			if f then f:write(("[level_map]\nbound_rect = %.1f, %.1f, %.1f, %.1f\ntexture = map\\map_%s\n"):format(-w / 2, -h / 2, w / 2, h / 2, name)) f:close() end
		end
	end
end

-- the string table: every configs\text\<lang>\*.xml (cp1251 as in the game)
STR = {}
function load_texts(lang)
	local dir = CONFIGS .. "text/" .. lang .. "/"
	for f in io.popen('dir /b "' .. dir:gsub("/", "\\") .. '*.xml" 2>nul'):lines() do
		local s = read_file(dir .. f)
		if s then
			for id, body in s:gmatch('<string%s+id="([^"]+)"%s*>%s*<text>(.-)</text>') do STR[id] = body end
		end
	end
end

-- ini files (with #include, without DLTX)
local function ltx(name)
	local secs, cur = {}, nil
	local function parse(n)
		local dir = n:gsub("\\", "/"):match("^(.*/)") or ""
		local s = read_file(CONFIGS .. n:gsub("\\", "/")) or ""
		for line in (s .. "\n"):gmatch("([^\n]*)\n") do
			line = line:gsub("\r", ""):gsub(";.*$", "")
			local inc = line:match('^%s*#include%s+"([^"]+)"')
			local sec = line:match("^%s*%[([^%]]+)%]")
			if inc then
				if not inc:find("%*") then parse(dir .. inc) end
				cur = nil
			elseif sec then
				cur = {}
				secs[sec] = cur
			elseif cur then
				local k, v = line:match("^%s*([^=%s]+)%s*=%s*(.-)%s*$")
				if not k then k = line:match("^%s*(%S+)%s*$") v = "" end
				if k then cur[#cur + 1] = { k, v } cur[k] = v end
			end
		end
	end
	parse(name)
	local o = {}
	function o:section_exist(s) return secs[s] ~= nil end
	function o:line_exist(s, k) return secs[s] and secs[s][k] ~= nil or false end
	function o:line_count(s) return #secs[s] end
	function o:r_line(s, i) return true, secs[s][i + 1][1], secs[s][i + 1][2] end
	function o:r_string(s, k) return secs[s] and secs[s][k] end
	function o:r_string_ex(s, k) return secs[s] and secs[s][k] end
	function o:r_float(s, k) return secs[s] and tonumber(secs[s][k]) end
	function o:r_float_ex(s, k) return secs[s] and tonumber(secs[s][k]) end
	function o:r_bool_ex(s, k, d) local v = secs[s] and secs[s][k] if v == nil then return d end return v == "true" end
	return o
end
function ini_file(n) return ltx(n) end
