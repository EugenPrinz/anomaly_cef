-- A question of a permission takes the input from a window: the window under it does not hear "blur" (it would close),
-- and has the input again after the answer (webui_bridge.script).
-- luajit consent_test.lua <scripts dir>
local SCRIPTS = (arg[1] or "../../../mods/webui/gamedata/scripts"):gsub("\\", "/") .. "/"
local fails = 0
local function check(c, what) if not c then fails = fails + 1 print("FAIL " .. what) end end
function printf() end
local any = function() return setmetatable({}, { __index = function() return function() end end }) end
local B
local open, focused, state = { inv = true }, "inv", "ask"
webui = setmetatable({
	available = function() return true end,
	is_open = function(v) return open[v] == true end,
	open = function(v) open[v] = true end,
	focused = function() return focused end,
	focus = function(v, on)
		if on == false then
			if focused == v then focused = "" B.on_event(v, "blur", "") end
			return
		end
		if focused == v then return end
		local was = focused
		focused = ""
		if was ~= "" then B.on_event(was, "blur", "") end -- as the engine: first the old one loses it
		focused = v
	end,
	permission_state = function() return state end,
	set_permission = function() state = "on" end,
}, { __index = function() return function() end end })
B = setmetatable({}, { __index = function(_, k)
	local v = rawget(_G, k)
	return v
end })
for _, n in ipairs({ "game", "device", "level", "db", "ini_sys" }) do if rawget(_G, n) == nil then rawset(_G, n, any()) end end
setfenv(assert(loadfile(SCRIPTS .. "webui_bridge.script")), B)()

local blurs = 0
B.on_events("inv", function(kind) if kind == "blur" then blurs = blurs + 1 end end)
local answer
B.ask_permission("inv", "addon", "items.write", function(ok) answer = ok end)
check(focused ~= "inv" and focused ~= "", "the question has the input")
check(blurs == 0, "the window under it is not told of a blur")
B.on_event(focused, "blur", "") -- Esc on the question: no
check(answer == false, "Esc is a no")
check(focused == "inv", "the window has the input again")
check(blurs == 0, "and was not closed")
B.on_event("inv", "blur", "")
check(blurs == 1, "without a question Esc closes the window as before")
print(fails == 0 and "ok" or ("FAILED " .. fails))
os.exit(fails == 0 and 0 or 1)
