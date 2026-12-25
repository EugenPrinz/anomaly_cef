-- webui_world_terminal.script and the HUD scripts in native mode, without the game: lua mode_test.lua (from the repository)
local S = ((arg and arg[1]) or "mods/webui/gamedata/scripts"):gsub("\\", "/") .. "/"
local mode, open, cb, views, log = "web", {}, {}, 0, {}
local any; any = setmetatable({}, { __index = function() return any end, __call = function() return any end })
local now = 0
local function load_script(name)
	cb = {}
	local env = setmetatable({}, { __index = function(_, k) return _G[k] end })
	env.webui = setmetatable({
		available = function() return true end, addon_enabled = function() return true end,
		window_mode = function() return mode end, is_open = function(v) return open[v] == true end,
		open = function(v) open[v] = true views = views + 1 end, close = function(v) open[v] = nil end,
	}, { __index = function() return function() return nil end end })
	env.webui_bridge = setmetatable({}, { __index = function() return function() end end })
	env.RegisterScriptCallback = function(n, f) cb[n] = f end
	env.time_global = function() return now end
	env.printf = function(f, ...) log[#log + 1] = tostring(f) end
	env.DIK_keys = setmetatable({}, { __index = function(_, k) return k end })
	env.level = { name = function() return "l1" end }
	env.db = {}
	env.actor_menu = { set_msg = function(_, t) log[#log + 1] = "MSG " .. t end }
	env.main_hud_shown = function() return true end
	env.CreateTimeEvent = function(_, _, _, f) env.timed = f end
	env.game = any env.key_bindings = {}
	local src = io.open(S .. name, "rb"):read("*a")
	local f = assert((loadstring or load)(src, "@" .. name))
	if setfenv then setfenv(f, env) else f = assert(load(src, "@" .. name, "t", env)) end
	f()
	env.on_game_start()
	return env
end
local function check(ok, what) print((ok and "ok   " or "FAIL ") .. what) if not ok then os.exit(1) end end

-- the terminal: asked to be put in web mode, again after native -> web, not on every poll
local e = load_script("webui_world_terminal.script")
local function poll() now = now + 600 e.timed = nil cb.actor_on_update() return e.timed ~= nil end
check(poll(), "terminal: web - put")
check(not poll(), "terminal: web - once")
mode = "native"
poll()
check(not poll(), "terminal: native - nothing more")
mode = "web"
check(poll(), "terminal: web again - put back")
check(not poll(), "terminal: and once")

-- the keys of the widgets: no message "the page is not loaded" when the engine closed the widget
for _, n in ipairs({ "webui_enemy_hp.script", "webui_hud_fx.script", "webui_hud_web.script" }) do
	open, log = {}, {}
	local s = load_script(n)
	s.db.actor = any
	for _, k in ipairs({ "DIK_F5", "DIK_F6", "DIK_F7", "DIK_F8", "DIK_F9", "DIK_F10", "DIK_F11", "DIK_F2", "DIK_F3", "DIK_F4" }) do
		if cb.on_key_press then cb.on_key_press(k) end -- the test keys are gone from the release
	end
	local said = false
	for _, l in ipairs(log) do if l:find("^MSG") then said = true end end
	check(not said, n .. ": native - its key does nothing")
end
