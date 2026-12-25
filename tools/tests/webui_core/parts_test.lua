-- The 3D icons show a weapon with the scope, the silencer and the launcher it really has (webui_icons3d.script).
-- luajit parts_test.lua <scripts dir>
local SCRIPTS = (arg[1] or "../../../mods/webui/gamedata/scripts"):gsub("\\", "/") .. "/"
local fails = 0
local function check(c, what) if not c then fails = fails + 1 print("FAIL " .. what) end end
function printf() end
local T = 1000
function device() return { time_continual = function() return T end, width = 1920, height = 1080 } end
local conf = {
	wpn_ak = { visual = "wpn\\ak", scope_status = 2, silencer_status = 2, grenade_launcher_status = 2 },
	wpn_val = { visual = "wpn\\val", scope_status = 2, silencer_status = 1, grenade_launcher_status = 0 },
	bread = { visual = "food\\bread" },
}
ini_sys = { section_exist = function(_, s) return conf[s] ~= nil end, line_exist = function(_, s, k) return conf[s][k] ~= nil end }
function SYS_GetParam(_, s, k, d) local v = conf[s] and conf[s][k] if v == nil then return d end return v end
local objects = {}
local function weapon(id, sec, on)
	local o = { on = on or {} }
	o.section = function() return sec end
	o.weapon_scope_status = function() return conf[sec].scope_status end
	o.weapon_silencer_status = function() return conf[sec].silencer_status end
	o.weapon_grenadelauncher_status = function() return conf[sec].grenade_launcher_status end
	o.weapon_is_scope = function(s) return s.on.sc == true end
	o.weapon_is_silencer = function(s) return s.on.sl == true end
	o.weapon_is_grenadelauncher = function(s) return s.on.gl == true end
	objects[id] = o
	return o
end
level = { object_by_id = function(id) return objects[id] end }
db = { actor = {} }
local shown, calls = {}, 0
webui = setmetatable({
	preview_available = function() return true end, preview_set = function() return 1 end, preview_auto = function() end,
	model_radius = function() return 1 end,
	preview_bone_visible = function(_, key, bone, on) calls = calls + 1 shown[key] = shown[key] or {} shown[key][bone] = on end,
	preview_remove = function(_, key) shown[key] = nil end,
}, { __index = function() return function() end end })
webui_bridge = setmetatable({}, { __index = function() return function() end end })
local m = setmetatable({}, { __index = _G })
setfenv(assert(loadfile(SCRIPTS .. "webui_icons3d.script")), m)()

local ak = weapon(7, "wpn_ak", { sl = true })
weapon(8, "wpn_val")
weapon(9, "wpn_ak", { sc = true, gl = true })
local icons = m.new("v")
local function cell(k, sec, id) return { k = k, sec = sec, id = id, x = 0.1, y = 0.1, w = 0.1, h = 0.1 } end
icons:layout(0, { cell("i7", "wpn_ak"), cell("i8", "wpn_val"), cell("c1", "wpn_ak", 9), cell("shop", "wpn_ak"), cell("i5", "bread"), cell("x8", "wpn_ak") })
local function is(key, sc, sl, gl)
	local s = shown[key] or {}
	return s.wpn_scope == sc and s.wpn_silencer == sl and s.wpn_launcher == gl
end
check(is("i7", false, true, false), "only the silencer it has")
check(is("i8", false, true, false), "a silencer that is a part of the weapon stays")
check(is("c1", true, false, true), "the object by cell.id")
check(is("shop", false, false, false), "no object: nothing that comes off")
check(shown["i5"] == nil, "not a weapon: not touched")
check(is("x8", false, false, false), "the number is of another thing: not its parts")
-- an addon taken off and another put on: seen within 0.2 s, and nothing is sent while nothing changes
local before = calls
T = T + 1000 icons:update() T = T + 1000 icons:update()
check(calls == before, "nothing sent without a change")
ak.on = { sc = true }
T = T + 50 icons:update()
T = T + 250 icons:update()
check(is("i7", true, false, false), "changed on the weapon: changed in the cell")
-- an older engine without the function: no error
webui.preview_bone_visible = nil
setmetatable(webui, { __index = function(_, k) if k ~= "preview_bone_visible" then return function() end end end })
ak.on = {}
T = T + 250
check(pcall(icons.update, icons), "an older engine")
print(fails == 0 and "ok" or ("FAILED " .. fails))
os.exit(fails == 0 and 0 or 1)
