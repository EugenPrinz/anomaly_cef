-- A pretend game for webui_pda.script: the actor, 400 stalkers, 24 tasks, 260 map spots, 1200 news, the native PDA
-- window, the webui engine module; the native scripts it calls are the real ones of the install (pda, the Lua tabs,
-- slaxml, dxml_core and the DXML scripts of the map spots). Knobs (globals): LANG_ ("rus"/"eng"), PDA3D, DBG.
local REPO_SCRIPTS = REPO .. "/mods/webui/gamedata/scripts/"
load_texts(LANG_ or "rus")
game = { CTime = { DateToDay = 2, TimeToMinutes = 1 } }
TR_CALLS = 0
function game.translate_string(s) TR_CALLS = TR_CALLS + 1 return STR[s] or s end
local CT = { __index = {
	dateToString = function() return "12.05.2012" end, timeToString = function() return "14:27" end,
	diffSec = function() return 3600 end, get = function() return 2012, 5, 12, 14, 27, 0, 0 end } }
function game.get_game_time() return setmetatable({}, CT) end
function game.start_tutorial() end

function GetARGB(a, r, g, b) return a * 16777216 + r * 65536 + g * 256 + b end
AC_ID = 0
key_bindings = { kACTIVE_JOBS = 1, kCUSTOM20 = 2, kINVENTORY = 3, kQUIT = 4, kCUSTOM7 = 5, kCUSTOM8 = 6, kCUSTOM9 = 7, kCUSTOM10 = 8,
	kCUSTOM11 = 9, kCUSTOM12 = 10, kCUSTOM16 = 11, kFWD = 12 }
task = { storyline = 0, additional = 1, completed = 2, fail = 1 }
game_object = { enemy = 2 }

local function V(x, y, z)
	return { x = x, y = y, z = z, set = function(s, a, b, c) s.x, s.y, s.z = a, b, c return s end,
		distance_to = function(s, o) return math.sqrt((s.x - o.x) ^ 2 + (s.z - o.z) ^ 2) end,
		distance_to_sqr = function(s, o) return (s.x - o.x) ^ 2 + (s.z - o.z) ^ 2 end }
end
function vector() return V(0, 0, 0) end
TIME = 100000
function time_global() return TIME end
PAUSED, CAPTURED = false, false
function device() return { is_paused = function() return PAUSED end, cam_dir = V(0, 0, 1), width = 1920, height = 1080 } end

-- the stalkers (server objects) and the online ones near the actor
local comms = { "stalker", "dolg", "freedom", "bandit", "army" }
local icons = { "ui_inGame2_neutral_1", "ui_inGame2_neutral_2", "ui_inGame2_neutral_3" }
local names = { "Sergey Volkov", "Master Ivan Petrenko", "Junior Vasya Kuznetsov with a very long nickname" }
local se = {}
for i = 1, 400 do
	se[i] = { id = i, position = V(i % 60, 0, i % 37), m_game_vertex_id = i, group_id = 900 + i % 3, clsid = function() return 1 end,
		alive = function() return true end, character_name = function() return names[i % 3 + 1] .. " " .. i end, name = function() return "sim_" .. i end,
		community = function() return comms[i % 5 + 1] end, rank = function() return 20000 - i * 10 end, reputation = function() return (i % 5 - 2) * 400 end,
		character_icon = function() return icons[i % 3 + 1] end, commander_id = function() return i end, profile_name = function() return "x" end }
end
local actor_se = setmetatable({ id = 0, character_name = function() return "Marked One" end }, { __index = se[1] })
local sim = { object = function(_, i) if i == 0 then return actor_se end return se[i] end, level_name = function() return "l01_escape" end,
	actor = function() return actor_se end, has_info = function() return false end }
function alife() return sim end
function alife_object(i) return sim:object(i) end
function game_graph() return { valid_vertex_id = function() return true end, vertex = function() return { level_id = function() return 1 end } end } end
local function go(i)
	local s = se[i]
	return { id = function() return i end, alive = function() return true end, position = function() return s.position end, relation = function() return 0 end,
		character_community = s.community, character_icon = s.character_icon, character_name = s.character_name, character_rank = s.rank,
		character_reputation = s.reputation, health = (i % 4) * 0.3, section = function() return "stalker" end }
end
NEAR = NEAR or 14
db = { storage = {}, OnlineStalkers = {}, offline_objects = {} }
for i = 1, NEAR do db.storage[i] = { object = go(i) } db.OnlineStalkers[i] = i end
for i = 1, 400 do db.offline_objects[i] = true end

-- infos, tasks
local info = { ui_pda_hide = true }
function has_alife_info(n) return info[n] or false end
TASKS, ACTIVE = {}, "t1"
for i = 1, 24 do
	TASKS["t" .. i] = { current_title = i == 3 and "pri_b305_title" or "esc_main_task_" .. i, current_target = i, icon = "ui_iconsTotal_storyline",
		current_descr = "Task " .. i .. " %c[ui_gray_1]long text%c[default]\\nThe second line with details and a few more words.",
		inited_time = game.get_game_time(), wait_time = i % 4 == 0 and 7200 or nil, task_giver_id = i + 20 }
end
db.actor = {
	alive = function() return true end, position = function() return V(5, 0, 5) end, direction = function() return V(0.3, 0, 1) end, id = function() return 0 end,
	get_task = function(_, id)
		local t = TASKS[id]
		return t and { id = id, get_title = function() return t.current_title end, get_icon_name = function() return t.icon end,
			get_type = function() return id == "t1" and 0 or 1 end, get_priority = function() return 10 end, get_id = function() return id end }
	end,
	is_active_task = function(_, t) return t.id == ACTIVE end, set_active_task = function(_, t) ACTIVE = t.id end,
	has_info = function(_, n) return info[n] or false end, give_info_portion = function(_, n) info[n] = true end, disable_info_portion = function(_, n) info[n] = nil end,
	item_in_slot = function() return { condition = function() return 0.83 end, section = function() return "device_pda_1" end } end,
	active_slot = function() return SLOT or 0 end, activate_slot = function(_, n) SLOT = n end,
	character_community = function() return "stalker" end, character_name = function() return "Marked One" end, character_icon = function() return "ui_inGame2_neutral_1" end,
	character_rank = function() return 1250 end, character_reputation = function() return 600 end, iterate_inventory = function() end, money = function() return 25400 end }
task_manager = { get_task_manager = function() return { task_info = TASKS } end }
item_device = { is_pda_charged = function() return CHARGED ~= false end, is_pda_active = function() return false end, drain_device_on_event = function() end }

-- the native PDA window
PM = { shown = false, sec = "eptTasks", IsShown = function(s) return s.shown end, GetActiveSection = function(s) return s.sec end,
	HideDialog = function(s) s.shown = false end, ShowDialog = function(s) s.shown = true end, SetActiveSubdialog = function(s, x) s.sec = x end }
ActorMenu = { get_pda_menu = function() return PM end, get_actor_menu = function() return nil end }

-- map spots of two levels
local types = { "treasure", "ui_pda2_trader_location", "primary_object", "storyline_task_location", "secondary_task_location", "crlc_small",
	"level_changer_down", "level_changer_up", "ui_pda2_mechanic_location", "circle_army" }
SPOTS = {}
for i = 1, 260 do
	SPOTS[i] = { id = 1000 + i, spot_type = types[i % #types + 1], level_name = i % 2 == 0 and "l01_escape" or "l02_garbage", x = i * 1.5, y = 0, z = i * 0.7,
		hint = i % 3 == 0 and "st_ui_pda_legend_trader" or "" }
end
level = { name = function() return "l01_escape" end, map_get_all_object_spots = function() return SPOTS end,
	object_by_id = function(i) return db.storage[i] and db.storage[i].object end, get_time_hours = function() return 14 end, get_time_minutes = function() return 27 end,
	get_start_time = function() return setmetatable({}, { __index = { get = function() return 2012, 5, 1, 0, 0, 0, 0 end } }) end,
	is_input_captured = function() return CAPTURED end, vertex_id = function() return 5 end, vertex_position = function() return V(0, 1, 0) end,
	present = function() return true end, get_env_rads = function() return 0 end }

-- the news registry of the engine (webui.game_news gives JSON in the game's encoding)
local function jstr(s) return '"' .. s:gsub('[%c"\\]', function(c) return c == '"' and '\\"' or c == "\\" and "\\\\" or c == "\n" and "\\n" or "" end) .. '"' end
NEWS = {}
local function tr0(s) return STR[s] or s end
for i = 0, (NEWS_N or 1200) - 1 do
	local talk = i % 3 == 0
	NEWS[#NEWS + 1] = ('{"i":%d,"type":"%s","caption":%s,"text":%s,"texture":"%s","time":"%02d.05.2012 %02d:%02d"}'):format(i, talk and "talk" or "news",
		jstr(talk and tr0("esc_m_trader_name") or tr0("st_tip")), jstr(i % 7 == 0 and tr0("pda_encyclopedia_locked_text") or tr0("st_ui_pda_legend_trader") .. " " .. i),
		talk and "ui_inGame2_neutral_2" or "ui_iconsTotal_storyline", 1 + math.floor(i / 100), math.floor(i % 100 / 5), i % 60)
end

-- the webui module of the engine
SENT = {}
webui = {
	debug = function() return DBG ~= false end, available = function() return CORE == nil or CORE == "ready" end, state = function() return CORE or "ready" end, last_error = function() return "" end,
	open = function() OPEN = true OPENS = (OPENS or 0) + 1 end, close = function() OPEN = false end, is_open = function() return OPEN or false end,
	hud = function() end, focus = function(_, on) FOCUS = on end, hidden = function() end, is_focused = function() return FOCUS or false end,
	now_ms = ms, route = function() return (ROUTE == false or (CORE and CORE ~= "ready")) and "" or "addons/pda/index.html" end, window_mode = function() return ROUTE == false and "native" or "web" end,
	window_page = function() return "addons/pda/index.html" end, addons = function() return "[]" end, windows = function() return "[]" end,
	conflicts = function() return "[]" end, send = function(v, j) SENT[#SENT + 1] = j end, typing = function(_, on) TYPING_SAID = on end,
	is_typing = function() return TYPING or false end, focused = function() return "" end,
	game_news = function(from) local o = {} for i = from + 1, math.min(#NEWS, from + 500) do o[#o + 1] = NEWS[i] end return "[" .. table.concat(o, ",") .. "]" end }
if PDA3D then webui.pda_screen = function(_, on) SCREEN = on end end
function get_console_cmd(_, n) if n == "g_3d_pda" then return PDA3D or false end return true end
ini_sys = ini_file("system.ltx")

-- the game's script modules the PDA scripts use (what they need of them)
utils_xml = { get_color = function(n, num)
	local c = { pda_white = GetARGB(255, 250, 250, 250), ui_gray_1 = GetARGB(255, 170, 170, 170), red = GetARGB(255, 255, 1, 1), green = GetARGB(255, 1, 255, 1), yellow = GetARGB(255, 255, 255, 1) }
	if num then return c[n] or GetARGB(255, 200, 200, 200) end
	return "%c[" .. n .. "]"
end }
utils_obj = { get_reputation_name = function(v) return v >= 500 and "st_reputation_good" or v <= -500 and "st_reputation_bad" or "st_reputation_neutral" end, play_sound = function() end }
utils_data = { collect_section = function() return {} end, pos_in_rect = function() return false end }
utils_ui = { UIHint = function() return {} end, get_stats_table = function() return {} end }
ranks = { get_obj_rank_name = function() return "experienced" end, get_se_obj_rank_name = function() return "experienced" end }
relation_registry = { community_goodwill = function(f) return #f * 250 end,
	community_relation = function(a, b) return a == b and 5000 or ((#a * 7 + #b * 3) % 5 - 2) * 900 end }
game_relations = { FRIENDS = 1000, ENEMIES = -1000, is_factions_enemies = function(a, b) return a ~= b and #b % 2 == 0 end, is_factions_friends = function(a, b) return a == b end }
xr_conditions = { is_factions_friends = function(_, _, p) return p[1] == p[2] end, is_factions_enemies = function(_, _, p) return p[1] ~= p[2] and #p[1] % 2 == 0 end,
	surge_started = function() end, surge_complete = function() end }
xr_logic = { pick_section_from_condlist = function() return "true" end }
axr_companions = { list_actor_squad_by_id = function() return { 3, 4 } end }
alife_storage_manager = { get_state = function() return { actor_contacts = { [2] = true, [3] = true, [5] = true, [7] = true } } end,
	get_se_obj_state = function(o) return { killed_stalkers = o.id, killed_monsters = 3, last_seen_level = "l01_escape" } end }
story_objects = { object_id_by_story_id = {}, story_id_by_object_id = {} }
function IsStalker() return true end
function IsArtefact() return false end
function IsWeapon() return false end
function IsOutfit() return false end
function IsHeadgear() return false end
function character_community(o) return o:character_community() end
function get_actor_true_community() return "stalker" end
function se_load_var() end
function se_save_var() end
function get_story_object_id() end
function printe() end
function callstack() end
function IsAzazelMode() end
IsHardcoreMode, IsStoryMode, IsSurvivalMode, IsCampfireMode, IsAgonyMode, IsTimerMode = IsAzazelMode, IsAzazelMode, IsAzazelMode, IsAzazelMode, IsAzazelMode, IsAzazelMode
CFG = {}
axr_main = { config = { r_value = function(_, a, b, _, d) local v = CFG[a .. "/" .. b] if v == nil then return d end return v end,
	w_value = function(_, a, b, v) CFG[a .. "/" .. b] = v end, save = function() SAVED = true end } }
game_statistics = { get_statistic_count = function(n) return #n end, get_actor_visited_levels_count = function() return 9 end, increment_statistic = function() end }
game_achievements = { has_achievement = function(s) return #s % 2 == 0 end, get_achievements_unlocked_count = function() return 2 end, get_achievements_count = function() return 23 end }
ui_item = { get_sec_name = function(s) return STR["st_" .. s] or s end, get_sec_desc = function(s) return s end }
ui_options = { get = function(n) return n:find("playlist_name") and "My playlist" or false end }
actor_menu = { set_notification = function() end, set_msg = function() end, last_hud_msg = function() end }
psi_storm_manager = { is_started = function() end, is_finished = function() end }
function hide_hud_inventory() end
function CreateTimeEvent(_, _, _, fn) TIME_EVENT = fn end
function ResetTimeEvent() end
-- luabind classes as plain tables (methods reached as Class.Method, as the game's mods do)
CUIScriptWnd, CUIListBoxItem, CUITabControl = {}, {}, {}
function class(name)
	local env = getfenv(2)
	env[name] = setmetatable({}, { __call = function() return setmetatable({ SwitchChannel = function() end }, { __index = function() return function() end end }) end })
	return function() end
end
function super() end
sound_object = setmetatable({ s2d = 0 }, { __call = function(_, n)
	return { name = n, volume = 1, playing = function(s) return s.on or false end, play = function(s) s.on = n:find("playlist") ~= nil end,
		stop = function(s) s.on = false end, length = function() return 215000 end }
end })
function game_ini() return ini_sys end

QUIET = true
slaxml = mod("slaxml")
dxml_core = mod("dxml_core")
for _, m in ipairs({ "modxml_fix_faction_spot_size", "modxml_heli_pilot" }) do
	if read_file(GAME .. "/gamedata/scripts/" .. m .. ".script") then local x = mod(m) if x.on_xml_read then x.on_xml_read() end end
end
pda = mod("pda")
ui_pda_relations_tab = mod("ui_pda_relations_tab")
ui_pda_contacts_tab = mod("ui_pda_contacts_tab")
ui_pda_encyclopedia_tab = mod("ui_pda_encyclopedia_tab")
ui_pda_radio_tab = mod("ui_pda_radio_tab")
webui_bridge = mod("webui_bridge", REPO_SCRIPTS .. "webui_bridge.script")
webui_bridge.ensure_callbacks = function() end
webui_bridge.source = function() return SOURCE or "pda" end
webui_bridge.on = function(_, fn) MSG = fn end
QUIET = false

-- the game up to the first frame: the script, the native tabs, the rankings, the level loaded
function start_game(script)
	QUIET = true
	local W = mod("webui_pda", script or (REPO_SCRIPTS .. "webui_pda.script"))
	ui_pda_encyclopedia_tab.on_game_start()
	ui_pda_radio_tab.on_game_start()
	W.on_game_start()
	pda.calculate_rankings()
	SendScriptCallback("on_game_load")
	SendScriptCallback("actor_on_first_update")
	QUIET = false
	return W
end
function frames(n) for _ = 1, n or 1 do TIME = TIME + 16 SendScriptCallback("actor_on_update") end end
function key(bind, dis) local f = { ret_value = true } SendScriptCallback("on_before_key_press", 1, bind, dis or false, f) return f.ret_value end
function sent_types() local t = {} for _, j in ipairs(SENT) do t[#t + 1] = j:match('"type":"([^"]+)"') or "?" end SENT = {} return table.concat(t, " ") end
