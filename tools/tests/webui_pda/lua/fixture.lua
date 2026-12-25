-- What webui_pda.script says to the page in the pretend game, for the page tests in a browser:
--   luajit fixture.lua <GAME> <REPO> <lang rus|eng> <out.json>
-- out.json (in the game's encoding; run_tests.py makes it UTF-8 as the engine does):
--   { "hello": [messages after pda.hello], "open": [after the PDA key], "get": { "<what>[@<arg>]": [messages] },
--     "radio": { "<act>": [messages] }, "menu": [messages], "map_on": [...] }
GAME, REPO, LANG_ = arg[1], arg[2], arg[3] or "rus"
local OUT = arg[4]
local HERE = arg[0]:gsub("[^/\\]+$", "")
DBG = false
dofile(HERE .. "env.lua")
dofile(HERE .. "game.lua")
start_game()
local function take(fn)
	SENT = {}
	fn()
	local o = SENT
	SENT = {}
	return "[" .. table.concat(o, ",") .. "]"
end
local function only(list, what)
	local o = {}
	for j in list:sub(2, -2):gmatch("%b{}") do
		if not what or j:find('"what":"' .. what .. '"', 1, true) or j:find('"type":"pda.news"', 1, true) then o[#o + 1] = j end
	end
	return "[" .. table.concat(o, ",") .. "]"
end
local parts = {}
local function put(k, v) parts[#parts + 1] = string.format("%q:%s", k, v) end
TIME_EVENT()
put("hello", take(function() MSG({ type = "pda.hello" }) frames(60) end))
put("open", take(function() key(key_bindings.kACTIVE_JOBS) end))
put("map_on", take(function() MSG({ type = "pda.map_on", on = true }) frames(2) end))
ui_pda_encyclopedia_tab.unlock_all_articles()
ui_pda_encyclopedia_tab.unlock_all_notes()
local gets = {}
local function get(key, what, extra)
	local m = { type = "pda.get", what = what }
	for k, v in pairs(extra or {}) do m[k] = v end
	gets[#gets + 1] = string.format("%q:%s", key, only(take(function() MSG(m) frames(40) end), what))
end
for _, w in ipairs({ "ranking", "ranking.top", "relations", "contacts", "logs.days", "encyclopedia", "radio" }) do get(w, w) end
get("relations@numbers", "relations", { numbers = true })
-- the page asks from the last index it has (to check it is still there): 0, 499, 998, then 1199 while open
for _, from in ipairs({ 0, 499, 998, 1199 }) do get("logs@" .. from, "logs", { from = from }) end
local arts = {}
for _, a in ipairs({ "encyclopedia_locations_cordon", "encyclopedia_mutants_bloodsucker", "encyclopedia_factions_duty", "encyclopedia__notes__state",
	"encyclopedia__notes_recipe_basic_1", "encyclopedia_features_achievements", "encyclopedia_artefacts_af_medusa" }) do
	get("article@" .. a, "article", { id = a })
end
MSG({ type = "pda.opt", name = "contacts_known", on = false })
get("contacts@all", "contacts")
MSG({ type = "pda.opt", name = "contacts_known", on = true })
put("get", "{" .. table.concat(gets, ",") .. "}")
local radio = {}
for _, a in ipairs({ "r_start", "ch1", "ch2", "r_up", "r_down", "r_stop", "p_start", "p_next", "p_loop", "p_shuffle", "p_list", "p_stop" }) do
	radio[#radio + 1] = string.format("%q:%s", a, take(function() MSG({ type = "pda.radio", act = a }) end))
end
put("radio", "{" .. table.concat(radio, ",") .. "}")
put("menu", take(function() MSG({ type = "pda.menu", rid = 1, id = 1004, lvl = "l01_escape", x = 10, z = 20, hint = "" }) end))
local f = assert(io.open(OUT, "wb"))
f:write("{" .. table.concat(parts, ",") .. "}")
f:close()
print("fixture " .. LANG_ .. ": " .. OUT)
