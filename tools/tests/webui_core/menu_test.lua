-- webui_menu.script + webui_bridge.script (the real ones) over a fake engine: the browser starts late, a page that
-- never says ready, a page that fails to load, a crash of the page process. LuaJIT: luajit menu_test.lua <scripts dir>
local SCRIPTS = (arg[1] or "../../../mods/webui/gamedata/scripts"):gsub("\\", "/") .. "/"
unpack = unpack or table.unpack
local fails, LOG = 0, {}
local function check(c, what) if not c then fails = fails + 1 print("FAIL " .. what) end end
function printf(fmt, ...)
	local p, i = { ... }, 0
	local s = tostring(fmt):gsub("%%s", function() i = i + 1 return tostring(p[i]) end)
	LOG[#LOG + 1] = s
	if os.getenv("VERBOSE") then print(s) end
end
local function logged(pat) for _, l in ipairs(LOG) do if l:find(pat) then return true end end return false end
local function no_raw_specs() for _, l in ipairs(LOG) do if l:find("%%d") then return false, l end end return true end

-- the time
local T = 0
function device() return { time_continual = function() return T end } end
game = { translate_string = function(s) return s end }
level = { present = function() return false end }
function alife() return nil end
function bit_or(a, b) return a end
FS = { FS_ListFiles = 1, FS_RootOnly = 4 }
function getFS()
	local none = { Size = function() return 0 end, Free = function() end }
	return { exist = function() return true end, update_path = function(_, _, n) return n end, get_file_age = function() return 0 end,
		file_list_open = function() return none end, file_list_open_ex = function() return none end }
end
function exec_console_cmd() end
DIK_keys, ui_events = {}, {}
key_bindings = setmetatable({}, { __index = function() return 0 end })
function bind_to_dik() return 0 end
function dik_to_keyname() return "" end
axr_main = { config = { r_value = function() return "web" end, w_value = function() end, save = function() end } }
local cbs = {}
function RegisterScriptCallback(n, fn) cbs[n] = cbs[n] or {} table.insert(cbs[n], fn) end
function UnregisterScriptCallback() end
function AddScriptCallback() end
function SendScriptCallback(n, ...) for _, fn in ipairs(cbs[n] or {}) do fn(...) end end
-- luabind's class "Name" (Base): a table in the namespace of the script that runs it
function class(name) local env = getfenv(2) env[name] = {} return function() end end
CUIScriptWnd = {}

-- the engine's webui: the state, the views, the pages
local W = { state = "starting", views = {}, focused = nil, opened = {} }
webui = {
	state = function() return W.state end,
	available = function() return W.state ~= "failed" end,
	last_error = function() return W.error or "" end,
	mode = function() return "web" end,
	window_mode = function() return "web" end,
	window_page = function(id) return "core/" .. id .. ".html" end,
	route = function(id) return W.state == "ready" and ("core/" .. id .. ".html") or "" end,
	is_open = function(v) return W.views[v] ~= nil end,
	open = function(v, page) W.views[v] = { page = page } W.opened[#W.opened + 1] = v return true end,
	navigate = function(v, page) W.views[v].page = page end,
	close = function(v) W.views[v] = nil end,
	menu = function() end, hidden = function() end, keep_esc = function() end,
	focus = function(v, on) if on then W.focused = v elseif W.focused == v then W.focused = nil end end,
	is_focused = function(v) return W.focused == v end,
	views = function() local t = {} for v in pairs(W.views) do t[#t + 1] = '"' .. v .. '"' end return "[" .. table.concat(t, ",") .. "]" end,
	send = function() end, in_menu = function() return true end, debug = function() return false end,
}
local function mod(name)
	local m = setmetatable({}, { __index = _G })
	_G[name] = m
	setfenv(assert(loadfile(SCRIPTS .. name .. ".script")), m)()
	return m
end
webui_kit = { key_name = function() return "F5" end }
mod("webui_bridge")
webui_bridge.ensure_callbacks = webui_bridge.ensure_callbacks or function() end
mod("webui_menu")

-- the native main menu
local native = { calls = {} }
ui_main_menu = { main_menu = {
	Update = function() end, Show = function() end,
	OnButton_options_clicked = function() native.calls[#native.calls + 1] = "options" end,
	OnButton_load_clicked = function() native.calls[#native.calls + 1] = "load" end,
	OnButton_save_clicked = function() native.calls[#native.calls + 1] = "save" end,
} }
webui_menu.early_init()
local M = ui_main_menu.main_menu
SendScriptCallback("main_menu_on_init", M)
local function frames(ms) for _ = 1, ms / 20 do T = T + 20 M.Update(M) end end
local function event(view, kind, data) webui_bridge.on_event(view, kind, data or "") end
local function page_says(view, t) webui_bridge.on_message(view, '{"type":"' .. t .. '"}', 0) end
local MM = "webui-mm"

-- 1. the browser starts late (22 s): native meanwhile, the web menu on ready, not "native for the run"
frames(6000)
check(not W.views[MM], "no web menu while the browser starts")
check(logged("native menu while the browser is starting"), "the native menu is said once")
frames(16000)
check(not W.views[MM], "still native at 22 s")
W.state = "ready"
event("", "core", "ready")
frames(40)
check(W.views[MM] ~= nil, "the web menu opens on the first frame after ready")
check(logged("the browser is up %d+ ms after"), "the switch is logged")
event(MM, "loaded", "200") page_says(MM, "menu.ready") frames(40)
check(W.focused == MM, "the ready page takes the input")

-- 2. options: a page that never says ready -> native for a while, the web again later, native for the run after 3
local function click_options() M.OnButton_options_clicked(M) end
native.calls = {}
click_options()
check(W.views["webui-mm-options"] ~= nil, "options web")
frames(5200)
check(native.calls[1] == "options", "options not ready in 5 s: the native window")
check(logged("%[options%] the page is not ready in 5000 ms: the native window, the web again in 10 s"), "the reason, with numbers")
native.calls = {}
click_options()
check(native.calls[1] == "options", "within the cooldown: native")
frames(10200)
native.calls = {}
click_options()
check(native.calls[1] == nil, "after the cooldown: web again")
frames(5200) frames(10200) click_options() frames(5200)
check(logged("3 times in a row, the native window for this run"), "native for the run only after 3 failures")
frames(20000) native.calls = {} click_options()
check(native.calls[1] == "options", "then native for the run")

-- 3. the load window: a failure, then it works: the count starts again
native.calls = {}
M.OnButton_load_clicked(M)
event("webui-mm-saves", "load_error", "x")
check(native.calls[1] == "load", "load_error: native")
frames(10200)
native.calls = {}
M.OnButton_load_clicked(M)
check(native.calls[1] == nil, "web again after the cooldown")
event("webui-mm-saves", "loaded", "200") page_says("webui-mm-saves", "menu.ready")
frames(6000)
check(native.calls[1] == nil, "a ready page is kept")

-- 4. the page process of the main menu crashes: the engine reloads it; the menu waits its WAIT_MS from the crash
webui_menu.close_sub()
W.focused = nil
event(MM, "crashed", "1")
frames(3000)
check(not logged("%[main_menu%] the page"), "no failure during the reload")
event(MM, "loaded", "200") page_says(MM, "menu.ready") frames(40)
check(W.focused == MM, "the input back to the reloaded page")

-- 5. the browser failed at the start: native, with the reason, never waits
W.state, W.error = "failed", "libcef.dll: not found"
event("", "core", "failed libcef.dll: not found")
check(logged("the browser failed: failed libcef.dll"), "failure logged")
check(webui_bridge.native_reason("options"):find("libcef"), "native_reason says why")

-- 6. when_ready: now when ready, later when starting; one per key
W.state = "starting"
local n = 0
webui_bridge.when_ready(function() n = n + 1 end, "k")
webui_bridge.when_ready(function() n = n + 1 end, "k")
check(n == 0, "not run while starting")
W.state = "ready" event("", "core", "ready")
check(n == 1, "run once on ready")
webui_bridge.when_ready(function() n = n + 1 end)
check(n == 2, "run at once when ready")

-- 7. open_window: one line each, web or native and why
W.state = "starting"
webui_bridge.open_window("inventory", { web = function() end, native = function() end })
check(logged("window %[inventory%] native: the browser is starting"), "open_window logs native + why")
W.state = "ready"
webui_bridge.open_window("inventory", { web = function() end, native = function() end })
check(logged("window %[inventory%] web %(core/inventory.html%)"), "open_window logs web")

local ok, line = no_raw_specs()
check(ok, "no raw %d in the log: " .. tostring(line))
print(fails == 0 and "ok" or ("FAILED " .. fails))
os.exit(fails == 0 and 0 or 1)
