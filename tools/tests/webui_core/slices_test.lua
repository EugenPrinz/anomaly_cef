-- The long work of the menu windows goes in small parts: the headers of the saves wait for the thread of the engine, the
-- tree of the options is read a few ms a frame (webui_menu.task). The real scripts over a fake engine; the clock moves
-- only when a fake call "costs" something. luajit slices_test.lua <scripts dir>
local SCRIPTS = (arg[1] or "../../../mods/webui/gamedata/scripts"):gsub("\\", "/") .. "/"
local fails = 0
local function check(c, what) if not c then fails = fails + 1 print("FAIL " .. what) end end
local LOG = {}
function printf(fmt, ...)
	local p, i = { ... }, 0
	LOG[#LOG + 1] = (tostring(fmt):gsub("%%s", function() i = i + 1 return tostring(p[i]) end))
end

local T = 0
local function cost(ms) T = T + ms end
local none = function() end
function device() return { time_continual = function() return math.floor(T) end } end
game = { translate_string = function(s) return s end }
level = { present = function() return false end }
function alife() return nil end
function bit_or(a) return a end
FS = { FS_ListFiles = 1, FS_RootOnly = 4 }
function exec_console_cmd() end
function get_console_cmd() return "1" end
function clamp(v, a, b) return math.max(a, math.min(b, v)) end
function str_explode(s, d) local t = {} for x in (s .. d):gmatch("(.-)" .. d) do t[#t + 1] = x end return t end
unpack = unpack or table.unpack
DIK_keys, ui_events = {}, {}
key_bindings = setmetatable({}, { __index = function() return 0 end })
function bind_to_dik() return 0 end
function dik_to_keyname() return "" end
axr_main = { config = { r_value = function() return "default" end, w_value = none, save = none } }
RegisterScriptCallback, UnregisterScriptCallback, AddScriptCallback, SendScriptCallback = none, none, none, none
function class(name) local env = getfenv(2) env[name] = {} return none end
CUIScriptWnd = {}

-- the saves: the thread needs 3 frames for a file
local files, warm, reads = {}, {}, {}
for i = 1, 9 do files["save_" .. i .. ".scop"] = true end
function getFS()
	return {
		file_list_open_ex = function() return { Size = function() return 0 end } end,
		exist = function(_, _, n) return files[n] and 1 or nil end,
	}
end
function valid_saved_game() return true end
function CSavedGameWrapper(name)
	cost(warm[name] == 0 and 1 or 60) -- not unpacked ahead: the slow way
	reads[#reads + 1] = name
	return {
		game_time = function() return { get = function() return 2012, 5, 1, 8, 30 end } end,
		level_name = function() return "l01_escape" end, actor_health = function() return 0.5 end,
	}
end
webui = setmetatable({
	now_ms = function() return T end, state = function() return "ready" end, available = function() return true end,
	mode = function() return "web" end, window_mode = function() return "web" end, debug = function() return true end,
	route = function() return "" end, views = function() return "[]" end, windows = function() return "{}" end,
	is_open = function() return false end, is_focused = function() return false end, in_menu = function() return true end,
	window_page = function() return "" end, last_error = function() return "" end,
	save_warm = function(n) warm[n] = warm[n] or 3 end,
	save_warm_state = function(n) return warm[n] == nil and 0 or warm[n] > 0 and 1 or 2 end,
}, { __index = function() return none end })

-- the options: a tab of 200 rows (1 ms each), a page, a hidden row
local rows = {}
for i = 1, 200 do rows[i] = { id = "r" .. i, type = "check", val = 1 } end
rows[7].precondition = { function() return false end }
local made = 0
ui_options = {
	options = { { id = "video", gr = { { id = "basic", sh = true, gr = rows }, { id = "empty", sh = true, gr = {} } } } },
	init_opt_base = none,
	UIOptions = function()
		made = made + 1
		cost(30)
		return {
			GetValue = function() cost(1) return true end, GetContent = function() return {} end,
			CacheValue = none, On_Accept = function(self) self.accepted = (self.accepted or 0) + (self.Need_VidRestart and 1 or 0) end,
		}
	end,
}
local function mod(name)
	local m = setmetatable({}, { __index = _G })
	_G[name] = m
	setfenv(assert(loadfile(SCRIPTS .. name .. ".script")), m)()
	return m
end
mod("webui_bridge")
webui_bridge.ensure_callbacks = none
mod("webui_menu") mod("webui_menu_saves") mod("webui_menu_options")

-- the frames of the menu
ui_main_menu = { main_menu = { Update = none, Show = none, OnButton_options_clicked = none, OnButton_load_clicked = none, OnButton_save_clicked = none } }
webui_menu.early_init()
local M
RegisterScriptCallback = none
do -- main_menu_on_init: through the registered callback
	local cb
	SendScriptCallback = none
	for i = 1, 60 do
		local n, v = debug.getupvalue(webui_menu.early_init, i)
		if not n then break end
		if n == "on_main_menu" then cb = v end
	end
	M = ui_main_menu.main_menu
	assert(cb, "no on_main_menu")(M)
end
local longest = 0
local function frame()
	local t = T
	M.Update(M)
	longest = math.max(longest, T - t)
	T = T + 16
	for n, v in pairs(warm) do if v > 0 then warm[n] = v - 1 end end
end

-- 1. nine headers: no frame waits, all come, a file that is not there says so
local got
webui_menu_saves.on_message("v", { type = "saves.info", names = { "save_1", "save_2", "gone", "save_3", "save_4", "save_5", "save_6", "save_7", "save_8", "save_9" } },
	function(ok, d) check(ok, "saves.info ok") got = d end, false)
check(got == nil, "not at once")
local n = 0
while not got and n < 200 do frame() n = n + 1 end
check(got and got.save_9 and got.save_9.valid and got.save_9.health == 50, "every header")
check(got and got.gone and got.gone.missing, "a missing file")
check(#reads == 9, "each read once")
check(longest <= 5, "no long frame with the saves: " .. longest)

-- 2. the tree: the model once, the rows in parts, two askers get the same
longest = 0
local a, b
webui_menu_options.on_message("v", { type = "options.tree" }, function(ok, d) check(ok, "tree ok") a = d end, true)
webui_menu_options.on_message("v", { type = "options.tree" }, function(_, d) b = d end, true)
frame()
check(longest <= 31, "the model frame")
longest, n = 0, 0
while not a and n < 500 do frame() n = n + 1 end
check(a and b and a.tabs == b.tabs, "both pages answered")
check(a and #a.tabs[1].kids[1].rows == 199, "199 rows, the hidden one out")
check(a and #a.tabs[1].kids[2].rows == 0, "the empty page")
check(longest <= 6, "no long frame with the options: " .. longest)
check(n >= 30, "in parts: " .. n)
local text = {}
for _, r in ipairs(a.tabs[1].kids[1].rows) do text[#text + 1] = r.id end
check(text[1] == "video/basic/r1" and text[199] == "video/basic/r200", "the order kept")

-- 3. an apply keeps the model, and its vid_restart does not come again with the next apply
rows[1].vid = true
local model_before = made
local res
webui_menu_options.on_message("v", { type = "options.apply", changes = { ["video/basic/r1"] = false } }, function(_, d) res = d end, true)
check(res and res.vid_restart and res.changed == 1, "applied")
a = nil
webui_menu_options.on_message("v", { type = "options.tree" }, function(_, d) a = d end, true)
for _ = 1, 100 do frame() end
check(a ~= nil and made == model_before, "the model is not made again")

-- 4. a broken task does not stop the others
local ran = false
webui_menu.task(function() error("x") end)
webui_menu.task(function() ran = true return true end)
frame() frame()
check(ran, "the next task runs after a broken one")

-- several tasks at once (the saves and the options are preloaded together): none is lost
do
	local ended = {}
	for id = 1, 4 do
		local left = 3 + id
		webui_menu.task(function() cost(3) left = left - 1 if left > 0 then return false end ended[id] = (ended[id] or 0) + 1 return true end)
	end
	for _ = 1, 60 do frame() end
	for id = 1, 4 do check(ended[id] == 1, "task " .. id .. " of four ran to its end once") end
end

print(fails == 0 and "ok" or ("FAILED " .. fails))
os.exit(fails == 0 and 0 or 1)
