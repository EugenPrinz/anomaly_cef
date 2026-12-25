-- The checks of webui_pda.script in the pretend game: luajit checks.lua <GAME> <REPO> [3d] -> exit 1 on a failure.
GAME, REPO = arg[1], arg[2]
local HERE = arg[0]:gsub("[^/\\]+$", "")
PDA3D = arg[3] == "3d"
DBG = true
dofile(HERE .. "env.lua")
dofile(HERE .. "game.lua")

local fails, passes = 0, 0
local function check(name, ok, detail)
	if ok then passes = passes + 1 else fails = fails + 1 print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or "")) end
end
local function msgs(t) local o = {} for _, j in ipairs(SENT) do if j:find('"type":"' .. t .. '"', 1, true) then o[#o + 1] = j end end return o end
local function count(s, pat) local n = 0 for _ in s:gmatch(pat) do n = n + 1 end return n end

local W = start_game()
local errors = {}
for _, l in ipairs(LOG) do if l:find("^!") then errors[#errors + 1] = l end end
check("no errors at the start", #errors == 0, table.concat(errors, " | "))

-- the spot declarations: read at the load, with the DXML edits of the mods, includes in place
local api = {}
webui_kit_api = { register = function(e) api[e.name] = e.fn end, PERMISSIONS = {} }
QUIET = true W.on_game_start() QUIET = false -- once more, to reach the SDK functions
local function d(t) return api["pda.spot_decl"](nil, t) end
check("decl: a spot of the main file", d("ui_pda2_trader_location") and d("ui_pda2_trader_location").tex ~= nil)
check("decl: a spot of an included file (map_spots_complex.xml)", d("crlc_small") ~= false and d("crlc_small") ~= nil)
check("decl: a DXML edit of a mod applies (circle_army 24)", d("circle_army") and d("circle_army").w == 24, d("circle_army") and d("circle_army").w)
check("decl: a spot a mod adds (heli_call_site_location)", d("heli_call_site_location") ~= false or not read_file(GAME .. "/gamedata/scripts/modxml_heli_pilot.script"))

-- the hidden preload: the page says hello; nothing heavy in that frame, the map follows in slices
-- the hidden preload while the browser still starts: it waits for "ready" (else the page is not there until the next level)
CORE = "starting"
TIME_EVENT()
check("preload while the browser starts: not yet", not OPEN)
CORE = nil
webui_bridge.on_event("", "core", "ready")
check("preload once the browser is up", OPEN == true)
SENT = {}
local t0 = ms()
MSG({ type = "pda.hello" })
local hello_ms = ms() - t0
check("hello: state, tasks, marks at once", sent_types() == "pda.state pda.tasks pda.marks")
local worst = 0
for _ = 1, 60 do local t = ms() frames(1) worst = math.max(worst, ms() - t) end
local spots = msgs("pda.spots")
check("hello: the map, declarations, spots, actor follow", #msgs("pda.map") == 1 and #msgs("pda.decl") >= 1 and #spots >= 4 and #msgs("pda.actor") == 1)
local keys = {}
for _, j in ipairs(spots) do for k in j:gmatch('"k":"([^"]+)"') do keys[k] = true end check("spots: at most 60 a message", count(j, '"k":') <= 60) end
local want = 0
for _, s in ipairs(SPOTS) do if d(s.spot_type) then want = want + 1 end end
check("spots: every spot with a look is sent once", size_table(keys) == want, size_table(keys) .. " / " .. want)
check("spots: the first message clears the page", spots[1]:find('"full":true', 1, true) ~= nil)
SENT = {}

-- 2D keys
if not PDA3D then
	check("input off: the key is the engine's", key(key_bindings.kACTIVE_JOBS, true) == true and not FOCUS)
	CAPTURED = true check("another window has the keyboard: no PDA", key(key_bindings.kACTIVE_JOBS) == true and not FOCUS) CAPTURED = false
	PAUSED = true check("pause: no PDA", key(key_bindings.kACTIVE_JOBS) == true and not FOCUS) PAUSED = false
	CHARGED = false check("no charge: the key goes on to the engine", key(key_bindings.kACTIVE_JOBS) == true and not FOCUS) CHARGED = nil
	check("the PDA key opens", key(key_bindings.kACTIVE_JOBS) == false and FOCUS == true)
	MSG({ type = "pda.map_on", on = true })
	frames(5)
	check("map on after the preload: nothing sent again", #msgs("pda.spots") == 0, sent_types())
	SPOTS[2].x = SPOTS[2].x + 10
	frames(70)
	local delta = msgs("pda.spots")
	check("a moved spot: one delta", #delta == 1 and count(delta[1], '"k":') == 1 and not delta[1]:find('"full"', 1, true))
	SENT = {}
	TYPING = true
	check("typing: the inventory key is a letter", key(key_bindings.kINVENTORY) == true and FOCUS)
	check("typing: the map key is a letter", key(key_bindings.kCUSTOM20) == true and FOCUS)
	check("typing: the PDA key is a letter", key(key_bindings.kACTIVE_JOBS) == true and FOCUS)
	TYPING = false
	MSG({ type = "pda.modal", on = true })
	SENT = {}
	check("Esc with a menu: the page closes the menu", key(key_bindings.kQUIT) == false and FOCUS and sent_types() == "pda.escape")
	MSG({ type = "pda.modal", on = false })
	check("Esc without a menu: the engine's (the PDA closes)", key(key_bindings.kQUIT) == true)
	check("the key twice quickly: closed", key(key_bindings.kACTIVE_JOBS) == false and not FOCUS)
	check("... and open again", key(key_bindings.kACTIVE_JOBS) == false and FOCUS)
	check("the inventory key closes the PDA", key(key_bindings.kINVENTORY) == true and not FOCUS)
	key(key_bindings.kACTIVE_JOBS)
	-- a tab only the native PDA has, and back
	MSG({ type = "pda.native", tab = "ept_mod" })
	check("a native tab: the native window, the page away", PM.shown and PM.sec == "ept_mod" and not FOCUS)
	frames(20)
	check("it stays native", PM.shown and not FOCUS)
	PM.sec = "eptRanking"
	frames(20)
	check("a tab of the page chosen there: the page is back on it", not PM.shown and FOCUS)
	-- the page given up while open: the native PDA, and it stays native until it closes
	SendScriptCallback("on_webui_event", "pda", "failed")
	check("the page failed: the native PDA on the same tab", PM.shown and not FOCUS and not OPEN, tostring(PM.shown) .. " " .. tostring(FOCUS))
	PM.sec = "eptTasks"
	frames(20)
	check("... it stays native (a tab of the page chosen there too)", PM.shown and not FOCUS)
	PM.shown = false
	frames(10)
	check("closed; the key opens the page again (loaded anew)", key(key_bindings.kACTIVE_JOBS) == false and FOCUS and OPEN)
	-- the page crashed and loaded again while the PDA is open: it is seen again
	SendScriptCallback("on_webui_event", "pda", "crashed")
	SENT = {}
	MSG({ type = "pda.hello" })
	check("a page loaded again while open is shown (kit.visible)", (SENT[1] or ""):find('"kit.visible"', 1, true) and SENT[1]:find('"on":true', 1, true))
	frames(60)
	-- a message of another page changes nothing
	SOURCE = "evil"
	MSG({ type = "pda.task_active", id = "t5" })
	check("another page cannot set the active task", ACTIVE == "t1")
	SOURCE = nil
	MSG({ type = "pda.task_active", id = "t5" })
	check("the PDA page can", ACTIVE == "t5")
else
	SLOT = 8
	check("3d: the key is the engine's (the device comes)", key(key_bindings.kACTIVE_JOBS) == true)
	PM.shown = true
	frames(2)
	check("3d: the page is the screen of the device", SCREEN == true and not FOCUS)
	TYPING = true check("3d typing: the key passes (the engine gives it to the page)", key(key_bindings.kACTIVE_JOBS) == true) TYPING = false
	MSG({ type = "pda.native", tab = "ept_mod" })
	check("3d: a native tab gives the screen back", SCREEN == false and PM.sec == "ept_mod")
	frames(20)
	check("3d: it stays native", SCREEN == false)
	PM.sec = "eptRanking"
	frames(20)
	check("3d: back on a tab of the page", SCREEN == true)
	MSG({ type = "pda.modal", on = true })
	SENT = {}
	check("3d: Esc with a menu stays on the page", key(key_bindings.kQUIT) == false and sent_types() == "pda.escape")
	MSG({ type = "pda.modal", on = false })
	check("3d: Esc without a menu is the engine's", key(key_bindings.kQUIT) == true)
	SendScriptCallback("on_webui_event", "pda", "timeout")
	check("3d: the page never painted: the native screen", SCREEN == false)
	frames(30)
	check("3d: ... while the device stays in the hands", SCREEN == false)
	PM.shown = false
	frames(5)
	PM.shown = true
	frames(5)
	check("3d: the next time the device comes: the page again", SCREEN == true)
	PM.shown, SLOT = false, 0
	frames(10)
	check("3d: the page goes with the window", SCREEN == false)
	print(string.format("checks (3d): %d passed, %d failed", passes, fails))
	os.exit(fails == 0 and 0 or 1)
end

-- the tabs
local function get(what, extra)
	SENT = {}
	local m = { type = "pda.get", what = what }
	for k, v in pairs(extra or {}) do m[k] = v end
	MSG(m)
	frames(40)
	local o = SENT
	SENT = {}
	return o
end
local function data_of(list, what)
	for _, j in ipairs(list) do if j:find('"what":"' .. what .. '"', 1, true) then return j end end
end
local r = data_of(get("ranking"), "ranking")
check("ranking: statistics with places", r and count(r, '"caption":') >= 19 and r:find('"x":89', 1, true) ~= nil)
local top = {}
for _, j in ipairs(get("ranking.top")) do if j:find('"what":"ranking.top"', 1, true) then top[#top + 1] = j end end
check("ranking.top: in slices of 20, a last one with me", #top >= 5 and top[#top]:find('"done":true', 1, true) ~= nil and top[#top]:find('"me":', 1, true) ~= nil)
local rel = data_of(get("relations"), "relations")
check("relations: 9 columns of 10 cells", rel and count(rel, '"name":') >= 9 and count(rel, '"t":') == 90, rel and count(rel, '"t":'))
check("relations: the companions with hints", rel and count(rel, '"hint":') == 2)
local reln = data_of(get("relations", { numbers = true }), "relations")
check("relations: numbers", reln and reln:find('"t":"5000"', 1, true) ~= nil)
local con = data_of(get("contacts"), "contacts")
check("contacts: the known ones only, by default", con and count(con, '"icon":') == 4 and con:find('"known":true', 1, true), con and count(con, '"icon":'))
MSG({ type = "pda.opt", name = "contacts_known", on = false })
con = data_of(get("contacts"), "contacts")
check("contacts: all in the radius when switched", con and count(con, '"icon":') == NEAR, con and count(con, '"icon":'))
check("the option is saved for the native tab too", CFG["pda_contacts/check_show_known"] == false and SAVED)
local news = get("logs", { from = 0 })
check("logs: the registry as it is, 500 a message", #news == 1 and count(news[1], '"i":') == 500 and news[1]:find('"from":0', 1, true))
news = get("logs", { from = 1199 })
check("logs: from the last one: one", count(news[1], '"i":') == 1)
news = get("logs", { from = 1200 })
check("logs: nothing new: an empty list", news[1]:find('"list":[]', 1, true) ~= nil)
check("logs: the days", data_of(get("logs.days"), "logs.days"):find('"first":[2012,5,1]', 1, true) ~= nil)
ui_pda_encyclopedia_tab.unlock_all_articles()
ui_pda_encyclopedia_tab.unlock_all_notes()
local enc = data_of(get("encyclopedia"), "encyclopedia")
check("encyclopedia: categories and articles", enc and count(enc, '"articles":') >= 8 and count(enc, '"id":') > 100, enc and count(enc, '"articles":'))
local art = data_of(get("article", { id = "encyclopedia_locations_cordon" }), "article")
check("an article: its text and picture", art and art:find('"image":"encyclopedia_locations_cordon_image"', 1, true) and #art > 400)
check("an unknown article: nothing", data_of(get("article", { id = "../x" }), "article") == nil)
local function radio(act) SENT = {} MSG({ type = "pda.radio", act = act }) local j = SENT[#SENT] or "" SENT = {} return j end
check("radio: start", radio("r_start"):find('"on":true', 1, true))
check("radio: channel 2", radio("ch2"):find('"ch":2', 1, true))
check("radio: an unknown action does nothing", radio("os.execute") == "")
check("player: start (the radio goes off)", radio("p_start"):find('"on":false', 1, true) and true)
check("player: what plays", radio("p_loop"):find('"playing":', 1, true) ~= nil)

-- the frames while open: nothing over the budget by far
local open_worst = 0
for _ = 1, 120 do local t = ms() frames(1) open_worst = math.max(open_worst, ms() - t) end
print(string.format("hello %.1f ms, the worst frame after it %.1f ms, the worst frame while open %.1f ms", hello_ms, worst, open_worst))
-- the times are reported, not checked: a build or anything else on the machine makes them jump
if hello_ms > 10 or worst > 15 or open_worst > 15 then print("SLOW (not a failure; repeat on an idle machine)") end
errors = {}
-- the lines of the failures the checks above caused on purpose are not errors
for _, l in ipairs(LOG) do if l:find("^!") and not l:find("the page failed", 1, true) and not l:find("the page crashed", 1, true) then errors[#errors + 1] = l end end
check("no errors in the log", #errors == 0, table.concat(errors, " | "))
print(string.format("checks (2d): %d passed, %d failed", passes, fails))
os.exit(fails == 0 and 0 or 1)
