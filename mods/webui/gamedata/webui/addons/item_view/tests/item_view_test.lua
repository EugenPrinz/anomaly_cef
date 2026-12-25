-- webui_item_view.script (the real one, with the real webui_bridge) over a fake engine; the configs and the scripts
-- utils_item / utils_ui / inventory_upgrades are the game's own, only read.
--   luajit item_view_test.lua <mod scripts dir> <game gamedata dir> [state.json: the state of the things, for the mock]
local SCRIPTS, GAME, DUMP = arg[1]:gsub("\\", "/") .. "/", arg[2]:gsub("\\", "/") .. "/", arg[3]
local fails, passed, LOG = 0, 0, {}
local function check(c, what) if c then passed = passed + 1 else fails = fails + 1 print("FAIL " .. what) end end
function printf(fmt, ...)
	local p, i = { ... }, 0
	local s = tostring(fmt):gsub("%%s", function() i = i + 1 return tostring(p[i]) end)
	LOG[#LOG + 1] = s
	if os.getenv("VERBOSE") then print(s) end
end
printdbg, printe = function() end, printf
function callstack() end

---------------------------------------------------------------------------------------------------------------------
-- ltx
local function trim(s) return (s:gsub("^%s+", ""):gsub("%s+$", "")) end
local function new_ini(files)
	local secs = {}
	local function load(path)
		local f = io.open(path, "rb")
		if not f then return end
		local text, sec = f:read("*a"), nil
		f:close()
		for line in text:gmatch("[^\r\n]+") do
			line = trim(line:gsub(";.*$", ""):gsub("//.*$", ""))
			local inc = line:match('^#include%s+"(.-)"')
			local name, parents = line:match("^%[([^%]]+)%]%s*:?%s*(.*)$")
			if inc and not inc:find("*", 1, true) then
				load(path:match("^(.*/)") .. inc:gsub("\\", "/"))
			elseif name then
				sec = { parents = {}, v = {} }
				secs[trim(name):lower()] = sec
				for p in parents:gmatch("[^,%s]+") do sec.parents[#sec.parents + 1] = p:lower() end
			elseif sec and line ~= "" then
				local k, v = line:match("^([^=]-)%s*=%s*(.*)$")
				sec.v[trim(k or line)] = v and v:gsub('^"(.*)"$', "%1") or ""
			end
		end
	end
	for _, p in ipairs(files) do load(p) end
	local function get(s, k, deep)
		local t = s and secs[tostring(s):lower()]
		if not t or (deep or 0) > 12 then return nil end
		if t.v[k] ~= nil then return t.v[k] end
		for i = #t.parents, 1, -1 do
			local v = get(t.parents[i], k, (deep or 0) + 1)
			if v ~= nil then return v end
		end
	end
	local ini = {}
	function ini:line_count() return 0 end
	function ini:section_exist(s) return secs[tostring(s):lower()] ~= nil end
	function ini:line_exist(s, k) return get(s, k) ~= nil end
	function ini:r_string_ex(s, k, d) local v = get(s, k) if v == nil or v == "" then return d end return v end
	function ini:r_float_ex(s, k, d) return tonumber((tostring(get(s, k) or ""):match("^[%+%-%.%d]+") or ""):gsub("^%+", "") .. "") or d end
	function ini:r_bool_ex(s, k, d) local v = get(s, k) if v == nil then return d end return v == "true" or v == "on" or v == "1" end
	function ini:r_u32(s, k) return math.floor(self:r_float_ex(s, k) or 0) end
	return ini
end
local ITEMS = GAME .. "configs/items/"
ini_sys = new_ini({ GAME .. "configs/defines.ltx", ITEMS .. "weapons/base.ltx", ITEMS .. "weapons/addon_scopes.ltx", ITEMS .. "weapons/w_ak74.ltx",
	ITEMS .. "weapons/w_ak74u.ltx", ITEMS .. "weapons/w_aks74u.ltx", ITEMS .. "weapons/w_lr300.ltx", ITEMS .. "weapons/w_abakan.ltx",
	ITEMS .. "weapons/w_fort.ltx", ITEMS .. "weapons/upgrades/w_ak74_up.ltx", ITEMS .. "weapons/upgrades/w_lr300_up.ltx",
	ITEMS .. "weapons/upgrades/w_abakan_up.ltx", ITEMS .. "weapons/upgrades/w_fort_up.ltx",
	ITEMS .. "weapons/upgrades/w_aks74u_up.ltx", ITEMS .. "weapons/upgrades/w_ak74u_up.ltx",
	ITEMS .. "items/items_attachments.ltx", ITEMS .. "items/items_ammo.ltx", ITEMS .. "items/items_repair.ltx",
	ITEMS .. "items/items_tools.ltx", ITEMS .. "items/items_upgrades.ltx", ITEMS .. "weapons/weapon_ammo.ltx", ITEMS .. "weapons/weapon_addons.ltx",
	ITEMS .. "items/items_artefacts.ltx", ITEMS .. "items/items_food.ltx",
	ITEMS .. "items/items_drink.ltx", ITEMS .. "items/items_medical.ltx", ITEMS .. "items/items_drugs.ltx", ITEMS .. "items/items_parts.ltx",
	ITEMS .. "items/items_devices.ltx", ITEMS .. "items/items_letters.ltx", ITEMS .. "weapons/m_f1.ltx", ITEMS .. "weapons/m_knife.ltx", ITEMS .. "outfits/base.ltx", ITEMS .. "outfits/o_novice.ltx",
	ITEMS .. "outfits/o_helmet.ltx", ITEMS .. "outfits/upgrades/upgrade_presets.ltx", ITEMS .. "outfits/upgrades/up_novice_1.ltx",
	ITEMS .. "outfits/upgrades/up_helm_resp_1.ltx", GAME .. "configs/creatures/damages.ltx", GAME .. "configs/creatures/actor.ltx", ITEMS .. "weapons/weapon_silencers.ltx", ITEMS .. "weapons/weapon_scopes.ltx" })
function ini_file(name)
	if name:find("stalkers_upgrade_info") then return new_ini({ GAME .. "configs/misc/stalkers_upgrade_info.ltx" }) end
	if name:find("item_upgrades") then return ini_sys end
	return new_ini({ GAME .. "configs/" .. name:gsub("\\", "/") })
end

-- the texts
local TEXT = {}
for _, f in ipairs({ "st_items_weapons", "st_items_attachments", "st_items_ammo", "st_items_upgrade", "st_items_upgrades", "st_items_tools",
	"st_items_repair", "ui_st_inventory", "ui_st_upgrades", "st_upgrades", "ui_st_other", "ui_st_screen", "ui_st_workshop",
	"st_items_weapons_upgrades", "st_upgrades_desc", "st_items_outfit", "st_items_artefacts", "st_items_consumable", "st_items_medical",
	"st_items_parts", "st_items_devices", "st_items_letters", "st_items_explosive", "ui_st_outfit", "ui_st_mm", "st_items_weapons_addons" }) do
	local h = io.open(GAME .. "configs/text/rus/" .. f .. ".xml", "rb")
	if h then
		for id, t in h:read("*a"):gmatch('<string id="([^"]+)">%s*<text[^>]*>(.-)</text>') do TEXT[id] = t end
		h:close()
	end
end
TEXT.ui_st_webui_item_view_lang = "ru"
game = { translate_string = function(s) return TEXT[s] or s end }

---------------------------------------------------------------------------------------------------------------------
-- the globals of the game
local T = 1000
function time_global() return T end
AC_ID = 0
clsid = setmetatable({}, { __index = function(_, k) return k end })
function odd(x) return x % 2 == 1 end
local function split(s, sep) local t = {} for w in tostring(s or ""):gmatch("[^" .. (sep or ",") .. "]+") do t[#t + 1] = trim(w) end return t end
str_explode = split
function parse_names(s) return split(s, ",%s") end
function parse_list(ini, s, k, key)
	local t = parse_names(ini:r_string_ex(s, k) or "")
	if key then local r = {} for _, v in ipairs(t) do r[v] = true end return r end
	return t
end
function t2k_table(t) return t end
function dup_table(t) if type(t) ~= "table" then return t end local r = {} for k, v in pairs(t) do r[k] = dup_table(v) end return r end
function empty_table(t) for k in pairs(t) do t[k] = nil end return t end
function parse_func(sec, param, ...) end
utils_data = { read_from_ini = function(ini, s, k, typ, d)
	if typ == "float" then return ini:r_float_ex(s, k, d) end
	return ini:r_string_ex(s, k, d)
end, CTime_to_table = function() end, CTime_from_table = function() end }
local KINDS = { scope = { ["1p29"] = 1, kobra = 1, ps01 = 1, wpn_addon_scope = 1, wpn_addon_scope_susat = 1 }, sil = {}, gl = { wpn_addon_grenade_launcher = 1, wpn_addon_grenade_launcher_m203 = 1 } }
local function cls_of(sec) return ini_sys:r_string_ex(sec, "class") or "" end
function IsItem(kind, sec, obj)
	sec = obj and obj:section() or sec
	if kind == "sil" then return tostring(sec):find("^wpn_sil") ~= nil end
	local c, k = cls_of(sec), ini_sys:r_string_ex(sec, "kind") or ""
	if kind == "outfit" then return c == "E_STLK" or c == "EQU_STLK" end
	if kind == "helmet" then return c == "E_HLMET" end
	if kind == "artefact" then return c == "ARTEFACT" or c == "SCRPTART" end
	if kind == "consumable" then return c == "II_FOOD" end
	if kind == "fake_ammo_wpn" then return ini_sys:r_bool_ex(split(ini_sys:r_string_ex(sec, "ammo_class") or "")[1], "fake_ammo") end
	if kind == "part" then return k == "i_part" end
	if kind == "multiuse" then local n = ini_sys:r_float_ex(sec, "max_uses") return c == "II_FOOD" and ini_sys:r_bool_ex(sec, "use_condition") and n and n > 1 and n or nil end
	return KINDS[kind] and KINDS[kind][sec] ~= nil or false
end
function IsOutfit(o) return IsItem("outfit", nil, o) end
function IsHeadgear(o) return IsItem("helmet", nil, o) end
function IsArtefact(o) return IsItem("artefact", nil, o) end
function IsGrenade(o) return o:section():find("^grenade") ~= nil end
function SYS_GetParam(typ, sec, k, d)
	if typ == 0 then return ini_sys:r_string_ex(sec, k) or d elseif typ == 1 then return ini_sys:r_bool_ex(sec, k) end
	return ini_sys:r_float_ex(sec, k) or d
end
function is_not_empty(t) return type(t) == "table" and next(t) ~= nil end
function is_empty(t) return not is_not_empty(t) end
function size_table(t) local n = 0 for _ in pairs(t) do n = n + 1 end return n end
function clamp(v, a, b) return math.max(a, math.min(b, v)) end
BoneID = { bip01_spine = "bip01_spine", bip01_head = "bip01_head" }
HitTypeID = setmetatable({}, { __index = function(_, k) return k end })
function IsWeapon(o) return o and o.kind == "weapon" or false end
function IsMelee(o) return o and o:section():find("knife") ~= nil or false end
function IsAmmo(o) return o and o.kind == "ammo" or false end
ui_options = { get = function() return false end }
param_noop = function() end
local INFO, EVENTS = {}, {}
function has_alife_info(i) return INFO[i] == true end
function GetEvent(k) return EVENTS[k] end
local npc = nil
function get_speaker() return npc end
function get_story_object() end
xr_logic = { parse_condlist = function(_, _, _, s) return s end, pick_section_from_condlist = function(_, _, s) return s end }
DIK_keys = { DIK_NEXT = 209 }
script_attachment_type = { CamAttached = 7 }
actor_menu = { set_msg = function() end }
sound_object = setmetatable({ s2d = 2 }, { __call = function() return { play = function() end } end })
local cbs = {}
function RegisterScriptCallback(n, fn) cbs[n] = cbs[n] or {} table.insert(cbs[n], fn) end
function UnregisterScriptCallback() end
function AddScriptCallback() end
function SendScriptCallback(n, ...) for _, fn in ipairs(cbs[n] or {}) do fn(...) end end
local function V(x, y, z)
	local v = { x = x or 0, y = y or 0, z = z or 0 }
	function v:set(a) self.x, self.y, self.z = a.x, a.y, a.z return self end
	function v:mad(d, k) self.x, self.y, self.z = self.x + d.x * k, self.y + d.y * k, self.z + d.z * k return self end
	return v
end
vector = V
function fcolor() return { set = function(s) return s end } end
function device() return { width = 2560, height = 1440, f_time_delta = 0.008, cam_pos = V(5, 1, 5), cam_right = V(1, 0, 0), cam_top = V(0, 1, 0), cam_dir = V(0, 0, 1), time_continual = function() return T end } end
local LIGHTS = 0
function script_light() LIGHTS = LIGHTS + 1 return { set_position = function() end, update = function() end } end
local CONSOLE = {}
function get_console() return { get_bool = function() return false end, execute = function(_, s) CONSOLE[#CONSOLE + 1] = s end } end

---------------------------------------------------------------------------------------------------------------------
-- the things
local OBJ, NEXT, LATER = {}, 100, {}
local function after(fn) LATER[#LATER + 1] = fn end
local actor = { money_ = 20000, atts = {}, slots = {} }
local function drop(o) OBJ[o.id_] = nil for i, x in pairs(actor.slots) do if x == o then actor.slots[i] = nil end end SendScriptCallback("actor_on_item_drop", o) end
local function give(sec, kind, n)
	NEXT = NEXT + 1
	local o = { id_ = NEXT, sec = sec, kind = kind or "item", n = n or 1, ups = {}, on = {}, mag = kind == "weapon" and 12 or nil }
	OBJ[NEXT] = o
	function o:id() return self.id_ end
	function o:section() return self.sec end
	function o:name() return self.sec .. self.id_ end
	function o:clsid() return self.kind end
	function o:parent() return db.actor end
	function o:condition() return self.cond_ or 0.82 end
		function o:cost() return ini_sys:r_float_ex(self.sec, "cost") or 0 end
		function o:get_remaining_uses() return self.uses_ or 1 end
		-- the armor as CCustomOutfit / CHelmet: the section + the upgrades; the protections times the condition
		local HIT = { Burn = "burn_protection", Shock = "shock_protection", ChemicalBurn = "chemical_burn_protection", Radiation = "radiation_protection",
			Telepatic = "telepatic_protection", Wound = "wound_protection", Strike = "strike_protection", Explosion = "explosion_protection" }
		function o:cast_CustomOutfit()
			local c, me = {}, self
			local function sum(k) local v = ini_sys:r_float_ex(me.sec, k) or 0 for _, u in ipairs(me.ups) do v = v + (ini_sys:r_float_ex(ini_sys:r_string_ex(u, "section"), k) or 0) end return v end
			local function second(s, k) return tonumber(split(s and ini_sys:r_string_ex(s, k) or "")[2]) or 0 end
			c.bIsHelmetAvaliable = ini_sys:r_bool_ex(self.sec, "helmet_avaliable") and true or false
			c.m_additional_weight = sum("additional_inventory_weight")
			function c:get_artefact_count() return sum("artefact_count") end
			function c:GetDefHitTypeProtection(k) return sum(HIT[k]) * me:condition() end
			function c:GetBoneArmor(b)
				local v = second(ini_sys:r_string_ex(me.sec, "bones_koeff_protection"), b)
				for _, u in ipairs(me.ups) do v = v + second(ini_sys:r_string_ex(ini_sys:r_string_ex(u, "section"), "bones_koeff_protection_add"), b) end
				return v
			end
			return c
		end
		o.cast_Helmet = o.cast_CustomOutfit
	function o:weight()
		local w = ini_sys:r_float_ex(self.sec, "inv_weight", 1)
		for _, u in ipairs(self.ups) do w = w + (ini_sys:r_float_ex(ini_sys:r_string_ex(u, "section"), "inv_weight") or 0) end
		for _, a in pairs(self.on) do w = w + (ini_sys:r_float_ex(a, "inv_weight") or 0) end
		return w
	end
	function o:ammo_get_count() return self.n end
	local function st(k) return function(s) return tonumber(ini_sys:r_string_ex(s.sec, k)) or 0 end end
	o.weapon_scope_status, o.weapon_silencer_status, o.weapon_grenadelauncher_status = st("scope_status"), st("silencer_status"), st("grenade_launcher_status")
	function o:weapon_is_scope() return self:weapon_scope_status() == 1 or self.on.sc ~= nil end
	function o:weapon_is_silencer() return self:weapon_silencer_status() == 1 or self.on.sl ~= nil end
	function o:weapon_is_grenadelauncher() return self:weapon_grenadelauncher_status() == 1 or self.on.gl ~= nil end
	function o:cast_Weapon()
		return { GetScopeName = function() return ini_sys:r_string_ex(ini_sys:r_string_ex(self.sec, "scopes_sect") or "", "scope_name") or ini_sys:r_string_ex(self.sec, "scope_name") end,
			GetSilencerName = function() return ini_sys:r_string_ex(self.sec, "silencer_name") end,
			GetGrenadeLauncherName = function() return ini_sys:r_string_ex(self.sec, "grenade_launcher_name") end }
	end
	function o:weapon_addon_attach(a) local s = a.sec local slot = IsItem("scope", s) and "sc" or IsItem("sil", s) and "sl" or "gl"
		after(function() self.on[slot] = s drop(a) end) end
	function o:weapon_addon_detach(s) after(function() for k, v in pairs(self.on) do if v == s then self.on[k] = nil end end give(s) end) end
	function o:iterate_installed_upgrades(fn) for _, u in ipairs(self.ups) do fn(u) end end
	function o:get_ammo_in_magazine() return self.mag end
	function o:get_ammo_type() return 0 end
	function o:force_unload_magazine() local m = self.mag if m > 0 then self.mag = 0 give("ammo_5.45x39_fmj", "ammo", m) end end
	function o:install_upgrade(u)
		local s = ini_sys:r_string_ex(u, "section")
		if inventory_upgrades.precondition_functor_a(nil, s) ~= 0 then return false end
		self.ups[#self.ups + 1] = u
		inventory_upgrades.effect_functor_a(nil, s, 0)
		return true
	end
	SendScriptCallback("actor_on_item_take", o)
	return o
end
local function clone(o, sec) after(function() drop(o) after(function() local n = give(sec, "weapon") n.ups, n.on, n.mag = o.ups, o.on, o.mag end) end) end
item_weapon = {
	clear_cache = function() end,
	attach_scope = function(item, w)
		local parent = ini_sys:r_string_ex(w.sec, "parent_section")
		if parent ~= w.sec or not ini_sys:section_exist(parent .. "_" .. item.sec) then return end
		clone(w, parent .. "_" .. item.sec) drop(item)
	end,
	menu_scope = function(w) local p = ini_sys:r_string_ex(w.sec, "parent_section") return p and p ~= w.sec and "x" or nil end,
	detach_scope = function(w) local p = ini_sys:r_string_ex(w.sec, "parent_section") give(w.sec:sub(#p + 2)) clone(w, p) end,
}
level = { present = function() return true end, object_by_id = function(id) return OBJ[id] end, name = function() return "l" end }
function alife() return nil end
function alife_object() end
local ZERO_BONE = false
db = { storage = {}, actor = actor }
function actor:id() return 0 end
function actor:money() return self.money_ end
function actor:give_money(n) self.money_ = self.money_ + n end
function actor:iterate_inventory(fn) local ids = {} for id in pairs(OBJ) do ids[#ids + 1] = id end table.sort(ids) for _, id in ipairs(ids) do fn(self, OBJ[id]) end end
function actor:item_in_slot(i) return self.slots[i] end
function actor:is_on_belt(o) return o.belt_ == true end
function actor:active_item() return self.slots[2] end
function actor:object(sec) for _, o in pairs(OBJ) do if o.sec == sec then return o end end end
function actor:hide_weapon() self.hidden = true end
function actor:restore_weapon() self.hidden = false end
function actor:add_attachment(name, visual)
	local a = { visual = visual, vis = {}, n = 0 }
	local ids = { wpn_body = 0, wpn_scope = 3, wpn_silencer = 4, wpn_launcher = 5, magazin = 2 }
	function a:set_type(t) self.type = t end
	function a:set_origin() end
	function a:set_rotation(h, p, b) self.rot = { h, p, b } self.n = self.n + 1 end
	function a:set_scale(k) self.scale = k end
	function a:set_position(x, y, z) self.pos = { x, y, z } end
	function a:bone_id(n) return ids[n] or 65535 end
	function a:bone_transform() return { i = V(1, 0, 0), j = V(0, 1, 0), k = V(0, 0, 1), c = V(0, 0, 0) } end
	function a:bone_position(id) return id == 3 and V(0, 0.26, 0.05) or id == 4 and V(0, 0.218, 0.62) or id == 2 and V(0, 0.05, 0.23) or V(0, 0, 0) end
	function a:set_bone_visible(id, on) self.vis[id] = on end
	self.atts[name] = a
	return a
end
function actor:remove_attachment(name) self.atts[name] = nil end

---------------------------------------------------------------------------------------------------------------------
-- the engine's webui
function bit_or(a) return a end
FS = { FS_ListFiles = 1, FS_RootOnly = 4 }
function getFS() return { file_list_open_ex = function() return { Size = function() return 0 end } end } end
function exec_console_cmd() end
ui_events, key_bindings = {}, setmetatable({}, { __index = function() return 0 end })
function bind_to_dik() return 0 end
function dik_to_keyname() return "" end
axr_main = { config = { r_value = function() return "web" end, w_value = function() end, save = function() end } }
function class(name) local env = getfenv(2) env[name] = {} return function() end end
CUIScriptWnd = {}
function CreateTimeEvent() end
local W = { views = {}, focused = nil, perm = {}, sent = {}, calls = {}, sync = false }
local PV = { on = nil, bones = {} }
local function call(n) return function(...) W.calls[#W.calls + 1] = { n, ... } end end
webui = {
	state = function() return "ready" end, available = function() return true end, last_error = function() return "" end,
	mode = function() return "web" end, window_mode = function() return "web" end, window_page = function() return "addons/item_view/item_view.html" end,
	route = function(id) return id == "item.view" and "addons/item_view/item_view.html" or "" end,
	is_open = function(v) return W.views[v] ~= nil end, open = function(v, p) W.views[v] = { page = p, hud = true } return true end,
	close = function(v) W.views[v] = nil end, menu = function() end, keep_esc = function() end,
	hidden = function(v, on) if W.views[v] then W.views[v].hidden = on end end, hud = function(v, on) if W.views[v] then W.views[v].hud = on end end,
	focus = function(v, on) if on then W.focused = v elseif W.focused == v then W.focused = nil end end,
	is_focused = function(v) return W.focused == v end, focused = function() return W.focused or "" end,
	views = function() return "[]" end, addons = function() return "[]" end, in_menu = function() return false end, debug = function() return false end,
	send = function(v, json) W.sent[#W.sent + 1] = { v, json } end,
	source = function() return "item_view" end, view_addon = function() return "item_view" end,
	permission_state = function(_, p) return W.perm[p] or "on" end, set_permission = function() end,
	frame_sync = function(_, on) W.sync = on end, set_dof = call("dof"), restore_dof = call("undof"), paint_mode = function() return "gpu" end,
	stats = function() return '{"mode":"gpu","paints":120,"paint_ms":0.4,"main_ms":1.1}' end,
	model_radius = function(v) return v:find("^dynamics") and 0.5 or 0 end, model_size = function() return V(0.08, 0.3, 0.95) end, model_center = function() return V(0, 0.13, 0.21) end,
}
local STUDIO = {
	preview_available = function() return true end, preview_status = function() return "on" end,
	preview_set = function(_, k, vis) PV.on, PV.bones = vis, {} return 0 end,
	preview_place = function(_, _, x, y, w, h) PV.rect = { x, y, w, h } end, preview_rotate = function(_, _, h, p, b) PV.rot = { h, p, b } end,
	preview_light = function(_, _, k) PV.light = k end, preview_remove = function() PV.on = nil end, preview_clear = function() PV.on = nil end,
}
local FULL = { preview_camera = function(_, _, d, x, y) PV.cam = { d, x, y } end, preview_bone_visible = function(_, _, b, on) PV.bones[b] = on end }
local function engine_has(...) for _, s in ipairs({ STUDIO, FULL }) do for k in pairs(s) do webui[k] = nil end end for _, s in ipairs({ ... }) do for k, v in pairs(s) do webui[k] = v end end end

local function mod(name, path)
	local m = setmetatable({}, { __index = _G })
	_G[name] = m
	setfenv(assert(loadfile((path or SCRIPTS) .. name .. ".script")), m)()
	return m
end
local nothing = function() return 1 end
utils_xml = setmetatable({}, { __index = function() return nothing end })
GetARGB, vector2, Frect = nothing, nothing, nothing
function CScriptXmlInit() return setmetatable({}, { __index = function() return nothing end }) end
mod("webui_bridge")
webui_bridge.ensure_callbacks = function() end
mod("utils_item", GAME .. "scripts/")
mod("inventory_upgrades", GAME .. "scripts/")
mod("utils_ui", GAME .. "scripts/")
mod("webui_item_view").on_game_start()

---------------------------------------------------------------------------------------------------------------------
local VIEW = "item_view"
local function says(t, seq) t.type = "item_view." .. t.type webui_bridge.on_message(VIEW, webui_bridge.json_encode(t), seq or 0) end
local function got(kind) for i = #W.sent, 1, -1 do local m = webui_bridge.json_decode(W.sent[i][2]) if m.type == "item_view." .. kind then return m, W.sent[i][2] end end end
local function frames(ms) for _ = 1, ms / 20 do T = T + 20 local l = LATER LATER = {} for _, f in ipairs(l) do f() end SendScriptCallback("actor_on_update") end end
local function key() SendScriptCallback("on_key_press", 209) end
local function slot(w, id) for _, s in ipairs(w.slots or {}) do if s.id == id then return s end end end
local function stat(rows, id) for _, s in ipairs(rows) do if s.id == id then return s.value end end end
local function near(a, b, e) return a and b and math.abs(a - b) < (e or 1e-3) end

local ak = give("wpn_ak74", "weapon")
actor.slots[2] = ak
local fort = give("wpn_fort", "weapon")
give("wpn_lr300", "weapon")
local kobra, pso = give("kobra"), give("ps01")
local sil = give(ini_sys:r_string_ex("wpn_ak74", "silencer_name"))
give("ammo_5.45x39_fmj", "ammo", 47) give("ammo_5.45x39_fmj", "ammo", 60) give("ammo_5.45x39_ap", "ammo", 20)
ak.ups = { "up_firsta_ak74", "up_secona_ak74" }

-- 1. open: the engine without the new functions of the studio -> the model of the HUD pass
engine_has(STUDIO)
key()
check(W.views[VIEW] and W.focused == VIEW, "Page Down opens the page with the input")
check(actor.hidden, "the hands are away")
check(got("item") == nil, "nothing is sent before the page is ready")
says({ type = "ready" })
local w, raw = got("item")
check(w.gun and w.kind == "weapon" and w.cost > 0 and #w.desc > 20, "the common part: the kind, the price, the description")
check(got("shown").lang == "ru", "the language of the game")
check(w and w.id == ak.id_, "the weapon in the hands first")
local L = got("items").list
local function entry(sec) for _, e in ipairs(got("items").list) do if e.sec == sec then return e end end end
check(L[1].slot == 2 and L[1].sec == "wpn_ak74" and L[2].kind == "weapon" and L[3].kind == "weapon", "the weapons first, the slots before the backpack")
check(entry("ammo_5.45x39_fmj").n == 107 and entry("ammo_5.45x39_fmj").kind == "ammo", "the boxes of one ammo are one pile")
check(entry("kobra").kind == "addon" and entry("kobra").n == nil, "a scope is an addon")
local st = got("stage")
check(st.backend == "hud" and #st.backends == 2, "old studio: hud, fit offered")
check(near(st.tan, math.tan(math.rad(41.5))), "the lens of the hud")
check(actor.atts.webui_item_view and actor.atts.webui_item_view.vis[4] == false, "no silencer: its bone is hidden")
check(actor.atts.webui_item_view_probe == nil, "the probe is gone")
check(near(st.anchors.sc.y, 0.13) and near(st.anchors.sl.z, 0.41), "the anchors come from the bones")
check(st.anchors.mag and near(st.anchors.mag.y, -0.08) and near(st.anchors.mag.z, 0.02), "the magazine stands on its bone")
check(st.anchors.gl ~= nil and near(st.anchors.gl.z, 0.373), "a bone at zero: the launcher takes fire_point2 (" .. tostring(st.anchors.gl.z) .. ")")
check(LIGHTS == 0, "no light before a frame") frames(20) check(LIGHTS == 3, "the rig of the hud")

-- 2. the numbers: the section + the upgrades
check(near(stat(w.stats, "recoil"), 0.545 - 0.093 - 0.046), "recoil with two upgrades: " .. tostring(stat(w.stats, "recoil")))
check(near(stat(w.stats, "accuracy"), 0.35), "accuracy in degrees")
check(near(stat(w.stats, "weight"), 3.7), "weight 3.3 + .25 + .15: " .. tostring(stat(w.stats, "weight")))
local sc = slot(w, "sc")
check(sc and #sc.options == 3 and sc.on == nil, "three scopes fit")
for _, o in ipairs(sc.options) do
	if o.sec == "kobra" then check(o.have == 1 and o.id == kobra.id_ and near(stat(o.after, "weight"), 4.1), "kobra: +0.4 kg " .. tostring(stat(o.after, "weight"))) end
	if o.sec == "1p29" then check(o.have == 0 and o.id == nil, "1p29 is not in the backpack") end
end
check(slot(w, "gl") == nil, "no place for a launcher (status 0)")
check(#w.mag.ammo == 3 and w.mag.ammo[1].have == 107, "the rounds of both boxes")
local n_up, inst, view = 0, 0, 0
for _, u in ipairs(w.upgrades) do n_up = n_up + 1 if u.state == "installed" then inst = inst + 1 end if u.state == "view" then view = view + 1 end end
check(n_up >= 10 and inst == 2 and view > 0, "the upgrades: " .. n_up .. ", " .. inst .. " installed, only to look at: " .. view)
check(w.mechanic == nil and w.upgrades[1].price == nil, "no mechanic: no price")

-- 3. the camera: with the frame of the page
says({ type = "cam", yaw = 0, pitch = 0, dist = 2, px = 0.1, py = 0 }, 5)
local att = actor.atts.webui_item_view
check(att.pos == nil, "waits for its frame") check(W.sync, "the frames wait for the camera")
webui_bridge.on_frame(VIEW, 5)
check(att.pos ~= nil, "applied with the frame")
says({ type = "cam", yaw = 0, pitch = 0, dist = 2, px = 0.1, py = 0 }, 0)
check(near(att.scale, 0.5) and near(att.pos[1], 0.05) and att.pos[3] == 1, "dist 2: half size at 1 m")
says({ type = "cam", yaw = 0 / 0, pitch = 0, dist = 2, px = 0, py = 0 }, 0)
says({ type = "cam", yaw = "x", dist = {} }, 0)
check(near(att.scale, 0.5), "a broken camera is dropped")

-- 4. a silencer on and off
says({ type = "attach", slot = "sl", id = sil.id_ }) frames(400)
w = got("item")
check(got("result").ok and slot(w, "sl").on ~= nil, "the silencer is on")
check(actor.atts.webui_item_view.vis[4] == true, "its bone shows")
check(stat(slot(w, "sl").on.after, "weight") < stat(w.stats, "weight"), "without it: lighter")
says({ type = "attach", slot = "sl", id = pso.id_ }) check(got("result").why == "occupied", "the place is taken")
says({ type = "detach", slot = "sl" }) frames(400)
check(got("result").op == "detach" and got("result").ok and slot(got("item"), "sl").on == nil, "the silencer is off")

-- 5. a scope: the game replaces the weapon
local old = ak.id_
says({ type = "attach", slot = "sc", id = kobra.id_ }) frames(600)
w = got("item")
check(w.sec == "wpn_ak74_kobra" and w.id ~= old and got("items").cur == w.id, "the new weapon is followed: " .. w.sec)
check(got("result").ok, "the scope is on")
check(slot(w, "sc").on.sec == "kobra" and near(stat(slot(w, "sc").on.after, "weight"), 3.7), "off: 3.7 kg again")
check(got("stage").visual:find("kobra") ~= nil and got("stage").same == true, "its model, the look stays")
says({ type = "detach", slot = "sc" }) frames(600)
w = got("item")
check(w.sec == "wpn_ak74" and got("result").ok, "the scope is off")
says({ type = "attach", slot = "sc", id = 9999 }) check(got("result").why == "gone", "a thing that is not there")
says({ type = "attach", slot = "zz", id = pso.id_ }) check(got("result").ok == false, "a place that is not there")

-- 6. unload
says({ type = "unload" }) frames(200) check(got("result").op == "unload" and got("result").ok and got("item").mag.count == 0, "unloaded")
says({ type = "unload" }) check(got("result").why == "empty", "empty already")

-- 7. upgrades: only with a mechanic
says({ type = "upgrade", section = "up_firste_ak74" }) check(got("result").why == "mechanic", "no mechanic: no upgrade")
npc = { section = function() return "bar_visitors_stalker_mechanic" end, is_talking = function() return true end, character_name = function() return "Mechanic" end, id = function() return 7 end }
for i = 1, 3 do INFO["bar_visitors_stalker_mechanic_upgrade_tier_" .. i] = true end
frames(1200) SendScriptCallback("actor_on_item_take") frames(300)
w = got("item")
check(w.mechanic == "Mechanic", "the mechanic is seen")
local ready, blocked
for _, u in ipairs(w.upgrades) do if u.state == "ready" then ready = ready or u end if u.state == "blocked" then blocked = u end end
check(ready and ready.price > 0, "something can be put: " .. tostring(ready and ready.sec))
if blocked then says({ type = "upgrade", section = blocked.sec }) check(got("result").why == "refused", "a blocked one is refused") end
local money = actor.money_
frames(1200)
says({ type = "upgrade", section = ready.sec }) frames(300)
check(got("result").op == "upgrade" and got("result").ok, "installed: " .. tostring(got("result").why))
check(actor.money_ == money - ready.price, "the price is taken once")
actor.money_ = 0 frames(1200) SendScriptCallback("actor_on_item_take") frames(300)
for _, u in ipairs(got("item").upgrades) do if u.state == "ready" then check(false, "no money: nothing is ready") break end end
npc, actor.money_ = nil, 20000

-- 8. the permission: the question takes the input, the window stays; a no changes nothing
W.perm["inventory.write"] = "ask"
local real, answer = webui_bridge.ask_permission, nil
webui_bridge.ask_permission = function(_, _, _, cb) answer = cb SendScriptCallback("on_webui_event", VIEW, "blur", "") end
frames(1200)
says({ type = "attach", slot = "sl", id = actor:object("wpn_sil_tgp-a").id_ })
check(webui_item_view.is_shown(), "the question does not close the window")
answer(false) check(got("result").why == "permission", "denied")
webui_bridge.ask_permission, W.perm = real, {}

-- 9. the comparison
frames(1200)
says({ type = "bench" })
check(not W.views[VIEW].hidden, "the page clears itself first") frames(400)
check(W.views[VIEW].hidden and actor.atts.webui_item_view == nil, "phase 1: nothing")
frames(4100) check(not W.views[VIEW].hidden and actor.atts.webui_item_view == nil, "phase 2: the page")
frames(4100) frames(2000) local a1 = actor.atts.webui_item_view check(W.views[VIEW].hidden and a1 and a1.n > 100, "phase 3: the model turns by itself")
frames(1700) check(not W.views[VIEW].hidden and actor.atts.webui_item_view, "phase 4: both")
frames(4100)
local b = got("bench_done")
check(b and #b.rows == 4 and near(b.rows[4].ms, 8) and b.rows[2].paints ~= nil and b.rows[1].paints == nil, "the table")
check(W.focused == VIEW and not W.views[VIEW].hidden, "the input stayed, the page is back")
says({ type = "bench" }) frames(400) SendScriptCallback("on_webui_event", VIEW, "blur", "")
check(not webui_item_view.is_shown(), "Esc in the middle of it closes the window")
key() check(webui_item_view.is_shown() and actor.atts.webui_item_view ~= nil, "and it opens with the model")

-- 10. the studio of a newer engine
engine_has(STUDIO, FULL)
says({ type = "backend", name = "studio" })
st = got("stage")
check(st.backend == "studio" and near(st.tan, math.tan(math.rad(10))), "the studio is picked")
check(PV.on and actor.atts.webui_item_view == nil and PV.bones.wpn_silencer == false, "its bones")
check(got("model").ready == false, "it loads")
webui_bridge.preview_loaded(VIEW, "main", true) webui_bridge.preview_done(VIEW)
check(got("model").ready == true, "it is loaded")
says({ type = "cam", yaw = 30, pitch = -10, dist = 1.5, px = 0, py = 0.1 }, 0)
check(near(PV.cam[1], 1.5) and near(PV.cam[3], 0.1), "its camera")
-- "fit": the cell carries the distance
says({ type = "backend", name = "fit" })
says({ type = "cam", yaw = 0, pitch = 0, dist = 1000, px = 0, py = 0 }, 0)
check(PV.rect[3] < 0.02 and near(PV.rect[1] + PV.rect[3] / 2, 0.5), "far: a small cell in the middle")
says({ type = "cam", yaw = 0, pitch = 0, dist = 0.1, px = 0, py = 0 }, 0)
check(near(PV.rect[3], 1), "near: not more than the screen")
says({ type = "light", k = 1.5 }) check(PV.light == 1.5, "the light")
says({ type = "select", id = fort.id_ }) check(got("item").id == fort.id_ and not got("stage").same, "another weapon")

-- 10b. everything that is not a weapon
local function pick(o) says({ type = "select", id = o.id_ }) return got("item"), got("stage") end
local suit, helm = give("novice_outfit"), give("helm_resp")
actor.slots[7] = suit
local af, af2 = give("af_blood"), give("af_blood")
af.belt_ = true
local b1, b2, b3 = give("medkit"), give("medkit"), give("medkit")
b1.uses_, b2.uses_, b3.uses_ = 2, 2, 1
local bread, part, gren, det, letter, knife = give("bread"), give("prt_w_barrel_1"), give("grenade_f1"), give("detector_simple"), give("letter_memoirs_1_of_2"), give("wpn_knife", "weapon")
frames(300)
for sec, kind in pairs({ novice_outfit = "armor", helm_resp = "armor", af_blood = "artefact", medkit = "food", bread = "food", grenade_f1 = "grenade", detector_simple = "device", wpn_knife = "weapon" }) do
	check(entry(sec) and entry(sec).kind == kind, sec .. " is " .. kind .. ", not " .. tostring(entry(sec) and entry(sec).kind))
end
local sent = #W.sent
SendScriptCallback("actor_on_item_take") frames(300)
local again = 0 for i = sent + 1, #W.sent do if W.sent[i][2]:find('"item_view.items"', 1, true) then again = again + 1 end end
check(again == 0, "the same list is not sent again")
w, st = pick(suit)
check(w.gun == nil and w.slots == nil and w.mag == nil and #w.upgrades == 7, "the armor: no places of addons, its upgrades: " .. #w.upgrades)
check(near(stat(w.stats, "burn_protection"), math.ceil(0.11 * 0.82 * 0.82 / 1.15 * 100)), "its protection as the native tooltip: " .. tostring(stat(w.stats, "burn_protection")))
check(stat(w.stats, "weight") and stat(w.stats, "condition") == 82, "its weight and condition")
check(st.gun == nil and st.anchors == nil and next(PV.bones) == nil and st.size ~= nil, "a model without lines and bones")
local function up(sec) for _, u in ipairs(got("item").upgrades) do if u.sec == sec then return u end end end
local promised = stat(up("up_second_novice_1").after, "burn_protection")
local armor = stat(up("up_firsta_novice_1").after, "fire_wound_protection")
check(promised > stat(w.stats, "burn_protection") and armor > stat(w.stats, "fire_wound_protection"), "what the upgrades change")
says({ type = "attach", slot = "sc", id = pso.id_ }) check(got("result").why == "gone", "no scope on an armor")
frames(1200) says({ type = "unload" }) check(got("result").op == "unload" and not got("result").ok, "nothing to unload")
npc = { section = function() return "bar_visitors_stalker_mechanic" end, is_talking = function() return true end, character_name = function() return "Mechanic" end, id = function() return 7 end }
frames(1200) SendScriptCallback("actor_on_item_take") frames(300)
if up("up_firsta_novice_1").state == "ready" then
	money = actor.money_
	says({ type = "upgrade", section = "up_firsta_novice_1" }) frames(300)
	check(got("result").op == "upgrade" and got("result").ok and actor.money_ < money, "the armor is upgraded")
	check(near(stat(got("item").stats, "fire_wound_protection"), armor), "as promised: " .. tostring(armor))
else check(false, "the armor can be upgraded: " .. up("up_firsta_novice_1").state .. " " .. tostring(up("up_firsta_novice_1").why)) end
npc, actor.money_ = nil, 20000
w = pick(helm) check(#w.stats > 3 and #w.upgrades > 0, "a helmet")
w = pick(af) check(w.kind == "artefact" and #w.upgrades == 0 and stat(w.stats, "condition") and w.stats[1].text ~= nil, "an artefact: " .. #w.stats .. " rows")
local two = 0 for _, e in ipairs(got("items").list) do if e.sec == "af_blood" then two = two + 1 end end
check(two == 2, "the one on the belt stays apart")
w = pick(b2) check(stat(w.stats, "uses") == 2 and stat(w.stats, "boost_time") ~= nil, "a medkit: its uses and effects")
local piles = {} for _, e in ipairs(got("items").list) do if e.sec == "medkit" then piles[#piles + 1] = e end end
check(#piles == 2 and piles[1].max == 2, "piles by the uses that are left: " .. #piles)
w = pick(bread) check(w.kind == "food" and stat(w.stats, "eat_satiety") > 0 and #w.desc > 0, "food")
w = pick(gren) check(w.kind == "grenade" and not w.gun, "a grenade")
w = pick(det) check(w.kind == "device", "a detector")
w = pick(knife) check(w.kind == "weapon" and not w.gun and stat(w.stats, "condition") and #w.stats == 2, "a knife has no places and no rate of fire")
w = pick(letter) check(w.kind == "other" and #w.desc > 0, "a letter")
-- no model
local real_radius = webui.model_radius
webui.model_radius = function() return 0 end
w, st = pick(bread) says({ type = "backend", name = "studio" }) st = got("stage")
w, st = pick(gren) check(st.failed and st.sec == "grenade_f1" and st.size == nil and w.id == gren.id_, "no model: the page is told, the rest works")
says({ type = "bench" }) check(got("result").op == "bench" and not got("result").ok, "nothing to measure then")
webui.model_radius = real_radius
-- the thing is gone
pick(b3) drop(b3) frames(300) check(got("item").id ~= b3.id_ and got("items").cur == got("item").id, "another thing instead of the one that is gone")
if DUMP then
	npc = { section = function() return "bar_visitors_stalker_mechanic" end, is_talking = function() return true end, character_name = function() return "\210\238\239\238\240" end, id = function() return 7 end }
	local out = {}
	frames(300) local list = select(2, got("items"))
	for _, g in ipairs(got("items").list) do says({ type = "select", id = g.id }) out[#out + 1] = select(2, got("item")) end
	npc = nil
	local f = io.open(DUMP, "wb") f:write('{"items":' .. list .. ',"states":[' .. table.concat(out, ",\n") .. "]}") f:close()
end

-- 11. Esc closes; the page stays loaded and gets nothing
SendScriptCallback("on_webui_event", VIEW, "blur", "")
check(not webui_item_view.is_shown() and W.views[VIEW].hidden and PV.on == nil and not actor.hidden and not W.sync, "Esc: closed, the hands are back")
local before = #W.sent
frames(3000) SendScriptCallback("actor_on_item_take") frames(300) says({ type = "attach", slot = "sl", id = 1 })
check(#W.sent == before, "closed: silence")
key() check(webui_item_view.is_shown() and got("item"), "opens again at once") key()
check(not webui_item_view.is_shown(), "the key closes")
key() SendScriptCallback("on_before_level_changing") check(W.views[VIEW] == nil, "a level change closes the page")
for _, l in ipairs(LOG) do if l:find("^!") then check(false, "log: " .. l) end end
print(("%d passed, %d failed"):format(passed, fails))
os.exit(fails == 0 and 0 or 1)
