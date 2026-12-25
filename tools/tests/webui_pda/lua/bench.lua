-- The times of webui_pda.script in the pretend game (LuaJIT): luajit bench.lua <GAME> <REPO> [script]
-- The script defaults to the repo's; give another (an older version) to compare. Lua only: the engine calls are fakes
-- and cost next to nothing here, so in the game every number is higher; compare versions, not absolute values.
GAME, REPO = arg[1], arg[2]
local script = arg[3]
local HERE = arg[0]:gsub("[^/\\]+$", "")
DBG = false
dofile(HERE .. "env.lua")
dofile(HERE .. "game.lua")
start_game(script)
local function T(name, fn)
	SENT = {}
	local t0 = ms()
	fn()
	local d = ms() - t0
	local bytes = 0
	for _, j in ipairs(SENT) do bytes = bytes + #j end
	print(string.format("%-28s %7.2f ms %4d msg %8d bytes", name, d, #SENT, bytes))
end
local function worst(name, n)
	local mx = 0
	SENT = {}
	for _ = 1, n do local t = ms() frames(1) mx = math.max(mx, ms() - t) end
	print(string.format("%-28s %7.2f ms (the worst of %d frames)", name, mx, n))
end
TIME_EVENT()
T("hello (hidden preload)", function() MSG({ type = "pda.hello" }) end)
worst("  frames after it", 60)
T("map_on (preload)", function() MSG({ type = "pda.map_on", on = true }) end)
worst("  frames after it", 60)
T("open (the key)", function() key(key_bindings.kACTIVE_JOBS) end)
T("map_on (open)", function() MSG({ type = "pda.map_on", on = true }) end)
worst("  a second of frames", 60)
for _, w in ipairs({ "ranking", "ranking.top", "relations", "contacts", "logs", "encyclopedia", "radio" }) do
	T("get " .. w, function() MSG({ type = "pda.get", what = w, from = 0 }) end)
	worst("  frames after it", 40)
end
T("close", function() key(key_bindings.kACTIVE_JOBS) end)
T("open again", function() key(key_bindings.kACTIVE_JOBS) end)
T("map_on again", function() MSG({ type = "pda.map_on", on = true }) end)
worst("  a second of frames", 60)
