// [ext:webui] web views: HTML/CSS/JS pages drawn by the engine, on the screen and on models in the world.
//
// A view is a page of an off-screen browser (webui_backend, CEF behind it) that draws into the texture
// "$webui$<view>" (CTexture::apply_webui). From there:
// - webui.hud(name, true)   - the engine draws it over the whole screen in a level, under the game UI;
// - webui.menu(name, true)  - the engine draws it over the main menu (also with no level);
// - webui.focus(name, true) - a dialog takes the mouse and the keyboard and gives them to the page (Esc gives them back);
//                             in a level and in the main menu alike;
// - any model can wear it: obj:set_shader(id, shader, webui.texture(name)).
// The pages come from gamedata\webui\ as https://webui.local/<path> (or from any URL). A page talks to Lua with
// window.webui (webui.send / sendFrame / on, see helper\webui_helper.cpp), Lua answers with webui.send(name, json) and
// hears the page in webui_bridge.script.
//
// The frames: at the start of each game frame (before the level and Lua update) the events of the pages go to Lua and
// each view latches the frame it shows in this game frame; a view whose page tags its frames (sendFrame) says to Lua
// which tag is on the screen (webui_bridge.on_frame), so what Lua puts on the screen for the page (3D models) changes in
// the same game frame as the page.
//
// Two modes of the UI: the native windows (CUI) stay; webui_mode web|native (console, saved) and webui_window <id>
// web|native|default pick, per window id, the web page registered for it or the native window: webui.route(id).
//
// Addons: gamedata\webui\addons\<folder>\addon.ltx register pages for windows, HUD widgets, extensions of the pages of
// windows and CSS themes over the default one; load order by priority, conflicts in the log and in webui_addons.
// webui_reload reads them again and reloads the pages; webui_autoreload 1 does it when a file under gamedata\webui
// changes. See README.md and docs\webui\addon_api.md.
//
// Nothing of CEF loads before the first webui.open / webui.available; without bin\cef\ the game runs on and
// webui.available() is false (webui.last_error() says why). The registry and the modes work without it (route() then
// gives the native windows).
#include "pch_script.h"
#include "webui_hooks.h"
#include "webui_backend.h"
#include "webui_fx.h"
#include "webui_anchors.h"
#include "webui_health.h"
#include "webui_saves.h"
#include "../../ui_defs.h"
#include "../../ui/UIDialogWnd.h"
#include "../../UIDialogHolder.h"
#include "../../MainMenu.h"
#include "../../ai_space.h"
#include "../../GamePersistent.h"
#include "../../../xrServerEntities/script_engine.h"
#include "../../../xrEngine/xr_input.h"
#include "../../../xrEngine/xr_ioconsole.h"
#include "../../../xrEngine/xr_ioc_cmd.h"
#include "../../../xrEngine/IGame_Level.h"
#include "../../../xrEngine/webui_textures.h"
// webui_dds.cpp
bool webui_decode_dds(const void* data, unsigned size, std::vector<unsigned char>& rgba, unsigned& w, unsigned& h);
#include "../../../xrEngine/load_par.h"
#include "../../../Include/xrRender/UIRender.h"
#include "../../../Include/xrRender/UIShader.h"
#include "../../../Include/xrRender/RenderVisual.h"
#include "../../../Include/xrRender/Kinematics.h"
#include "../../../xrEngine/Render.h"
#include "../../../xrEngine/x_ray.h"
#include "../../ui/xrUIXmlParser.h"
#include "../../Actor.h"
#include "../../alife_registry_wrappers.h"
#include "../../game_news.h"
#include "../../date_time.h"
#include "../../string_table.h"
#include "../../ui/UITalkWnd.h"
#include "../../UIGameCustom.h"
#include "../../ui/UIPdaWnd.h"

#include <wincodec.h>
#pragma comment(lib, "windowscodecs.lib")

#include <algorithm>
#include <atomic>
#include <deque>
#include <set>
#include <condition_variable>
#include <mutex>
#include <map>
#include <thread>
#include "../../../xrCore/load_io.h"
#include <memory>
#include <string>
#include <vector>

using namespace ::luabind;


extern u32 g_screenmode; // xr_ioc_cmd.cpp: 2 - exclusive full screen
extern ENGINE_API BOOL g_appLoaded; // x_ray.cpp: the loader is done

namespace webui
{
namespace
{
	// the code page of the strings of the game (and of its scripts)
	const UINT kGameCodePage = 1251;
	const char kContentUrl[] = "https://webui.local/";
	const int kApiVersion = 2; // of the addon API (addon.ltx: requires = 2)

	// --- settings (console, saved in user.ltx)
	enum ui_mode { mode_native = 0, mode_web = 1 };
	u32 g_ui_mode = mode_web;
	u32 g_paint = webui_backend::paint_gpu;	// asked; the views get the best the run can do up to it
	int g_autoreload = 0;
	int g_preload = 1;	// start CEF in the main menu (webui_preload)
	// webui_game_frames: the pages paint for the frames of the game (gpu mode) and the newest picture is taken right before
	// it is drawn; 0 - by the clock of CEF, taken at the start of a frame (as it was)
	int g_game_frames = 1;
	std::map<std::string, u32> g_window_modes;	// per window id, over g_ui_mode

	xr_token g_mode_tokens[] = {{"native", mode_native}, {"web", mode_web}, {nullptr, 0}};
	xr_token g_paint_tokens[] = {{"cpu", webui_backend::paint_cpu}, {"shared", webui_backend::paint_shared},
								 {"gpu", webui_backend::paint_gpu}, {nullptr, 0}};

	LPCSTR paint_name(webui_backend::paint_mode m)
	{
		return m == webui_backend::paint_gpu ? "gpu" : m == webui_backend::paint_shared ? "shared" : "cpu";
	}

	// what webui did in the last frame (ms): a frame over 50 ms is logged with it
	struct frame_prof
	{
		double		models = 0, textures = 0, lua = 0, draw = 0;
		unsigned	nmodels = 0, nlua = 0;
		double		lua_max = 0;		// the slowest Lua call of the frame
		std::string	lua_max_what;		// "message inv", "event hud/loaded", ...
	};
	frame_prof g_prof;

	// a Lua call timed into g_prof: what - the kind of the call, view - whose
	struct lua_timing
	{
		CTimer t;
		const char* what;
		const std::string& view;
		lua_timing(const char* what_, const std::string& view_) : what(what_), view(view_) { t.Start(); }
		~lua_timing()
		{
			const double ms = t.GetElapsed_sec() * 1000.0;
			g_prof.lua += ms;
			++g_prof.nlua;
			if (ms > g_prof.lua_max)
			{
				g_prof.lua_max = ms;
				g_prof.lua_max_what = std::string(what) + " " + view;
			}
		}
	};

	// the loaded models of the studio preview by path, free for the next cell: an open again, a tab again, a new item
	// of a section seen before - no load. Cleared with the level (its resources)
	std::map<std::string, std::vector<IRenderVisual*>> g_preview_pool;
	size_t g_preview_pool_n = 0;

	void pool_put(const std::string& path, IRenderVisual* v)
	{
		if (!v)
			return;
		if (g_preview_pool_n >= 256)
		{
			::Render->model_Delete(v);
			return;
		}
		g_preview_pool[path].push_back(v);
		++g_preview_pool_n;
	}

	IRenderVisual* pool_take(const std::string& path)
	{
		auto it = g_preview_pool.find(path);
		if (it == g_preview_pool.end() || it->second.empty())
			return nullptr;
		IRenderVisual* v = it->second.back();
		it->second.pop_back();
		--g_preview_pool_n;
		return v;
	}

	bool pool_has(const std::string& path)
	{
		auto it = g_preview_pool.find(path);
		return it != g_preview_pool.end() && !it->second.empty();
	}

	void pool_clear()
	{
		for (auto& it : g_preview_pool)
			for (IRenderVisual* v : it.second)
				::Render->model_Delete(v);
		g_preview_pool.clear();
		g_preview_pool_n = 0;
	}

	// a model of the "studio" preview (webui.preview_*): drawn by the renderer under the page, in its cell
	struct preview_t
	{
		IRenderVisual*	visual = nullptr;
		std::string		path;
		Fvector			center = {0.f, 0.f, 0.f}, size = {0.f, 0.f, 0.f};
		float			x = 0.f, y = 0.f, w = 0.f, h = 0.f;	// the cell, fractions of the screen
		float			hd = 0.f, pt = 0.f, bk = 0.f;		// heading, pitch, bank, degrees
		float			light = 1.f;						// the key light (the hovered cell: more)
		float			cx = 0.f, cy = 0.f, cw = 0.f, ch = 0.f;	// the clip (its scroll area), fractions; cw 0 - none
		bool			loading = false;	// queued: the model loads in a later frame (a few ms a frame)
		bool			auto_orient = false;// turned by its box (preview_auto): long side along the cell, thin to the eye
		float			tilt_p = 0.f, tilt_y = 0.f;	// degrees, after the auto turn
		// preview_camera: the center of the box (cam_c, as webui.model_center) at (cam_x, cam_y, cam_d) meters before the
		// camera; cam_d 0 - the box is framed to the cell
		float			cam_d = 0.f, cam_x = 0.f, cam_y = 0.f;
		Fvector			cam_c = {0.f, 0.f, 0.f};
		std::map<std::string, bool>	bones;	// preview_bone_visible: what was asked for, put on when the model is there
		bool			bones_on = false;	// ... and it was put on: undone before the model goes back to the pool
		u64				bones_were = 0;
		Fbox			box_was;
		preview_t() = default;
		preview_t(const preview_t&) = delete;
		preview_t& operator=(const preview_t&) = delete;
		~preview_t() { restore_bones(); pool_put(path, visual); } // back to the pool, not deleted

		void recalc(IKinematics* k)
		{
			k->CalculateBones_Invalidate();
			k->CalculateBones(TRUE);
		}
		void apply_bone(const std::string& bone, bool on)
		{
			IKinematics* k = visual ? visual->dcast_PKinematics() : nullptr;
			const u16 id = k ? k->LL_BoneID(bone.c_str()) : BI_NONE;
			if (id == BI_NONE || !!k->LL_GetBoneVisible(id) == on)
				return;
			if (!bones_on)
			{
				bones_on = true;
				bones_were = k->LL_GetBonesVisible();
				box_was = visual->getVisData().box;
			}
			k->LL_SetBoneVisible(id, on, TRUE);
			recalc(k);
		}
		void apply_bones()
		{
			for (const auto& it : bones)
				apply_bone(it.first, it.second);
		}
		// the model is shared with the icons of the inventory: all its parts again, and its box (the engine makes the
		// box anew from the visible bones now and then)
		void restore_bones()
		{
			IKinematics* k = bones_on && visual ? visual->dcast_PKinematics() : nullptr;
			bones_on = false;
			if (!k)
				return;
			k->LL_SetBonesVisible(bones_were);
			recalc(k);
			visual->getVisData().box = box_was;
		}
	};

	struct view_state
	{
		int			fps_addon = 0;	// [addon] fps of the addon of its page (0 - the default)
		int			fps_lua = 0;	// webui.frame_rate (0 - none: the addon's or the default)
		bool		pending = false;// opened while CEF starts: its browser is made when CEF is up
		bool		hidden = false;	// webui.hidden: no frames painted (anchors not sent)
		webui_health::view_health health; // a page that never paints, a view that stopped, its crashes
		double		in_at = 0;			// a click / key / wheel reached the game, no frame painted after it shown yet
		double		in_latched = 0;		// such a frame is drawn in this game frame: the next frame starts after it
		std::vector<float> hop_path;	// the game got an input -> the game frame that showed the page's answer ended
		bool		keep_esc = false;// webui.keep_esc: Esc goes to the page only, the focus stays
		bool		typing = false;	// webui.typing: the page says a text field of it has the focus
		// webui.world_surface: the page is on a model in the world - the world point of its pixel (0,0) and the vectors
		// to (w,0) and (0,h); focused, the mouse goes to it by a ray from the camera through the cursor
		// webui.pin: cells of the page drawn at anchors of the view (webui.anchors) in the same game frame; the atlas -
		// the part of the page with the pinned cards, not drawn in place (CSS px)
		struct pin_t
		{
			float	x = 0.f, y = 0.f, w = 0.f, h = 0.f;	// the cell, CSS px
			float	ax = 0.5f, ay = 1.f;				// its point that goes to the anchor (fractions of the cell)
			float	ref_dist = 0.f;						// > 0: scaled by ref_dist / distance (0.35..1.5)
		};
		std::map<std::string, pin_t> pins;			// anchor key (UTF-8) -> its cell
		bool		has_atlas = false;
		float		atlas_x = 0.f, atlas_y = 0.f, atlas_w = 0.f, atlas_h = 0.f;
		bool		world = false;
		Fvector		w_origin = {0.f, 0.f, 0.f}, w_du = {0.f, 0.f, 0.f}, w_dv = {0.f, 0.f, 0.f};
		bool		w_hit = false;	// the last ray: on the page
		float		w_u = 0.f, w_v = 0.f;
		// webui.site_open: a site (YouTube, Google) in a browser of its own, drawn over a rect of this page; the mouse
		// over it and the keys after a click on it go there. The view of the site is "<this view>~site" (no name Lua can
		// say), its parent is this one
		std::string	site;							// the view of the site, "" - none
		float		site_x = 0.f, site_y = 0.f, site_w = 0.f, site_h = 0.f;	// CSS px of this page
		std::string	parent;							// a view of a site: whose
		std::string	site_kind;						// ... and which ("youtube")
		std::string	site_addon;						// ... and the addon it belongs to (its [addon] sites, its permission)
		bool		site_off = false;				// ... the page put it away for a while (webui.site_show)
		bool		screen = false;	// follows the size of the screen
		int			w = 0, h = 0;	// pixels
		float		scale = 1.f;	// pixels per CSS pixel
		bool		hud = false;	// drawn over the HUD in a level
		bool		menu = false;	// drawn over the main menu
		bool		widget = false;	// a HUD widget of an addon (the registry opened it)
		std::string	page;			// as it was opened (the view is made again with it: webui_paint)
		unsigned	delivered = 0;	// the newest frame tag whose message went to Lua
		unsigned	shown = 0;		// the tag of the frame on the screen
		unsigned	draws = 0;		// drawn over the screen since the last webui_stats
		unsigned	preview_draws = 0;	// draws with studio models under the page
		bool		sync = false;	// Lua draws for its frames (webui.frame_sync): a frame may wait for its message
		u32			late_frame = u32(-2);	// the game frame that took its picture right before drawing it (late_latch)
		bool		late_new = false;		// ... and it was a new one: update() tells Lua
		std::vector<float> hop_page, hop_queue, hop_lua;	// ms: page -> game, game -> Lua, the Lua handler
		unsigned	preview_models = 0;	// the models in them
		ui_shader	shader;			// hud\default with "$webui$<name>"
		std::map<std::string, std::unique_ptr<preview_t>> previews;	// key -> the model of a cell
		ui_shader	preview_shader;	// hud\default with the preview target
	};

	enum init_state { not_tried, starting, working, failed }; // starting: CEF starts on its own thread
	init_state										g_state = not_tried;
	std::string										g_error;
	std::map<std::string, std::unique_ptr<view_state>>	g_views;
	std::string										g_focused;	// the view that holds the input
	const char	kWarmView[] = "webui-warm";
	const char	kLoadView[] = "webui-loading";
	const char	kTalkView[] = "talk";	// the web talk window (window id "talk"), hidden between talks	// the web loading screen (window id "loading"), hidden between loads	// the hidden page that brings the page process up (preload)
	double		g_init_done_ms = 0;

	// --- strings
	std::wstring to_wide(const char* s, UINT cp)
	{
		const int n = MultiByteToWideChar(cp, 0, s, -1, nullptr, 0);
		if (n <= 1)
			return std::wstring();
		std::wstring w(size_t(n - 1), L'\0');
		MultiByteToWideChar(cp, 0, s, -1, &w[0], n);
		return w;
	}
	std::string from_wide(const std::wstring& w, UINT cp)
	{
		if (w.empty())
			return std::string();
		// no "best fit": a fullwidth quote or slash must not become a real one (JSON, paths) - it becomes '?'
		const DWORD flags = (cp == CP_UTF8) ? 0 : WC_NO_BEST_FIT_CHARS;
		const int n = WideCharToMultiByte(cp, flags, w.c_str(), int(w.size()), nullptr, 0, nullptr, nullptr);
		std::string s(size_t(n), '\0');
		WideCharToMultiByte(cp, flags, w.c_str(), int(w.size()), &s[0], n, nullptr, nullptr);
		return s;
	}
	std::string game_to_utf8(const char* s) { return from_wide(to_wide(s ? s : "", kGameCodePage), CP_UTF8); }
	std::string utf8_to_game(const std::string& s) { return from_wide(to_wide(s.c_str(), CP_UTF8), kGameCodePage); }

	std::string lower(std::string s)
	{
		for (char& c : s)
			c = (char)tolower((unsigned char)c);
		return s;
	}

	std::string trim(const std::string& s)
	{
		const size_t a = s.find_first_not_of(" \t\r\n\"");
		if (a == std::string::npos)
			return std::string();
		const size_t b = s.find_last_not_of(" \t\r\n\"");
		return s.substr(a, b - a + 1);
	}

	// a JS string literal of s (UTF-8)
	std::string js_string(const std::string& s)
	{
		std::string r = "\"";
		for (size_t i = 0; i < s.size(); ++i)
		{
			const unsigned char c = (unsigned char)s[i];
			switch (c)
			{
			case '"': r += "\\\""; break;
			case '\\': r += "\\\\"; break;
			case '\n': r += "\\n"; break;
			case '\r': r += "\\r"; break;
			case '\t': r += "\\t"; break;
			default:
				if (c < 0x20)
				{
					char buf[8];
					xr_sprintf(buf, "\\u%04x", c);
					r += buf;
				}
				else if (c == 0xE2 && i + 2 < s.size() && (unsigned char)s[i + 1] == 0x80 &&
						 ((unsigned char)s[i + 2] == 0xA8 || (unsigned char)s[i + 2] == 0xA9))
				{
					r += ((unsigned char)s[i + 2] == 0xA8) ? "\\u2028" : "\\u2029"; // line breaks of JS
					i += 2;
				}
				else
					r += char(c);
			}
		}
		return r + "\"";
	}

	// a JSON string of s as it is (the code page of the game: Lua decodes it as bytes)
	std::string json_string(const std::string& s)
	{
		std::string r = "\"";
		for (const char ch : s)
		{
			const unsigned char c = (unsigned char)ch;
			if (c == '"' || c == '\\')
				(r += '\\') += ch;
			else if (c < 0x20)
			{
				char buf[8];
				xr_sprintf(buf, "\\u%04x", c);
				r += buf;
			}
			else
				r += ch;
		}
		return r + "\"";
	}

	std::string json_list(const std::vector<std::string>& v)
	{
		std::string r = "[";
		for (const std::string& s : v)
			r += (r.size() > 1 ? "," : "") + json_string(s);
		return r + "]";
	}

	// [a-z0-9_-], 1..48: the name goes into a texture name
	std::string view_name(const char* s)
	{
		std::string n;
		for (const char* p = s; p && *p; ++p)
		{
			const char c = (char)tolower((unsigned char)*p);
			if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-')
				n += c;
			else
				return std::string();
		}
		return (n.size() > 48) ? std::string() : n;
	}

	// window ids: [a-z0-9_.:-], 1..64 ("inventory", "pda", "hud:compass", "lua:ui_workshop", "my_addon.stash")
	std::string window_id(const char* s)
	{
		std::string n;
		for (const char* p = s; p && *p; ++p)
		{
			const char c = (char)tolower((unsigned char)*p);
			if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.' || c == ':')
				n += c;
			else
				return std::string();
		}
		return (n.size() > 64) ? std::string() : n;
	}

	std::string page_url(const char* page)
	{
		std::string p = page ? page : "";
		if (p.find("://") != std::string::npos || p.rfind("about:", 0) == 0 || p.rfind("data:", 0) == 0)
			return p;
		for (char& c : p)
			if (c == '\\')
				c = '/';
		while (!p.empty() && p[0] == '/')
			p.erase(0, 1);
		return kContentUrl + p;
	}

	std::string texture_name(const std::string& view) { return WEBUI_TEXTURE_PREFIX + view; }

	view_state* find(const std::string& name)
	{
		auto it = g_views.find(name);
		return it == g_views.end() ? nullptr : it->second.get();
	}

	void screen_size(int& w, int& h, float& scale)
	{
		w = int(Device.dwWidth);
		h = int(Device.dwHeight);
		scale = _max(0.5f, float(h) / 1080.f); // the page lays out 1080 CSS pixels tall whatever the screen
	}

	bool in_main_menu() { return MainMenu() && MainMenu()->IsActive(); }

	// the holder of the dialogs that is shown: the main menu, the UI of the game in a level, none (loading)
	CDialogHolder* shown_holder()
	{
		if (in_main_menu())
			return MainMenu();
		// the level is made before its HUD (IGame_Level::Load): CurrentDialogHolder() goes through a null g_hud then
		return g_pGameLevel ? CurrentGameUI() : nullptr;
	}

	bool g_no_lua = false; // ~CLevel: no calls into Lua

	// --- Lua: webui_bridge.script
	// source: the addon of the page that sent it ("core" - a page of the game, not under addons\)
	void lua_message(const std::string& view, const std::string& data, unsigned seq, const std::string& source)
	{
		if (g_no_lua)
			return;
		lua_timing timing("message", view);
		::luabind::functor<void> f;
		if (ai().script_engine().functor("webui_bridge.on_message", f))
			f(view.c_str(), utf8_to_game(data).c_str(), seq, source.c_str());
	}

	// the addon of a page (webui_backend::addon_of_url: the same reading of the path as the content handler):
	// addons/<folder>/... -> <folder>, another page of webui.local -> "core", else "" (no rights)
	std::string addon_of_url(const std::string& url) { return webui_backend::addon_of_url(url); }

	// -dbg as a whole switch (not -dbgxyz)
	bool dbg_mode()
	{
		for (const char* p = strstr(Core.Params, "-dbg"); p; p = strstr(p + 4, "-dbg"))
			if ((p == Core.Params || p[-1] == ' ') && (p[4] == 0 || p[4] == ' '))
				return true;
		return false;
	}
	void lua_event(const std::string& view, LPCSTR kind, const std::string& data)
	{
		if (g_no_lua)
			return;
		const std::string what = view + "/" + kind;
		lua_timing timing("event", what);
		::luabind::functor<void> f;
		if (ai().script_engine().functor("webui_bridge.on_event", f))
			f(view.c_str(), kind, utf8_to_game(data).c_str());
	}
	void lua_frame(const std::string& view, unsigned seq)
	{
		lua_timing timing("frame", view);
		::luabind::functor<void> f;
		if (ai().script_engine().functor("webui_bridge.on_frame", f))
			f(view.c_str(), seq);
	}

	// --- drawing: the view over the whole screen
	void draw_preview(view_state& v);

	// a new frame of the view was taken: an input it answers is on the screen at the end of this frame
	void frame_taken(const std::string& name, view_state& v)
	{
		if (g_webui_update_texture)
			g_webui_update_texture(name.c_str());
		webui_backend::frame_info f;
		if (v.in_at && webui_backend::frame(name, f) && f.painted_ms > v.in_at)
		{
			v.in_latched = v.in_at; // painted after the input: on the screen at the end of this frame
			v.in_at = 0;
		}
	}

	// the picture of the page right before it is drawn: what it painted while this frame was made is on the screen in this
	// frame, not in the next one. Not for a view whose Lua draws models for its frames (they are drawn already), nor for
	// the loading screen (it takes its frames itself)
	void late_latch(const std::string& name, view_state& v)
	{
		if (!g_game_frames || v.sync || v.pending || v.hidden || v.late_frame == Device.dwFrame || name == kLoadView)
			return;
		v.late_frame = Device.dwFrame;
		if (!webui_backend::latch(name, v.delivered, false))
			return;
		v.late_new = true;
		frame_taken(name, v);
	}

	view_state* site_of(const view_state& v) { return v.site.empty() ? nullptr : find(v.site); }

	// a corner of a quad in screen pixels. The vertex shader of the UI (stub_notransform_t) adds half a pixel (the rule
	// of DX9); without taking it back every pixel of a page is the mean of its four neighbours: blurred text
	void push_px(float x, float y, u32 color, float u, float v)
	{
		UIRender->PushPoint(x - 0.5f, y - 0.5f, 0.f, color, u, v);
	}

	void draw_page(const std::string& name, view_state& v);
	void draw_view(const std::string& name, view_state& v)
	{
		draw_page(name, v);
		view_state* s = site_of(v);
		if (!s || v.world || s->site_off)
			return;
		late_latch(v.site, *s);
		++s->draws;
		webui_backend::frame_info f;
		if (!webui_backend::frame(v.site, f))
			return; // nothing painted yet: the page shows its own "loading" there
		if (!s->shader->inited())
			s->shader->create("hud\\default", texture_name(v.site).c_str());
		const float kx = float(Device.dwWidth) * v.scale / _max(1.f, float(v.w)),
					ky = float(Device.dwHeight) * v.scale / _max(1.f, float(v.h));
		const float x0 = v.site_x * kx, y0 = v.site_y * ky, x1 = x0 + v.site_w * kx, y1 = y0 + v.site_h * ky;
		const u32 c = 0xffffffff;
		UIRender->StartPrimitive(6, IUIRender::ptTriList, IUIRender::pttTL);
		push_px(x0, y0, c, 0.f, 0.f);
		push_px(x1, y0, c, 1.f, 0.f);
		push_px(x1, y1, c, 1.f, 1.f);
		push_px(x0, y0, c, 0.f, 0.f);
		push_px(x1, y1, c, 1.f, 1.f);
		push_px(x0, y1, c, 0.f, 1.f);
		UIRender->SetShader(*s->shader);
		UIRender->FlushPrimitive();
	}

	void draw_page(const std::string& name, view_state& v)
	{
		late_latch(name, v);
		// a window opened again under the same name: nothing painted yet, its texture still has the last picture of the
		// closed one (the old window flashed, then the new one came)
		webui_backend::frame_info f;
		if (!webui_backend::frame(name, f))
			return;
		++v.draws;
		draw_preview(v); // the models of the cells first: the page lies over them
		if (!v.shader->inited())
			v.shader->create("hud\\default", texture_name(name).c_str());
		const float W = float(Device.dwWidth), H = float(Device.dwHeight);
		const u32 c = 0xffffffff;
		if (!v.has_atlas && v.pins.empty())
		{
			UIRender->StartPrimitive(6, IUIRender::ptTriList, IUIRender::pttTL);
			push_px(0.f, 0.f, c, 0.f, 0.f);
			push_px(W, 0.f, c, 1.f, 0.f);
			push_px(W, H, c, 1.f, 1.f);
			push_px(0.f, 0.f, c, 0.f, 0.f);
			push_px(W, H, c, 1.f, 1.f);
			push_px(0.f, H, c, 0.f, 1.f);
			UIRender->SetShader(*v.shader);
			UIRender->FlushPrimitive();
			return;
		}
		// the page without its atlas (four bands around it), then the pinned cells at their anchors
		const float cw = _max(1.f, float(v.w) / v.scale), ch = _max(1.f, float(v.h) / v.scale);
		struct quad
		{
			float x0, y0, x1, y1;	// screen px
			float u0, v0, u1, v1;
		};
		std::vector<quad> quads;
		auto band = [&](float u0, float v0, float u1, float v1) {
			if (u1 > u0 && v1 > v0)
				quads.push_back({u0 * W, v0 * H, u1 * W, v1 * H, u0, v0, u1, v1});
		};
		if (v.has_atlas)
		{
			const float a0 = clampr(v.atlas_x / cw, 0.f, 1.f), b0 = clampr(v.atlas_y / ch, 0.f, 1.f);
			const float a1 = clampr((v.atlas_x + v.atlas_w) / cw, 0.f, 1.f), b1 = clampr((v.atlas_y + v.atlas_h) / ch, 0.f, 1.f);
			band(0.f, 0.f, 1.f, b0);	// above
			band(0.f, b1, 1.f, 1.f);	// below
			band(0.f, b0, a0, b1);		// left
			band(a1, b0, 1.f, b1);		// right
		}
		else
			band(0.f, 0.f, 1.f, 1.f);
		const float sx = W / cw, sy = H / ch; // CSS px -> screen px
		for (const auto& it : v.pins)
		{
			float ax, ay, dist;
			int flags;
			if (!webui_anchors::get(name, it.first, ax, ay, dist, flags))
				continue;
			if (!(flags & 1) || !(flags & 2) || (flags & 4))
				continue; // off the screen, hidden, gone
			const auto& p = it.second;
			float k = 1.f;
			if (p.ref_dist > 0.f && dist > 0.01f)
				k = clampr(p.ref_dist / dist, 0.35f, 1.5f);
			const float dw = p.w * sx * k, dh = p.h * sy * k;
			const float x0 = ax * sx - p.ax * dw, y0 = ay * sy - p.ay * dh;
			quads.push_back({x0, y0, x0 + dw, y0 + dh, p.x / cw, p.y / ch, (p.x + p.w) / cw, (p.y + p.h) / ch});
		}
		if (quads.empty())
			return;
		UIRender->StartPrimitive(u32(quads.size() * 6), IUIRender::ptTriList, IUIRender::pttTL);
		for (const quad& q : quads)
		{
			push_px(q.x0, q.y0, c, q.u0, q.v0);
			push_px(q.x1, q.y0, c, q.u1, q.v0);
			push_px(q.x1, q.y1, c, q.u1, q.v1);
			push_px(q.x0, q.y0, c, q.u0, q.v0);
			push_px(q.x1, q.y1, c, q.u1, q.v1);
			push_px(q.x0, q.y1, c, q.u0, q.v1);
		}
		UIRender->SetShader(*v.shader);
		UIRender->FlushPrimitive();
	}

	// --- the keyboard
	int key_mods()
	{
		int m = 0;
		if (pInput->iGetAsyncKeyState(DIK_LSHIFT) || pInput->iGetAsyncKeyState(DIK_RSHIFT))
			m |= webui_backend::mod_shift;
		if (pInput->iGetAsyncKeyState(DIK_LCONTROL) || pInput->iGetAsyncKeyState(DIK_RCONTROL))
			m |= webui_backend::mod_ctrl;
		if (pInput->iGetAsyncKeyState(DIK_LMENU) || pInput->iGetAsyncKeyState(DIK_RMENU))
			m |= webui_backend::mod_alt;
		return m;
	}

	// DIK -> scan code (| 0x100 extended) and the virtual key
	void dik_to_key(int dik, int& scan, int& vk)
	{
		const bool ext = (dik & 0x80) != 0;
		scan = (dik & 0x7F) | (ext ? 0x100 : 0);
		const HKL hkl = GetKeyboardLayout(0);
		vk = (int)MapVirtualKeyExW(ext ? (0xE000 | (dik & 0x7F)) : (dik & 0x7F), MAPVK_VSC_TO_VK_EX, hkl);
		switch (vk) // the pages want the generic ones
		{
		case VK_LSHIFT: case VK_RSHIFT: vk = VK_SHIFT; break;
		case VK_LCONTROL: case VK_RCONTROL: vk = VK_CONTROL; break;
		case VK_LMENU: case VK_RMENU: vk = VK_MENU; break;
		}
	}

	// the character of the key in the current layout, 0 - none
	wchar_t key_char(int dik, int vk)
	{
		if (!vk)
			return 0;
		BYTE ks[256] = {};
		if (pInput->iGetAsyncKeyState(DIK_LSHIFT) || pInput->iGetAsyncKeyState(DIK_RSHIFT))
			ks[VK_SHIFT] = 0x80;
		const bool ctrl = pInput->iGetAsyncKeyState(DIK_LCONTROL) || pInput->iGetAsyncKeyState(DIK_RCONTROL);
		const bool altgr = pInput->iGetAsyncKeyState(DIK_RMENU) != 0;
		if (ctrl && !altgr)
			return 0; // a shortcut, not text
		if (altgr)
		{
			ks[VK_CONTROL] = 0x80;
			ks[VK_MENU] = 0x80;
		}
		if (GetKeyState(VK_CAPITAL) & 1)
			ks[VK_CAPITAL] = 0x01;
		wchar_t buf[8] = {};
		const HKL hkl = GetKeyboardLayout(0);
		const int rc = ToUnicodeEx(UINT(vk), UINT(dik & 0x7F), ks, buf, 8, 0, hkl);
		if (rc != 1)
			return 0;
		return (buf[0] >= 0x20 && buf[0] != 0x7F) ? buf[0] : 0;
	}

	void release_focus();

	// the dialog that gives the input of the game to the focused view; draws that view itself (over the game UI, or
	// over the main menu: it goes to the holder of the dialogs that is shown, shown_holder())
	bool talk_escape();


	bool g_kept_released = false;	// the files of CEF are unmapped, the line of the start is in the log
	void release_kept();
	void log_start_timeline();

	unsigned frame_version(const std::string& name)
	{
		webui_backend::frame_info f;
		return webui_backend::frame(name, f) ? f.version : 0;
	}
	double now_ms();
	// "show it": the first frame on the screen after it is logged (webui_health)
	void asked_to_show(const std::string& name)
	{
		if (view_state* v = find(name))
			webui_health::asked(v->health, now_ms(), frame_version(name));
	}
	void page_opened(const std::string& name)
	{
		if (view_state* v = find(name))
			webui_health::opened(v->health, now_ms(), frame_version(name));
	}

	std::string g_pda_view; // webui.pda_screen: the view on the 3D PDA's screen (never drawn over the screen)

	// the cursor (UI coordinates) on a view on a model: a ray from the camera through it on the plane of the page;
	// true - on the page, px/py its CSS pixel
	bool world_map(view_state& v, float x, float y, int& px, int& py)
	{
		v.w_hit = false;
		const float nx = x / UI_BASE_WIDTH * 2.f - 1.f, ny = 1.f - y / UI_BASE_HEIGHT * 2.f;
		if (fis_zero(Device.mProject._11) || fis_zero(Device.mProject._22))
			return false;
		Fvector dv_cam;
		dv_cam.set(nx / Device.mProject._11, ny / Device.mProject._22, 1.f);
		Fvector dir;
		Device.mInvView.transform_dir(dir, dv_cam);
		dir.normalize_safe();
		const Fvector& cam = Device.vCameraPosition;
		Fvector n;
		n.crossproduct(v.w_du, v.w_dv);
		const float denom = dir.dotproduct(n);
		if (_abs(denom) < 1e-8f)
			return false;
		Fvector to;
		to.sub(v.w_origin, cam);
		const float t = to.dotproduct(n) / denom;
		if (t <= 0.f)
			return false; // behind the camera
		Fvector hit, r;
		hit.mad(cam, dir, t);
		r.sub(hit, v.w_origin);
		// r = u * du + v * dv (du, dv not necessarily orthogonal)
		const float a = v.w_du.dotproduct(v.w_du), b = v.w_du.dotproduct(v.w_dv), c = v.w_dv.dotproduct(v.w_dv);
		const float d1 = r.dotproduct(v.w_du), d2 = r.dotproduct(v.w_dv);
		const float det = a * c - b * b;
		if (_abs(det) < 1e-12f)
			return false;
		const float u = (d1 * c - d2 * b) / det, w = (d2 * a - d1 * b) / det;
		v.w_u = u, v.w_v = w;
		if (u < 0.f || u > 1.f || w < 0.f || w > 1.f)
			return false;
		v.w_hit = true;
		px = iFloor(u * float(v.w) / v.scale);
		py = iFloor(w * float(v.h) / v.scale);
		return true;
	}

	class web_dialog : public CUIDialogWnd
	{
	public:
		std::string view;

		web_dialog()
		{
			SetWndRect(Frect().set(0.f, 0.f, UI_BASE_WIDTH, UI_BASE_HEIGHT));
			AllowCursor(true);
			AllowCenterCursor(false);
			AllowMovement(false);
			AllowWorkInPause(true);
		}

		void Draw() override
		{
			if (in_main_menu())
				return; // menu_render draws it there
			if (view_state* v = find(view))
				if (!v->world && view != g_pda_view) // on a model in the world / the PDA: the model shows it
					draw_view(view, *v);
		}

		void Update() override
		{
			CUIDialogWnd::Update();
			// a release the dialog never got (the game lost the focus of Windows, a key let go over the console): the
			// page hears it now, not a key held forever
			for (size_t i = 0; i < m_held.size();)
				if (!pInput->iGetAsyncKeyState(m_held[i]))
					key_up(m_held[i]);
				else
					++i;
			for (int b = 0; b < 3; ++b)
				if ((m_buttons & kButtonFlag[b]) && !pInput->iGetAsyncBtnState(kButtonIndex[b]))
					button(m_last_x, m_last_y, kButton[b], kButtonFlag[b], true);
			// the repeat of a held key, as Windows repeats (its delay and rate)
			if (m_repeat_dik && Device.dwTimeContinual >= m_repeat_at)
			{
				if (pInput->iGetAsyncKeyState(m_repeat_dik))
				{
					press(m_repeat_dik);
					m_repeat_at = Device.dwTimeContinual + repeat_ms(false);
				}
				else
					m_repeat_dik = 0;
			}
		}

		bool OnMouseAction(float x, float y, EUIMessages action) override
		{
			view_state* v = find(view);
			if (!v)
				return true;
			int cx = iFloor(x / UI_BASE_WIDTH * (float(v->w) / v->scale));
			int cy = iFloor(y / UI_BASE_HEIGHT * (float(v->h) / v->scale));
			const int mods = key_mods() | m_buttons;
			using namespace webui_backend;
			if (v->world && !world_map(*v, x, y, cx, cy))
			{
				// off the page (or behind): the page hears the mouse leave; a press there is dropped, a release still
				// goes (where the mouse left), so a held button is not stuck
				if (action == WINDOW_MOUSE_MOVE)
					mouse_move(view, -1, -1, mods, true);
				else if (action == WINDOW_LBUTTON_UP || action == WINDOW_RBUTTON_UP || action == WINDOW_CBUTTON_UP)
				{
					cx = m_world_x, cy = m_world_y;
					goto deliver;
				}
				return true;
			}
			if (v->world)
				m_world_x = cx, m_world_y = cy;
		deliver:
			// over the site of the page: the site's (a held button stays with whom it went down on)
			if (!m_buttons)
			{
				const view_state* s = v->world ? nullptr : site_of(*v);
				const bool in = s && !s->site_off && cx >= v->site_x && cy >= v->site_y &&
								cx < v->site_x + v->site_w && cy < v->site_y + v->site_h;
				if (in != m_in_site)
				{
					mouse_move(mouse_view(), -1, -1, mods, true);
					m_in_site = in;
				}
			}
			if (m_in_site)
				cx -= iFloor(v->site_x), cy -= iFloor(v->site_y);
			switch (action)
			{
			case WINDOW_MOUSE_MOVE:			m_last_x = cx, m_last_y = cy; mouse_move(mouse_view(), cx, cy, mods, false); break;
			case WINDOW_LBUTTON_DOWN:		button(cx, cy, mb_left, mod_left, false); break;
			case WINDOW_LBUTTON_UP:			button(cx, cy, mb_left, mod_left, true); break;
			case WINDOW_RBUTTON_DOWN:		button(cx, cy, mb_right, mod_right, false); break;
			case WINDOW_RBUTTON_UP:			button(cx, cy, mb_right, mod_right, true); break;
			case WINDOW_CBUTTON_DOWN:		button(cx, cy, mb_middle, mod_middle, false); break;
			case WINDOW_CBUTTON_UP:			button(cx, cy, mb_middle, mod_middle, true); break;
			case WINDOW_MOUSE_WHEEL_UP:		note_input(); mouse_wheel(mouse_view(), cx, cy, 0, 120, mods); break;
			case WINDOW_MOUSE_WHEEL_DOWN:	note_input(); mouse_wheel(mouse_view(), cx, cy, 0, -120, mods); break;
			default: break;
			}
			return true;
		}

		bool OnKeyboardAction(int dik, EUIMessages action) override
		{
			if (action == WINDOW_KEY_PRESSED)
			{
				note_input();
				if (dik == DIK_ESCAPE && site_takes_esc())
				{
					webui_backend::site_exit_fullscreen(find(view)->site); // the window around the site stays
					return true;
				}
				if (dik == DIK_ESCAPE)
					keys_to_site(false); // Esc is for the window of the game around the site
				if (std::find(m_held.begin(), m_held.end(), dik) == m_held.end())
					m_held.push_back(dik);
				press(dik);
				m_repeat_dik = is_modifier(dik) ? 0 : dik;
				m_repeat_at = Device.dwTimeContinual + repeat_ms(true);
				view_state* vs = find(view);
				if (dik == DIK_ESCAPE && view == kTalkView && talk_escape())
					; // the talk: as kQUIT (closed if it may be broken, else the focus stays)
				else if (dik == DIK_ESCAPE && !(vs && vs->keep_esc))
					release_focus(); // Esc gives the input back to the game (the page hears it too)
			}
			else if (action == WINDOW_KEY_RELEASED)
			{
				// only a key the page heard go down: the key that opened the window (pressed before it) is not
				// released on the page, so a page closing on the keyup of its own hotkey does not close at once
				if (std::find(m_held.begin(), m_held.end(), dik) != m_held.end())
				{
					note_input();
					key_up(dik);
				}
				if (dik == m_repeat_dik)
					m_repeat_dik = 0;
			}
			return true;
		}

		bool OnKeyboardHold(int) override { return true; }

		int m_world_x = 0, m_world_y = 0; // the last point on a page on a model

		// the input leaves the page (focus lost, another view, the PDA put away): the keys and the buttons it heard go
		// down are let go on it first, so nothing stays held there (a drag, a held arrow, Shift)
		void reset_input()
		{
			if (find(view))
			{
				while (!m_held.empty())
					key_up(m_held.back());
				for (int b = 0; b < 3; ++b)
					if (m_buttons & kButtonFlag[b])
						button(m_last_x, m_last_y, kButton[b], kButtonFlag[b], true);
			}
			keys_to_site(false);
			if (m_in_site)
				webui_backend::mouse_move(mouse_view(), -1, -1, 0, true);
			m_in_site = false;
			m_held.clear();
			m_buttons = 0;
			m_repeat_dik = 0;
			m_clicks = 0;
		}

		// the site was closed: the keys are the page's again
		void site_gone()
		{
			m_in_site = false;
			if (!m_key_site)
				return;
			m_key_site = false;
			m_held.clear();
			m_repeat_dik = 0;
			webui_backend::focus(view, true);
		}

		// a text field of the site has the keyboard
		bool site_typing()
		{
			return m_key_site && key_view() != view && webui_backend::text_input(key_view());
		}
		// Esc is of the site now: a video of it is full screen (wherever the last click was)
		bool site_takes_esc()
		{
			view_state* v = find(view);
			view_state* s = v ? site_of(*v) : nullptr;
			return s && !s->site_off && webui_backend::site_fullscreen(v->site);
		}

	private:
		bool m_in_site = false;		// the mouse is over the site of the page (view_state::site)
		bool m_key_site = false;	// the keys go to it (it was clicked last)

		const std::string& mouse_view()
		{
			view_state* v = m_in_site ? find(view) : nullptr;
			return v && site_of(*v) ? v->site : view;
		}
		const std::string& key_view()
		{
			view_state* v = m_key_site ? find(view) : nullptr;
			return v && site_of(*v) ? v->site : view;
		}
		void keys_to_site(bool on)
		{
			if (on == m_key_site)
				return;
			while (!m_held.empty()) // nothing stays held on the one that loses them
				key_up(m_held.back());
			m_repeat_dik = 0;
			webui_backend::focus(key_view(), false);
			m_key_site = on;
			webui_backend::focus(key_view(), true);
		}

		static constexpr int kButtonFlag[3] = {webui_backend::mod_left, webui_backend::mod_right, webui_backend::mod_middle};
		static constexpr int kButtonIndex[3] = {0, 1, 2};
		static constexpr webui_backend::mouse_button kButton[3] = {webui_backend::mb_left, webui_backend::mb_right,
																	webui_backend::mb_middle};

		// the keyboard repeat of Windows: the delay 250-1000 ms, the rate 2.5-30 a second
		static u32 repeat_ms(bool first)
		{
			static u32 delay = 0, every = 0;
			if (!delay)
			{
				int d = 1, sp = 31;
				SystemParametersInfoW(SPI_GETKEYBOARDDELAY, 0, &d, 0);
				SystemParametersInfoW(SPI_GETKEYBOARDSPEED, 0, &sp, 0);
				delay = u32((std::clamp(d, 0, 3) + 1) * 250);
				every = u32(1000.0 / (2.5 + std::clamp(sp, 0, 31) * 27.5 / 31.0));
			}
			return first ? delay : every;
		}

		void key_up(int dik)
		{
			m_held.erase(std::remove(m_held.begin(), m_held.end(), dik), m_held.end());
			int scan, vk;
			dik_to_key(dik, scan, vk);
			if (vk)
				webui_backend::key(key_view(), vk, scan, true, key_mods());
		}

		// a click, a key, a wheel: the time it reached the game, for the path to the screen (webui_stats)
		void note_input()
		{
			if (view_state* v = find(view))
				if (!v->in_at)
					v->in_at = now_ms();
		}

		static bool is_modifier(int dik)
		{
			return dik == DIK_LSHIFT || dik == DIK_RSHIFT || dik == DIK_LCONTROL || dik == DIK_RCONTROL ||
				   dik == DIK_LMENU || dik == DIK_RMENU || dik == DIK_LWIN || dik == DIK_RWIN;
		}

		void press(int dik)
		{
			int scan, vk;
			dik_to_key(dik, scan, vk);
			if (!vk)
				return;
			const int mods = key_mods();
			webui_backend::key(key_view(), vk, scan, false, mods);
			if (const wchar_t c = key_char(dik, vk))
				webui_backend::key_char(key_view(), c, mods);
		}

		void button(int x, int y, webui_backend::mouse_button b, int flag, bool up)
		{
			m_last_x = x, m_last_y = y;
			note_input();
			if (!up)
			{
				keys_to_site(m_in_site);
				// the clicks of a double/triple click: close in time and place, the same button
				const u32 now = Device.dwTimeContinual;
				if (m_clicks && b == m_click_button && now - m_click_time < 450 && _abs(x - m_click_x) <= 4 &&
					_abs(y - m_click_y) <= 4)
					++m_clicks;
				else
					m_clicks = 1;
				m_click_button = b;
				m_click_time = now;
				m_click_x = x;
				m_click_y = y;
				m_buttons |= flag;
			}
			else
				m_buttons &= ~flag;
			webui_backend::mouse_click(mouse_view(), x, y, b, up, m_clicks ? m_clicks : 1, key_mods() | m_buttons);
		}

		int		m_buttons = 0;
		std::vector<int> m_held;	// the keys the page heard go down and not up yet
		int		m_last_x = 0, m_last_y = 0;
		int		m_repeat_dik = 0;
		u32		m_repeat_at = 0;
		int		m_clicks = 0;
		webui_backend::mouse_button m_click_button = webui_backend::mb_left;
		u32		m_click_time = 0;
		int		m_click_x = 0, m_click_y = 0;
	};

	web_dialog* g_dialog = nullptr;

	// the views over the main menu (webui.menu) and, in the menu, the focused one: drawn after the main menu in the
	// render sequence, as the console and the cursor (Device.seqRender: 4 - the menu, 3 here, 2 - the cursor). The list
	// of dialogs of the main menu is not drawn in all its render paths, this is
	// the frame the main menu renders the scene for a save's thumbnail: no page over it
	bool save_shot_frame()
	{
		return MainMenu() && MainMenu()->IsActive() && !MainMenu()->CanSkipSceneRendering();
	}

	class menu_render : public pureRender
	{
	public:
		void _BCL OnRender() override
		{
			if (g_state != working || !in_main_menu() || save_shot_frame())
				return;
			for (auto& it : g_views)
				if (it.second->menu && it.first != g_focused)
					draw_view(it.first, *it.second);
			if (view_state* v = find(g_focused))
				draw_view(g_focused, *v);
		}
	};
	menu_render g_menu_render;

	void release_focus()
	{
		if (g_focused.empty())
			return;
		const std::string view = g_focused;
		g_focused.clear();
		if (g_dialog)
		{
			if (g_dialog->IsShown())
				g_dialog->HideDialog();
			g_dialog->reset_input();
		}
		webui_backend::focus(view, false);
		webui_backend::mouse_move(view, -1, -1, 0, true);
		lua_event(view, "blur", "");
	}

	// a view asked the focus while CEF started (its browser not made yet): it gets it when it is made; meanwhile the
	// game keeps the input (a focus dialog over nothing froze the native menu)
	std::string g_focus_wanted;

	void set_focus(const std::string& name)
	{
		view_state* fv = find(name);
		if (fv && fv->pending)
		{
			g_focus_wanted = name;
			return;
		}
		if (g_focused == name || !fv || !shown_holder())
			return;
		g_focus_wanted.clear();
		release_focus();
		if (!g_dialog)
			g_dialog = xr_new<web_dialog>();
		// still "shown" but not in the holder that is shown now (a holder gone or left: a level loaded, the main menu
		// closed): ShowDialog would do nothing and no focused view would ever be drawn again
		if (g_dialog->IsShown())
		{
			if (g_dialog->GetHolder() && g_dialog->GetHolder() == shown_holder())
				g_dialog->HideDialog();
			else
			{
				static bool told = false;
				if (!told)
					Msg("~ webui: the focus dialog was left shown in a holder that is gone: reset");
				told = true;
				g_dialog->Show(false);
				g_dialog->SetHolder(nullptr);
			}
		}
		g_dialog->Enable(true); // a hidden dialog is disabled by its holder, showing it again does not enable it
		g_dialog->view = name;
		g_dialog->reset_input();
		g_focused = name;
		webui_backend::focus(name, true);
		g_dialog->ShowDialog(false);
		asked_to_show(name);
	}

	void print_stats(LPCSTR title, bool reset);
	void view_stat_lines(const std::string& name, const char* name_mark, view_state& v, double span, bool reset,
						 std::vector<std::string>& out);
	extern std::vector<std::string> g_closed_stats;
	extern double g_stats_from;
	double now_ms();

	// the web page on the 3D PDA's screen (webui.pda_screen): drawn by Level.cpp into the PDA's target instead of the
	// native window, the native window's mouse and keys go to it through a focus dialog that is never shown
	web_dialog*	g_pda_input = nullptr;

	void close_view(const std::string& name);

	// the site of a page away (webui.site_close, the page gone, the network taken back); why - told to the page
	void close_site(const std::string& name, const char* why = nullptr)
	{
		view_state* v = find(name);
		if (!v || v->site.empty())
			return;
		const std::string site = v->site;
		v->site.clear();
		if (find(site))
			close_view(site);
		if (g_dialog && g_focused == name)
			g_dialog->site_gone();
		if (g_pda_input && g_pda_view == name)
			g_pda_input->site_gone();
		if (why)
			webui_backend::send(name, std::string("{\"type\":\"webui.site\",\"closed\":\"") + why + "\"}");
	}

	void close_sites()
	{
		std::vector<std::string> names;
		for (auto& it : g_views)
			if (!it.second->site.empty())
				names.push_back(it.first);
		for (const std::string& n : names)
			close_site(n);
	}

	void close_view(const std::string& name)
	{
		close_site(name);
		if (name == g_pda_view)
			g_pda_view.clear();
		if (g_focus_wanted == name)
			g_focus_wanted.clear();
		if (g_focused == name)
			release_focus();
		// its numbers since the last webui_stats, for the next one (the warm-up view is not worth it)
		auto vit = g_views.find(name);
		if (vit != g_views.end() && name != kWarmView && g_closed_stats.size() < 64)
		{
			const std::string mark = name + " (closed)";
			view_stat_lines(name, mark.c_str(), *vit->second, _max(1.0, now_ms() - g_stats_from) / 1000.0, true,
							g_closed_stats);
		}
		webui_fx::clear_view(name); // its post-process, displacement, shake
		webui_anchors::clear(name);
		webui_backend::destroy(name);
		g_views.erase(name);
	}

	// --- the renderer reads the frames through this
	class texture_source : public IWebUITextureSource
	{
	public:
		bool frame(const char* view, WebUIFrame& f) override
		{
			webui_backend::frame_info i;
			if (!webui_backend::frame(view, i))
				return false;
			f.w = i.w;
			f.h = i.h;
			f.version = i.version;
			f.bits = i.bits;
			f.dirty_x = i.dirty_x;
			f.dirty_y = i.dirty_y;
			f.dirty_w = i.dirty_w;
			f.dirty_h = i.dirty_h;
			f.shared = i.shared;
			return true;
		}
		void taken(const char* view, unsigned version, unsigned us) override { webui_backend::taken(view, version, us); }
	};
	texture_source g_texture_source;

	std::wstring module_dir()
	{
		wchar_t exe[MAX_PATH] = {};
		GetModuleFileNameW(nullptr, exe, MAX_PATH);
		std::wstring dir(exe);
		const size_t slash = dir.find_last_of(L"\\/");
		return (slash == std::wstring::npos) ? std::wstring(L".") : dir.substr(0, slash);
	}

	// =================================================================================================================
	// the registry of the addons

	struct addon_t
	{
		std::string	folder;		// gamedata\webui\addons\<folder>
		std::string	name, version, author;
		int			priority = 0;
		int			requires = 0;
		std::string	theme;		// webui path of its CSS, "" - none
		std::string	module;		// webui path of its JS module for the pages of the kit, "" - none
		std::vector<std::string> pages;	// the page ids of the kit the module is for (empty: it says itself / all)
		std::vector<std::string> css;	// webui paths of the styles that come with the module
		std::vector<std::string> permissions;	// declared ([addon] permissions = ...), lower case
		std::vector<std::string> extends;	// the window ids its [extend] adds to
		std::vector<std::string> hosts;	// the hosts its pages may reach with the network permission ([addon] hosts)
		std::vector<std::string> embeds;	// the players of other sites it shows in a frame ([addon] embeds): "youtube"
		std::vector<std::string> sites;	// the whole sites it opens in a window ([addon] sites): "youtube", "google"
		std::vector<std::string> windows;	// the window ids its [windows] gives pages for (won or lost)
		std::vector<std::string> hud;		// the view names of its [hud] widgets
		std::string	description;	// [addon] description
		int			fps = 0;		// [addon] fps: the frame rate of its pages (0 - the default)
		struct dialog_t
		{
			std::string	name, text, answer, window, who;	// text, answer: cp1251 (the manifest is UTF-8)
			float		reach = 6.f;
		};
		std::vector<dialog_t> dialogs;	// [dialog] ("main") and [dialog:<name>]: a phrase that opens a window
		bool		enabled = true;	// the player's switch (webui_addon): off - listed, nothing of it loaded
		bool		builtin = false;// shipped with the mod (kBuiltinAddons): may declare the built-in-only permissions
		std::string	error;		// why it is off, "" - it works
	};

	// the addons shipped with the mod: the game's own pages (the main menu, the PDA, the tutorial). Trusted by their folder
	// here, never by their manifest ([addon] builtin = 1 alone gives nothing: any addon could write it). They get
	// exactly the permissions they declare, and only they may declare the built-in-only ones; the player may switch
	// them off (the native windows come back), the menu never offers to remove them
	const char* const kBuiltinAddons[] = {"menu", "pda", "tutorial"};
	// what only a built-in addon may declare (on when declared, never asked, not the player's switch)
	const char* const kBuiltinOnly[] = {"addons.manage", "addons.host", "ui.windows", "tasks.write",
										"options.write", "saves.write", "game.control", "map.write", "map.actions"};

	bool is_builtin_folder(const std::string& folder)
	{
		for (const char* b : kBuiltinAddons)
			if (folder == b)
				return true;
		return false;
	}
	bool is_builtin_only(const std::string& p)
	{
		for (const char* b : kBuiltinOnly)
			if (p == b)
				return true;
		return false;
	}

	// the addons the player switched off (webui_addon <folder> off; on is the default), saved in user.ltx
	std::set<std::string>	g_addon_off;
	bool					g_addons_changed = false;	// applied (one registry reload) at the next update

	struct page_t
	{
		std::string	page;		// webui path (relative to gamedata\webui) or a full URL
		std::string	addon;		// its name ("lua:<name>" for webui.register_window)
		int			priority = 0;
		int			order = 0;	// the load order: the later wins a tie
	};

	std::vector<addon_t>				g_addons;		// in the load order
	std::map<std::string, page_t>		g_lua_windows;	// webui.register_window, by window id
	std::map<std::string, page_t>		g_windows;		// the winner per window id
	std::map<std::string, page_t>		g_widgets;		// the winner per view name
	std::map<std::string, std::vector<std::string>>	g_extends;	// window id -> scripts/styles (webui paths)
	std::vector<std::string>			g_themes;		// webui paths, in the load order
	std::vector<std::string>			g_conflicts;
	bool								g_registry_built = false;
	bool								g_widgets_open = false;
	std::set<std::string>				g_widgets_native; // closed: their mode is native (sync_widgets)

	std::string content_root()
	{
		string_path p;
		FS.update_path(p, "$game_data$", "webui");
		return p;
	}

	// "a, b ,c" -> {"a", "b", "c"}
	std::vector<std::string> split_list(const std::string& s)
	{
		std::vector<std::string> r;
		size_t at = 0;
		while (at <= s.size())
		{
			size_t comma = s.find(',', at);
			if (comma == std::string::npos)
				comma = s.size();
			const std::string item = trim(s.substr(at, comma - at));
			if (!item.empty())
				r.push_back(item);
			at = comma + 1;
		}
		return r;
	}

	// a file of an addon -> its webui path; a full URL stays as it is
	std::string addon_path(const addon_t& a, const std::string& file)
	{
		if (file.find("://") != std::string::npos)
			return file;
		std::string f = file;
		for (char& c : f)
			if (c == '\\')
				c = '/';
		while (!f.empty() && f[0] == '/')
			f.erase(0, 1);
		return "addons/" + a.folder + "/" + f;
	}

	// an addon.ltx read straight from the disk: FS knows only the files that were there when the game started, and an
	// addon copied in while the game runs must be seen by webui_reload
	std::unique_ptr<CInifile> read_manifest(const std::string& path)
	{
		std::string data;
		HANDLE f = CreateFileA(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
							   0, nullptr);
		if (f == INVALID_HANDLE_VALUE)
			return nullptr;
		LARGE_INTEGER size;
		if (GetFileSizeEx(f, &size) && size.QuadPart > 0 && size.QuadPart < (1 << 20))
		{
			data.resize(size_t(size.QuadPart));
			DWORD got = 0;
			if (!ReadFile(f, &data[0], DWORD(data.size()), &got, nullptr))
				got = 0;
			data.resize(got);
		}
		CloseHandle(f);
		if (data.size() >= 3 && (unsigned char)data[0] == 0xEF && (unsigned char)data[1] == 0xBB &&
			(unsigned char)data[2] == 0xBF)
			data.erase(0, 3); // a BOM
		data += "\r\n";
		IReader r(&data[0], int(data.size()));
		return std::make_unique<CInifile>(&r, path.c_str());
	}

	// the values of a manifest as written: the ini parser of the engine drops the spaces outside quotes ("Grid
	// inventory" -> "Gridinventory"), so the texts (name, description, dialog phrases) are read here.
	// section (lower case) -> key (lower case) -> value (trimmed, one pair of quotes taken off, a ; comment cut)
	typedef std::map<std::string, std::map<std::string, std::string>> manifest_texts;
	manifest_texts read_manifest_texts(const std::string& path)
	{
		manifest_texts out;
		HANDLE f = CreateFileA(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
							   0, nullptr);
		if (f == INVALID_HANDLE_VALUE)
			return out;
		std::string data;
		LARGE_INTEGER size;
		if (GetFileSizeEx(f, &size) && size.QuadPart > 0 && size.QuadPart < (1 << 20))
		{
			data.resize(size_t(size.QuadPart));
			DWORD got = 0;
			if (!ReadFile(f, &data[0], DWORD(data.size()), &got, nullptr))
				got = 0;
			data.resize(got);
		}
		CloseHandle(f);
		std::string section;
		size_t pos = 0;
		while (pos < data.size())
		{
			size_t end = data.find('\n', pos);
			if (end == std::string::npos)
				end = data.size();
			std::string line = data.substr(pos, end - pos);
			pos = end + 1;
			// a ; comment, not inside quotes
			bool quoted = false;
			for (size_t i = 0; i < line.size(); ++i)
			{
				if (line[i] == '"')
					quoted = !quoted;
				else if (line[i] == ';' && !quoted)
				{
					line.erase(i);
					break;
				}
			}
			line = trim(line);
			if (line.size() >= 3 && (unsigned char)line[0] == 0xEF && (unsigned char)line[1] == 0xBB &&
				(unsigned char)line[2] == 0xBF)
				line = trim(line.substr(3)); // a BOM
			if (line.empty())
				continue;
			if (line[0] == '[')
			{
				const size_t close = line.find(']');
				section = close == std::string::npos ? std::string() : lower(trim(line.substr(1, close - 1)));
				continue;
			}
			const size_t eq = line.find('=');
			if (eq == std::string::npos || section.empty())
				continue;
			std::string value = trim(line.substr(eq + 1));
			if (value.size() >= 2 && value.front() == '"' && value.back() == '"')
				value = value.substr(1, value.size() - 2);
			out[section][lower(trim(line.substr(0, eq)))] = value;
		}
		return out;
	}

	// the language of the game: eng, rus, ukr, ...
	std::string game_language()
	{
		return lower(pSettings && pSettings->line_exist("string_table", "language") ? pSettings->r_string("string_table", "language") : "eng");
	}

	// key_<language of the game> (name_rus, description_rus, text_rus) if the manifest has it, else key; a Ukrainian game
	// takes the Russian text before the plain one
	std::string manifest_text(const manifest_texts& t, const std::string& section, const char* key)
	{
		auto s = t.find(section);
		if (s == t.end())
			return std::string();
		const std::string lang = game_language();
		for (const std::string& k : {std::string(key) + "_" + lang, std::string(key) + (lang == "ukr" ? "_rus" : ""), std::string(key)})
		{
			auto v = s->second.find(k);
			if (v != s->second.end() && !v->second.empty())
				return v->second;
		}
		return std::string();
	}

	// a domain name: labels of [a-z0-9-], two or more, not all digits at the end (no IP), not localhost
	bool valid_host(const std::string& h)
	{
		if (h.empty() || h.size() > 253 || h.find('.') == std::string::npos || h == "localhost" ||
			(h.size() > 10 && h.compare(h.size() - 10, 10, ".localhost") == 0) || h.front() == '.' || h.back() == '.')
			return false;
		bool label_digits = true;
		size_t label = 0;
		for (const char c : h)
		{
			if (c == '.')
			{
				if (!label)
					return false;
				label = 0;
				label_digits = true;
				continue;
			}
			if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-'))
				return false;
			if (!(c >= '0' && c <= '9'))
				label_digits = false;
			++label;
		}
		return label && !label_digits; // the top label has letters: not an IP
	}

	const size_t kMaxHosts = 8;
	const size_t kMaxNetList = 200;

	// what an addon asks of the network, as one word: "api.example.com,embed:youtube,site:google" (sorted), "" - nothing. The player's
	// "on" is saved with it and holds for exactly this list: an addon that wants another one is asked again
	std::string net_list(const addon_t& a)
	{
		std::vector<std::string> all = a.hosts;
		for (const std::string& e : a.embeds)
			all.push_back("embed:" + e);
		for (const std::string& s : a.sites)
			all.push_back("site:" + s);
		std::sort(all.begin(), all.end());
		all.erase(std::unique(all.begin(), all.end()), all.end());
		std::string r;
		for (const std::string& h : all)
			r += (r.empty() ? "" : ",") + h;
		return r;
	}

	void scan_addons()
	{
		g_addons.clear();
		const std::string root = content_root() + "\\addons";
		WIN32_FIND_DATAA fd;
		HANDLE h = FindFirstFileA((root + "\\*").c_str(), &fd);
		if (h == INVALID_HANDLE_VALUE)
			return;
		do
		{
			if (!(fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) || fd.cFileName[0] == '.')
				continue;
			const std::string manifest = root + "\\" + fd.cFileName + "\\addon.ltx";
			if (GetFileAttributesA(manifest.c_str()) == INVALID_FILE_ATTRIBUTES)
				continue;
			addon_t a;
			a.folder = lower(fd.cFileName);
			a.name = a.folder;
			a.enabled = !g_addon_off.count(a.folder);
			a.builtin = is_builtin_folder(a.folder);
			std::unique_ptr<CInifile> man = read_manifest(manifest);
			if (!man)
				continue;
			CInifile& ini = *man;
			if (ini.section_exist("addon"))
			{
				auto str = [&](LPCSTR key) {
					return ini.line_exist("addon", key) ? trim(ini.r_string("addon", key) ? ini.r_string("addon", key) : "")
														: std::string();
				};
				const manifest_texts texts = read_manifest_texts(manifest);
				auto text = [&](LPCSTR key) { return manifest_text(texts, "addon", key); };
				if (!text("name").empty())
					a.name = text("name");
				a.version = text("version");
				a.author = text("author");
				a.description = utf8_to_game(text("description"));
				a.fps = atoi(str("fps").c_str());
				// addon.ltx is UTF-8 (a page and the docs say so): Lua and the log want the code page of the game
				a.name = utf8_to_game(a.name);
				a.version = utf8_to_game(a.version);
				a.author = utf8_to_game(a.author);
				a.priority = atoi(str("priority").c_str());
				a.requires = atoi(str("requires").c_str());
				if (!str("theme").empty())
					a.theme = addon_path(a, str("theme"));
				if (!str("module").empty())
					a.module = addon_path(a, str("module"));
				for (const std::string& pg : split_list(str("pages")))
					a.pages.push_back(lower(pg));
				for (const std::string& c : split_list(str("css")))
					a.css.push_back(addon_path(a, c));
				if (atoi(str("builtin").c_str()) && !a.builtin)
					Msg("! webui: the addon [%s] says builtin = 1: only the addons shipped with the mod are (it is an "
						"ordinary addon)", a.folder.c_str());
				for (const std::string& pm : split_list(str("permissions")))
				{
					const std::string perm = lower(pm);
					if (is_builtin_only(perm) && !a.builtin)
					{
						Msg("! webui: the addon [%s] may not have %s (the built-in addons only): refused", a.folder.c_str(),
							perm.c_str());
						continue;
					}
					a.permissions.push_back(perm);
				}
				for (const std::string& e : split_list(str("embeds")))
				{
					const std::string em = lower(e);
					if (em == "youtube")
						a.embeds.push_back(em);
					else
						Msg("! webui: the addon [%s]: the embed [%s] is not known (youtube)", a.folder.c_str(), em.c_str());
				}
				for (const std::string& s : split_list(str("sites")))
				{
					const std::string site = lower(s);
					if (webui_backend::site_known(site))
						a.sites.push_back(site);
					else
						Msg("! webui: the addon [%s]: the site [%s] is not known (youtube, google)", a.folder.c_str(),
							site.c_str());
				}
				for (const std::string& h : split_list(str("hosts")))
				{
					const std::string host = lower(h);
					// the player reads the whole list in the question, and the answer is saved with it: a short one
					if (valid_host(host) && (a.hosts.size() >= kMaxHosts || net_list(a).size() + host.size() > kMaxNetList))
						Msg("! webui: the addon [%s]: too many hosts, [%s] is not taken (at most %u)", a.folder.c_str(),
							host.c_str(), u32(kMaxHosts));
					else if (valid_host(host))
						a.hosts.push_back(host);
					else
						Msg("! webui: the addon [%s]: the host [%s] is not taken (a domain name like api.example.com: "
							"no IP, no localhost, no single label)", a.folder.c_str(), host.c_str());
				}
			}
			else
				a.error = "no [addon] section";
			// the talk phrases that open a window of the addon (the kit's DXML script adds them to the dialogs)
			for (const auto& sect : ini.sections())
			{
				const std::string sn = lower(sect.Name.c_str());
				if (sn != "dialog" && sn.rfind("dialog:", 0) != 0)
					continue;
				auto val = [&](LPCSTR key) {
					return ini.line_exist(sect.Name, key) && ini.r_string(sect.Name, key)
							   ? trim(ini.r_string(sect.Name, key))
							   : std::string();
				};
				const manifest_texts texts = read_manifest_texts(manifest); // the phrases with their spaces
				auto text = [&](LPCSTR key) { return manifest_text(texts, sn, key); };
				addon_t::dialog_t d;
				d.name = sn == "dialog" ? "main" : sn.substr(7);
				d.text = utf8_to_game(text("text"));
				d.answer = utf8_to_game(text("answer"));
				d.window = lower(val("window"));
				d.who = lower(val("who"));
				if (d.who != "stalker" && d.who != "trader" && d.who != "any")
					d.who = "stalker";
				const std::string reach = val("reach");
				d.reach = reach.empty() ? 6.f : clampr(float(atof(reach.c_str())), 1.f, 50.f);
				if (d.name.empty() || d.name.size() > 48 || d.text.empty() || window_id(d.window.c_str()).empty())
				{
					Msg("! webui: the addon [%s]: [%s] needs text and a window id", a.folder.c_str(), sect.Name.c_str());
					continue;
				}
				if (a.dialogs.size() < 16)
					a.dialogs.push_back(d);
			}
			if (a.folder == "core")
				a.error = "the name \"core\" is reserved for the pages of the game";
			else if (a.requires > kApiVersion)
				a.error = "needs the webui API " + std::to_string(a.requires) + ", this one is " +
						  std::to_string(kApiVersion);
			g_addons.push_back(a);
		} while (FindNextFileA(h, &fd));
		FindClose(h);
		std::stable_sort(g_addons.begin(), g_addons.end(), [](const addon_t& x, const addon_t& y) {
			return x.priority != y.priority ? x.priority < y.priority : x.folder < y.folder;
		});
	}

	// the candidates of an id -> the winner; the losers into the conflicts
	void resolve(LPCSTR what, const std::map<std::string, std::vector<page_t>>& candidates,
				 std::map<std::string, page_t>& out)
	{
		out.clear();
		for (const auto& it : candidates)
		{
			const std::vector<page_t>& c = it.second;
			size_t best = 0;
			for (size_t i = 1; i < c.size(); ++i)
				if (c[i].priority > c[best].priority ||
					(c[i].priority == c[best].priority && c[i].order > c[best].order))
					best = i;
			out[it.first] = c[best];
			for (size_t i = 0; i < c.size(); ++i)
			{
				if (i == best)
					continue;
				string512 line;
				xr_sprintf(line, "%s [%s]: %s (priority %d) wins over %s (priority %d)%s", what, it.first.c_str(),
						   c[best].addon.c_str(), c[best].priority, c[i].addon.c_str(), c[i].priority,
						   c[i].priority == c[best].priority ? ", the same priority: the later in the load order" : "");
				g_conflicts.push_back(line);
			}
		}
	}

	void close_widgets();

	// --- the permissions of the addons. The pages of the game (not under addons\) are a part of the game: all of them.
	// Every addon may read (the *.read ones); the rest only when its manifest declares them; the dangerous ones the
	// player can switch off per addon (webui_permission). "network" is on only for the list of sites the player saw
	// (net_list), and for no one while webui_network is 0
	const char* const kReadPermissions[] = {"game.read", "actor.read", "inventory.read", "world.read"};
	const char* const kDangerous[] = {"inventory.write", "money.write", "actor.write", "spawn", "world.write",
									  "relations.write", "network"};
	enum perm_switch { perm_off = 0, perm_on = 1, perm_ask = 2, perm_session = 3 }; // session: on, never saved
	std::map<std::string, std::string> g_net_agreed;	// addon -> the net_list the player agreed to
	int g_network = 1;									// webui_network: 0 - no addon reaches the network
	std::map<std::string, std::map<std::string, int>> g_perm_switch; // addon -> permission -> perm_switch (the player's)

	bool is_read_permission(const std::string& p)
	{
		for (const char* r : kReadPermissions)
			if (p == r)
				return true;
		return false;
	}
	bool is_dangerous(const std::string& p)
	{
		for (const char* d : kDangerous)
			if (p == d)
				return true;
		return false;
	}

	bool permission_declared(const addon_t& a, const char* perm)
	{
		return std::find(a.permissions.begin(), a.permissions.end(), perm) != a.permissions.end();
	}

	const addon_t* find_addon(const std::string& folder)
	{
		for (const addon_t& a : g_addons)
			if (a.folder == folder)
				return &a;
		return nullptr;
	}

	// "on", "off", "ask" (a dangerous one: the game asks the player at the first use), "undeclared" (never)
	const char* permission_state(const std::string& addon, const std::string& perm)
	{
		if (addon == "core")
			return "on";
		const addon_t* a = find_addon(addon);
		if (!a || !a->error.empty())
			return "undeclared";
		if (!a->enabled)
			return "off"; // switched off by the player: not even the reads
		if (is_read_permission(perm))
			return "on";
		if (std::find(a->permissions.begin(), a->permissions.end(), perm) == a->permissions.end())
			return "undeclared";
		if (is_builtin_only(perm))
			return a->builtin ? "on" : "undeclared"; // never asked, not the player's switch
		const bool net = perm == "network";
		const std::string list = net ? net_list(*a) : std::string();
		if (net && list.empty())
			return "undeclared"; // no sites named: nothing to allow
		if (net && !g_network)
			return "off";
		auto sw = g_perm_switch.find(addon);
		if (sw != g_perm_switch.end())
		{
			auto it = sw->second.find(perm);
			if (it != sw->second.end())
			{
				const bool on = it->second == perm_on || it->second == perm_session;
				if (on && net)
				{
					auto ag = g_net_agreed.find(addon);
					return ag != g_net_agreed.end() && ag->second == list ? "on" : "ask"; // another list: ask again
				}
				return on ? "on" : it->second == perm_off ? "off" : "ask";
			}
		}
		return is_dangerous(perm) ? "ask" : "on";
	}

	bool permitted(const std::string& addon, const std::string& perm)
	{
		return 0 == xr_strcmp(permission_state(addon, perm), "on");
	}

	// what the addons may reach, to the browser: the CSP of their pages has what they declare, the filter of the
	// requests lets it through only while the player allows it (so an answer works at once, without a reload)
	void publish_hosts()
	{
		std::map<std::string, webui_backend::net_rule> rules;
		for (const addon_t& a : g_addons)
			if (permission_declared(a, "network") && !net_list(a).empty())
			{
				webui_backend::net_rule& r = rules[a.folder];
				r.hosts = a.hosts;
				r.youtube = std::find(a.embeds.begin(), a.embeds.end(), "youtube") != a.embeds.end();
				r.sites = a.sites;
				r.on = permitted(a.folder, "network");
			}
		webui_backend::set_allowed_hosts(rules);
		// the sites open now of an addon that may not any more: away at once
		std::vector<std::string> gone;
		for (auto& it : g_views)
			if (!it.second->site.empty())
			{
				const view_state* s = site_of(*it.second);
				auto r = rules.find(s ? s->site_addon : std::string());
				if (r == rules.end() || !r->second.on)
					gone.push_back(it.first);
			}
		for (const std::string& n : gone)
			close_site(n, "permission");
	}

	// reads the addons again and gives the browser the themes and the extensions
	void build_registry()
	{
		scan_addons();
		g_conflicts.clear();
		g_themes.clear();
		g_extends.clear();
		std::map<std::string, std::vector<page_t>> windows, widgets;
		int order = 0;
		for (const addon_t& a : g_addons)
		{
			if (!a.error.empty())
			{
				Msg("! webui: the addon [%s] is off: %s", a.folder.c_str(), a.error.c_str());
				continue;
			}
			const std::string manifest = content_root() + "\\addons\\" + a.folder + "\\addon.ltx";
			std::unique_ptr<CInifile> man = read_manifest(manifest);
			if (!man)
				continue;
			CInifile& ini = *man;
			auto each = [&](LPCSTR sect, auto&& fn) {
				if (!ini.section_exist(sect))
					return;
				for (const auto& item : ini.r_section(sect).Data)
					if (item.first.size())
						fn(lower(item.first.c_str()), trim(item.second.size() ? item.second.c_str() : ""));
			};
			addon_t& am = const_cast<addon_t&>(a);
			// what it adds is listed either way (the addons page shows it); only an enabled one registers it
			each("windows", [&](const std::string& id, const std::string& page) {
				if (window_id(id.c_str()).empty() || page.empty())
					return;
				am.windows.push_back(id);
				if (a.enabled)
					windows[id].push_back(page_t{addon_path(a, page), a.name, a.priority, order++});
			});
			each("hud", [&](const std::string& view, const std::string& page) {
				if (view_name(view.c_str()).empty() || page.empty())
					return;
				am.hud.push_back(view);
				if (a.enabled)
					widgets[view].push_back(page_t{addon_path(a, page), a.name, a.priority, order++});
			});
			each("extend", [&](const std::string& id, const std::string& files) {
				am.extends.push_back(id);
				if (a.enabled)
					for (const std::string& f : split_list(files))
						g_extends[id].push_back(addon_path(a, f));
			});
			if (!a.enabled)
			{
				Msg("~ webui: the addon [%s] is switched off by the player (webui_addon %s on)", a.folder.c_str(),
					a.folder.c_str());
				continue;
			}
			if (!a.theme.empty())
				g_themes.push_back(a.theme);
		}
		for (const auto& it : g_lua_windows)
		{
			page_t p = it.second;
			p.order = order++;
			windows[it.first].push_back(p);
		}
		resolve("window", windows, g_windows);
		resolve("widget", widgets, g_widgets);

		// the themes: one CSS that imports them in the load order (the pages get it after their own styles)
		std::string css = "/* webui: the themes of the addons, in the load order */\n";
		for (const std::string& t : g_themes)
			css += "@import url(\"" + std::string(t.find("://") == std::string::npos ? "/" : "") + t + "\");\n";
		webui_backend::set_file("__themes.css", css);
		// the extensions: into the page of the window that wins
		webui_backend::clear_page_extras();
		for (const auto& it : g_extends)
		{
			auto w = g_windows.find(it.first);
			if (w == g_windows.end() || w->second.page.find("://") != std::string::npos)
				continue;
			std::string html;
			for (const std::string& f : it.second)
			{
				const std::string url = (f.find("://") == std::string::npos ? "/" : "") + f;
				const size_t dot = f.rfind('.');
				if (dot != std::string::npos && lower(f.substr(dot)) == ".css")
					html += "<link rel=\"stylesheet\" href=\"" + url + "\" data-webui-extend>";
				else
					html += "<script defer src=\"" + url + "\" data-webui-extend></script>";
			}
			webui_backend::set_page_extra(w->second.page, html);
		}
		for (const std::string& c : g_conflicts)
			Msg("~ webui: conflict: %s", c.c_str());
		for (const addon_t& a : g_addons)
		{
			if (!a.enabled)
				continue;
			std::string danger;
			for (const std::string& pm : a.permissions)
				if (is_dangerous(pm))
					danger += (danger.empty() ? "" : ", ") + pm + " (" + permission_state(a.folder, pm) + ")";
			if (!danger.empty())
				Msg("~ webui: the addon [%s] asks for %s (webui_permission %s <permission> on|off|ask)", a.folder.c_str(),
					danger.c_str(), a.folder.c_str());
		}
		publish_hosts();
		Msg("* webui: %u addon(s) (%u switched off), %u window page(s), %u HUD widget(s), %u theme(s), %u conflict(s)",
			u32(g_addons.size()), u32(std::count_if(g_addons.begin(), g_addons.end(), [](const addon_t& a) { return !a.enabled; })), u32(g_windows.size()), u32(g_widgets.size()), u32(g_themes.size()),
			u32(g_conflicts.size()));
		FlushLog();
		g_registry_built = true;
		// the widgets open again with what won now
		close_widgets();
	}

	void ensure_registry()
	{
		if (!g_registry_built)
			build_registry();
	}

	u32 window_mode(const std::string& id)
	{
		auto it = g_window_modes.find(id);
		return it != g_window_modes.end() ? it->second : g_ui_mode;
	}

	bool ensure_init();
	bool open_view(LPCSTR name_, LPCSTR page, int w, int h);

	// the page for window id in web mode, "" - the native window
	std::string route(const std::string& id)
	{
		ensure_registry();
		if (id.empty() || window_mode(id) != mode_web)
			return std::string();
		auto it = g_windows.find(id);
		if (it == g_windows.end())
			return std::string();
		if (!ensure_init())
			return std::string(); // no browser: the native window
		return it->second.page;
	}

	void close_widgets()
	{
		std::vector<std::string> names;
		for (auto& it : g_views)
			if (it.second->widget)
				names.push_back(it.first);
		for (const std::string& name : names) // Lua may close or open views from the events of close_view
			if (find(name))
				close_view(name);
		g_widgets_open = false;
	}

	// the mode of a HUD widget: webui_window hud:<name>, else webui_mode. hud_web replaces the bars of the game, its
	// window id is "hud" (its script and README)
	bool widget_web(const std::string& name)
	{
		const std::string id = "hud:" + name;
		if (name == "hud_web" && !g_window_modes.count(id))
			return window_mode("hud") == mode_web;
		return window_mode(id) == mode_web;
	}

	void open_widgets()
	{
		g_widgets_open = true;
		g_widgets_native.clear();
		if (g_widgets.empty() || g_state != working)
			return;
		for (const auto& it : g_widgets)
		{
			if (find(it.first))
				continue; // a view of a script has the name
			if (!widget_web(it.first))
			{
				g_widgets_native.insert(it.first);
				continue;
			}
			if (open_view(it.first.c_str(), it.second.page.c_str(), 0, 0))
				if (view_state* v = find(it.first))
				{
					v->hud = true;
					v->widget = true;
				}
		}
	}

	void lua_event(const std::string& view, LPCSTR kind, const std::string& data);

	// the mode changed in a level: the widgets of native mode go, the ones of web mode come back
	void sync_widgets()
	{
		if (!g_widgets_open || g_state != working)
			return;
		std::vector<std::string> gone;
		bool back = false;
		for (const auto& it : g_widgets)
		{
			const bool web = widget_web(it.first);
			if (web && g_widgets_native.count(it.first))
				back = true;
			else if (!web && !g_widgets_native.count(it.first))
				gone.push_back(it.first);
		}
		for (const std::string& name : gone)
		{
			g_widgets_native.insert(name);
			view_state* v = find(name);
			if (!v || !v->widget)
				continue; // a view of a script has the name
			close_view(name);
			Msg("* webui: the HUD widget [%s] is closed: native mode", name.c_str());
			lua_event(name, "closed", "native"); // its script gives the native HUD back
		}
		if (back)
			open_widgets();
	}

	// =================================================================================================================
	// the textures of the game for the pages (the engine answers these paths of https://webui.local/ itself, on the
	// main thread, read through FS: archives and MO2 work):
	//   tex/<file>.png          a texture file ("ui/ui_common"), whole
	//   tex-region/<id>.png     a named region of the atlases (configs\ui\textures_descr\*.xml)
	//   tex-regions.json        { "version": 1, "regions": { id: { file, x, y, w, h } } }
	//   icon/<section>.png      the inventory icon of an item section (inv_grid_x/y/width/height x 50 on its
	//                           icons_texture or ui\ui_icon_equipment)
	// Read only; paths of letters, digits, _ - . and '/', never "..". Decoded files and PNGs are cached until
	// webui_reload.

	struct image_t
	{
		unsigned w = 0, h = 0;
		std::vector<unsigned char> rgba;
	};
	std::map<std::string, std::string>				g_png;			// request path -> the answer
	size_t											g_png_bytes = 0;
	struct region_t
	{
		std::string file;
		int x = 0, y = 0, w = 0, h = 0;
	};
	std::map<std::string, region_t>					g_regions;		// id -> region
	std::map<std::string, std::string>				g_regions_lower;// lower-case id -> id
	enum regions_state_t { regions_none, regions_reading, regions_done };
	regions_state_t									g_regions_state = regions_none;
	std::vector<std::string>						g_region_files;	// textures_descr\*.xml, in the order of names
	size_t											g_region_next = 0;
	std::string										g_regions_json;
	std::set<std::string>							g_sent_files;	// .dds files given to the worker since a clear

	// --- the texture worker: the decode of a .dds (the renderer's, a device of its own) and the PNG off the main
	// thread; the main thread reads the files (FS is its) and answers the requests
	struct tex_job
	{
		unsigned	id = 0;
		std::string	path, file, bytes;	// bytes: the .dds, when the worker may not have this file decoded
		int			x = 0, y = 0, w = 1 << 20, h = 1 << 20;
	};
	struct tex_result
	{
		tex_job		job;
		int			status = 0;			// 200, 404; 0 - the worker needs the bytes of job.file
		std::string	png;
	};
	bool encode_png(const image_t& img, int x, int y, int w, int h, std::string& out);

	class tex_worker
	{
	public:
		~tex_worker() { stop(); }
		void post(tex_job&& j)
		{
			{
				std::lock_guard<std::mutex> l(m_lock);
				if (!m_thread.joinable())
				{
					m_stop = false;
					m_thread = std::thread([this] { run(); });
				}
				m_jobs.push_back(std::move(j));
			}
			m_cv.notify_one();
		}
		bool take(tex_result& r)
		{
			std::lock_guard<std::mutex> l(m_lock);
			if (m_done.empty())
				return false;
			r = std::move(m_done.front());
			m_done.pop_front();
			return true;
		}
		void clear_cache()
		{
			std::lock_guard<std::mutex> l(m_lock);
			m_clear = true;
		}
		void stop()
		{
			{
				std::lock_guard<std::mutex> l(m_lock);
				m_stop = true;
			}
			m_cv.notify_one();
			if (m_thread.joinable())
				m_thread.join();
			m_jobs.clear();
			m_done.clear();
			m_cache.clear();
			m_order.clear();
		}

	private:
		void run()
		{
			const HRESULT co = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
			for (;;)
			{
				tex_job job;
				{
					std::unique_lock<std::mutex> l(m_lock);
					m_cv.wait(l, [this] { return m_stop || !m_jobs.empty(); });
					if (m_stop)
						break;
					job = std::move(m_jobs.front());
					m_jobs.pop_front();
					if (m_clear)
					{
						m_cache.clear();
						m_order.clear();
						m_clear = false;
					}
				}
				tex_result r;
				r.status = work(job, r.png);
				r.job = std::move(job);
				r.job.bytes.clear();
				std::lock_guard<std::mutex> l(m_lock);
				m_done.push_back(std::move(r));
			}
			if (SUCCEEDED(co))
				CoUninitialize();
		}

		int work(const tex_job& job, std::string& png)
		{
			std::shared_ptr<image_t> img;
			auto it = m_cache.find(job.file);
			if (it != m_cache.end())
				img = it->second;
			else
			{
				if (job.bytes.empty())
					return 0; // the main thread reads the file
				img = std::make_shared<image_t>();
				if (!g_webui_decode_texture ||
					!g_webui_decode_texture(job.bytes.data(), unsigned(job.bytes.size()), img->rgba, img->w, img->h) ||
					!img->w || !img->h)
					return 404;
				m_cache[job.file] = img;
				m_order.push_back(job.file);
				while (m_order.size() > 6) // the last few atlases: up to ~0.4 GB of pixels
				{
					m_cache.erase(m_order.front());
					m_order.pop_front();
				}
			}
			return encode_png(*img, job.x, job.y, job.w, job.h, png) ? 200 : 404;
		}

		std::mutex											m_lock;
		std::condition_variable								m_cv;
		std::thread											m_thread;
		std::deque<tex_job>									m_jobs;
		std::deque<tex_result>								m_done;
		bool												m_stop = false, m_clear = false;
		std::map<std::string, std::shared_ptr<image_t>>	m_cache;	// the worker's only
		std::deque<std::string>								m_order;
	};
	tex_worker						g_tex_worker;
	std::deque<tex_job>				g_need_bytes;	// the worker asked for these files
	// a file goes into the cache of Windows on a thread of its own first: a big atlas off a hard drive took this thread
	// 0.1-0.3 s (the first pages of the menu)
	struct tex_read
	{
		tex_job				job;
		load_io::job_ptr	io;
	};
	std::unique_ptr<load_io::disk_reader>	g_tex_reader;
	std::deque<tex_read>			g_tex_reads;
	std::deque<tex_job>				g_wait_regions;	// requests that need the regions (read a few files a frame)

	void clear_textures()
	{
		g_png.clear();
		g_png_bytes = 0;
		g_regions.clear();
		g_regions_lower.clear();
		g_regions_state = regions_none;
		g_region_files.clear();
		g_region_next = 0;
		g_regions_json.clear();
		g_sent_files.clear();
		g_tex_worker.clear_cache();
	}

	// "ui/ui_common" -> "ui\\ui_common"; false - not a texture path
	bool texture_path(std::string p, std::string& out)
	{
		p = lower(p);
		for (char& c : p)
			if (c == '/')
				c = '\\';
		for (const char* ext : {".png", ".dds"})
			if (p.size() > 4 && p.compare(p.size() - 4, 4, ext) == 0)
				p.erase(p.size() - 4);
		if (p.empty() || p[0] == '\\' || p.find("..") != std::string::npos || p.size() > 200)
			return false;
		for (const char c : p)
			if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.' || c == '\\'))
				return false;
		out = p;
		return true;
	}

	// a rect of the pixels (clipped) -> PNG (WIC; on the worker, a COM thread of its own)
	bool encode_png(const image_t& img, int x, int y, int w, int h, std::string& out)
	{
		const int x0 = _max(0, x), y0 = _max(0, y);
		const int x1 = _min(int(img.w), x + w), y1 = _min(int(img.h), y + h);
		if (x1 <= x0 || y1 <= y0)
			return false;
		const UINT cw = UINT(x1 - x0), ch = UINT(y1 - y0);
		std::vector<unsigned char> bgra(size_t(cw) * ch * 4);
		for (UINT r = 0; r < ch; ++r)
		{
			const unsigned char* from = &img.rgba[(size_t(y0 + r) * img.w + x0) * 4];
			unsigned char* to = &bgra[size_t(r) * cw * 4];
			for (UINT i = 0; i < cw; ++i)
			{
				to[i * 4 + 0] = from[i * 4 + 2];
				to[i * 4 + 1] = from[i * 4 + 1];
				to[i * 4 + 2] = from[i * 4 + 0];
				to[i * 4 + 3] = from[i * 4 + 3];
			}
		}
		bool ok = false;
		IWICImagingFactory* f = nullptr;
		IStream* st = nullptr;
		IWICBitmapEncoder* enc = nullptr;
		IWICBitmapFrameEncode* frame = nullptr;
		if (SUCCEEDED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&f))) &&
			SUCCEEDED(CreateStreamOnHGlobal(nullptr, TRUE, &st)) &&
			SUCCEEDED(f->CreateEncoder(GUID_ContainerFormatPng, nullptr, &enc)) &&
			SUCCEEDED(enc->Initialize(st, WICBitmapEncoderNoCache)) &&
			SUCCEEDED(enc->CreateNewFrame(&frame, nullptr)) && SUCCEEDED(frame->Initialize(nullptr)) &&
			SUCCEEDED(frame->SetSize(cw, ch)))
		{
			WICPixelFormatGUID fmt = GUID_WICPixelFormat32bppBGRA;
			if (SUCCEEDED(frame->SetPixelFormat(&fmt)) && IsEqualGUID(fmt, GUID_WICPixelFormat32bppBGRA) &&
				SUCCEEDED(frame->WritePixels(ch, cw * 4, UINT(bgra.size()), bgra.data())) &&
				SUCCEEDED(frame->Commit()) && SUCCEEDED(enc->Commit()))
			{
				STATSTG stat = {};
				HGLOBAL hg = nullptr;
				if (SUCCEEDED(st->Stat(&stat, STATFLAG_NONAME)) && SUCCEEDED(GetHGlobalFromStream(st, &hg)))
				{
					if (const void* p = GlobalLock(hg))
					{
						out.assign((const char*)p, size_t(stat.cbSize.QuadPart));
						GlobalUnlock(hg);
						ok = true;
					}
				}
			}
		}
		if (frame) frame->Release();
		if (enc) enc->Release();
		if (st) st->Release();
		if (f) f->Release();
		return ok;
	}

	// the regions of the atlases, as the engine reads them (CMainMenu::ReadTextureInfo: the files in the order of
	// their names, a later one wins an id). Read a few files a frame (all of them take long): the requests that need
	// them wait
	void read_region_file(const std::string& file_name)
	{
		string_path drive, dir, name;
		_splitpath(file_name.c_str(), drive, dir, name, 0);
		xr_strcat(name, ".xml");
		CUIXml xml;
		xml.Load(CONFIG_PATH, "ui\\textures_descr", name);
		const int files = xml.GetNodesNum("", 0, "file");
		for (int fi = 0; fi < files; ++fi)
		{
			LPCSTR file = xml.ReadAttrib("file", fi, "name");
			XML_NODE* node = xml.NavigateToNode("file", fi);
			if (!file || !node)
				continue;
			const int n = xml.GetNodesNum(node, "texture");
			for (int i = 0; i < n; ++i)
			{
				LPCSTR id = xml.ReadAttrib(node, "texture", i, "id");
				if (!id || !*id)
					continue;
				region_t r;
				r.file = file;
				for (char& c : r.file)
					c = (c == '\\') ? '/' : char(tolower((unsigned char)c));
				r.x = iFloor(xml.ReadAttribFlt(node, "texture", i, "x") + .5f);
				r.y = iFloor(xml.ReadAttribFlt(node, "texture", i, "y") + .5f);
				r.w = iFloor(xml.ReadAttribFlt(node, "texture", i, "width") + .5f);
				r.h = iFloor(xml.ReadAttribFlt(node, "texture", i, "height") + .5f);
				g_regions[id] = r;
				g_regions_lower[lower(id)] = id;
			}
		}
	}

	// true - all read
	bool read_regions_step(CTimer& timer, double budget_ms)
	{
		if (g_regions_state == regions_done)
			return true;
		if (g_regions_state == regions_none)
		{
			FS_FileSet fset;
			FS.file_list(fset, "$game_config$", FS_ListFiles, "ui\\textures_descr\\*.xml");
			g_region_files.clear();
			for (const auto& item : fset)
				g_region_files.push_back(item.name.c_str());
			g_region_next = 0;
			g_regions_state = regions_reading;
		}
		while (g_region_next < g_region_files.size())
		{
			read_region_file(g_region_files[g_region_next++]);
			if (timer.GetElapsed_sec() * 1000.0 >= budget_ms)
				return false;
		}
		g_regions_json = "{\"version\":1,\"regions\":{";
		bool first = true;
		for (const auto& it : g_regions)
		{
			g_regions_json += (first ? "" : ",") + json_string(it.first) + ":{\"file\":" + json_string(it.second.file) +
							  ",\"x\":" + std::to_string(it.second.x) + ",\"y\":" + std::to_string(it.second.y) +
							  ",\"w\":" + std::to_string(it.second.w) + ",\"h\":" + std::to_string(it.second.h) + "}";
			first = false;
		}
		g_regions_json += "}}";
		g_regions_state = regions_done;
		return true;
	}

	const region_t* find_region(const std::string& id)
	{
		auto it = g_regions.find(id);
		if (it != g_regions.end())
			return &it->second;
		auto low = g_regions_lower.find(lower(id));
		return low == g_regions_lower.end() ? nullptr : &g_regions[low->second];
	}

	bool needs_regions(const std::string& path)
	{
		const std::string low = lower(path);
		return low == "tex-regions.json" || low.rfind("tex-region/", 0) == 0;
	}

	bool save_thumb_file(const std::string& path, std::string& name, std::string& key);

	// a request -> a job for the worker (the file and the rect): 200, or a status to answer now
	int resolve_texture(const std::string& path, tex_job& job)
	{
		auto strip_png = [](std::string v) {
			if (v.size() > 4 && lower(v.substr(v.size() - 4)) == ".png")
				v.erase(v.size() - 4);
			return v;
		};
		auto safe_name = [](const std::string& v) {
			if (v.empty() || v.size() > 128)
				return false;
			for (const char c : v)
				if (!isalnum((unsigned char)c) && c != '_' && c != '-' && c != '.')
					return false;
			return v.find("..") == std::string::npos;
		};
		if (!g_webui_decode_texture)
			return 404;
		job.path = path;
		const std::string low = lower(path);
		if (low.rfind("save-thumb/", 0) == 0)
		{
			std::string name;
			if (!save_thumb_file(path, name, job.file))
				return 404;
		}
		else if (low.rfind("tex/", 0) == 0)
		{
			if (!texture_path(path.substr(4), job.file))
				return 404;
		}
		else if (low.rfind("tex-region/", 0) == 0)
		{
			const std::string id = strip_png(path.substr(11));
			const region_t* r = safe_name(id) ? find_region(id) : nullptr;
			if (!r || !texture_path(r->file, job.file))
				return 404;
			job.x = r->x, job.y = r->y, job.w = r->w, job.h = r->h;
		}
		else if (low.rfind("icon/", 0) == 0)
		{
			const std::string sec = strip_png(path.substr(5));
			if (!safe_name(sec) || !pSettings->section_exist(sec.c_str()) ||
				!pSettings->line_exist(sec.c_str(), "inv_grid_x") || !pSettings->line_exist(sec.c_str(), "inv_grid_y"))
				return 404;
			const int cell = 50; // INV_GRID_WIDTH (ui\\UIInventoryUtilities.h)
			job.x = pSettings->r_s32(sec.c_str(), "inv_grid_x") * cell;
			job.y = pSettings->r_s32(sec.c_str(), "inv_grid_y") * cell;
			job.w = READ_IF_EXISTS(pSettings, r_s32, sec.c_str(), "inv_grid_width", 1) * cell;
			job.h = READ_IF_EXISTS(pSettings, r_s32, sec.c_str(), "inv_grid_height", 1) * cell;
			LPCSTR tex = READ_IF_EXISTS(pSettings, r_string, sec.c_str(), "icons_texture", "ui\\ui_icon_equipment");
			if (!texture_path(tex, job.file))
				return 404;
		}
		else
			return 404;
		return 200;
	}

	// the thumbnail of a save: save-thumb/<name>.png (the name URL-encoded UTF-8) -> "$game_saves$\\<name>.dds" in the
	// code page of the game; no separators, no "..". The worker's key has the file's time: a save written again under
	// the same name is decoded again (and the answer is never cached by the path)
	bool save_thumb_file(const std::string& path, std::string& name, std::string& key)
	{
		std::string enc = path.substr(11);
		if (enc.size() > 4 && lower(enc.substr(enc.size() - 4)) == ".png")
			enc.erase(enc.size() - 4);
		std::string utf8;
		for (size_t i = 0; i < enc.size(); ++i)
		{
			if (enc[i] == '%' && i + 2 < enc.size() && isxdigit((unsigned char)enc[i + 1]) &&
				isxdigit((unsigned char)enc[i + 2]))
			{
				utf8 += char(strtol(enc.substr(i + 1, 2).c_str(), nullptr, 16));
				i += 2;
			}
			else
				utf8 += enc[i];
		}
		name = utf8_to_game(utf8);
		if (name.empty() || name.size() > 200 || name.find("..") != std::string::npos ||
			name.find_first_of("/\\:*?\"<>|") != std::string::npos)
			return false;
		string_path fn;
		if (!FS.exist(fn, "$game_saves$", name.c_str(), ".dds"))
			return false;
		key = "$saves$\\" + name + "@" + std::to_string(FS.get_file_age(fn));
		return true;
	}

	bool read_dds(const std::string& file, std::string& out)
	{
		string_path fn;
		if (file.rfind("$saves$\\", 0) == 0) // a save's thumbnail: "$saves$\\<name>@<time>"
		{
			const std::string name = file.substr(8, file.rfind('@') - 8);
			if (!FS.exist(fn, "$game_saves$", name.c_str(), ".dds"))
				return false;
		}
		else if (!FS.exist(fn, "$game_textures$", file.c_str(), ".dds"))
			return false;
		IReader* r = FS.r_open(fn);
		if (!r)
			return false;
		out.assign(static_cast<const char*>(r->pointer()), size_t(r->length()));
		FS.r_close(r);
		return true;
	}

	void answer_png(unsigned id, const std::string& path, std::string&& png, LPCSTR mime = "image/png")
	{
		if (lower(path).rfind("save-thumb/", 0) == 0)
		{
			webui_backend::complete_request(id, 200, mime, std::move(png)); // a save may be written again
			return;
		}
		if (g_png_bytes + png.size() > (96u << 20))
		{
			g_png.clear();
			g_png_bytes = 0;
		}
		g_png[path] = png;
		g_png_bytes += png.size();
		webui_backend::complete_request(id, 200, mime, std::move(png));
	}

	void answer_404(unsigned id, const std::string& path)
	{
		webui_backend::complete_request(id, 404, "text/plain", "webui: no such texture: " + path);
	}

	// true: the file is being read ahead, the job goes on when it is in the cache. false: the usual way at once
	bool read_ahead(tex_job& job)
	{
		string_path fn;
		if (job.file.rfind("$saves$\\", 0) == 0) // small, and written now and then
			return false;
		const CLocatorAPI::file* f = FS.exist(fn, "$game_textures$", job.file.c_str(), ".dds");
		if (!f)
			return false;
		load_io::job_ptr io = std::make_shared<load_io::job>();
		load_io::range r;
		const bool loose = f->vfs == 0xffffffff;
		r.file = io->file(loose ? LPCSTR(fn) : *FS.m_archives[f->vfs].path);
		r.at = loose ? 0 : f->ptr;
		r.size = loose ? f->size_real : f->size_compressed;
		io->ranges.push_back(r);
		if (!g_tex_reader)
			g_tex_reader = std::make_unique<load_io::disk_reader>();
		if (!g_tex_reader->submit(io, true))
			return false;
		g_tex_reads.push_back({std::move(job), io});
		return true;
	}

	// a job to the worker, with the bytes of the file the first time (the worker asks again if it dropped it since).
	// cached: the file was read ahead
	void post_texture(tex_job&& job, bool cached = false)
	{
		if (!g_sent_files.count(job.file))
		{
			if (!cached && read_ahead(job))
				return;
			if (!read_dds(job.file, job.bytes))
			{
				answer_404(job.id, job.path);
				return;
			}
			g_sent_files.insert(job.file);
		}
		g_tex_worker.post(std::move(job));
	}

	// a request: from the cache, to the worker, or waiting for the regions
	void dispatch_texture(unsigned id, const std::string& path)
	{
		auto c = g_png.find(path);
		if (c != g_png.end())
		{
			webui_backend::complete_request(id, 200, lower(path) == "tex-regions.json" ? "application/json" : "image/png",
											c->second);
			return;
		}
		if (needs_regions(path) && g_regions_state != regions_done)
		{
			tex_job w;
			w.id = id;
			w.path = path;
			g_wait_regions.push_back(std::move(w));
			return;
		}
		if (lower(path) == "tex-regions.json")
		{
			std::string json = g_regions_json;
			answer_png(id, path, std::move(json), "application/json");
			return;
		}
		tex_job job;
		job.id = id;
		if (resolve_texture(path, job) != 200)
		{
			answer_404(id, path);
			return;
		}
		post_texture(std::move(job));
	}

	// each frame, ~4 ms at most on this thread: the worker's answers, the files it needs (one at least), the regions,
	// the new requests. The decode and the PNG are the worker's; a big .dds read is the only long step left here
	void serve_textures()
	{
		CTimer timer; // Device.dwTimeContinual moves once a frame: a clock of its own
		timer.Start();
		const double budget = 4.0;
		auto over = [&] { return timer.GetElapsed_sec() * 1000.0 >= budget; };
		tex_result r;
		while (g_tex_worker.take(r))
		{
			if (r.status == 0)
				g_need_bytes.push_back(std::move(r.job));
			else if (r.status == 200)
				answer_png(r.job.id, r.job.path, std::move(r.png));
			else
				answer_404(r.job.id, r.job.path);
		}
		for (size_t i = 0; i < g_tex_reads.size();)
		{
			if (!g_tex_reads[i].io->finished())
			{
				++i;
				continue;
			}
			tex_job job = std::move(g_tex_reads[i].job);
			g_tex_reads.erase(g_tex_reads.begin() + i);
			post_texture(std::move(job), true);
			if (over())
				return;
		}
		while (!g_need_bytes.empty())
		{
			tex_job job = std::move(g_need_bytes.front());
			g_need_bytes.pop_front();
			g_sent_files.erase(job.file);
			post_texture(std::move(job));
			if (over())
				return;
		}
		if (!g_wait_regions.empty())
		{
			if (!read_regions_step(timer, budget))
				return;
			std::deque<tex_job> waiting;
			waiting.swap(g_wait_regions);
			for (tex_job& w : waiting)
				dispatch_texture(w.id, w.path);
			if (over())
				return;
		}
		unsigned id;
		std::string path;
		while (!over() && webui_backend::poll_request(id, path))
			dispatch_texture(id, path);
	}

	// =================================================================================================================
	// the measurements: webui_stats and the bench

	double now_ms()
	{
		static LARGE_INTEGER freq = [] { LARGE_INTEGER f; QueryPerformanceFrequency(&f); return f; }();
		LARGE_INTEGER t;
		QueryPerformanceCounter(&t);
		return double(t.QuadPart) * 1000.0 / double(freq.QuadPart);
	}

	struct frame_times
	{
		std::vector<float> ms;
		void add(float v) { if (ms.size() < 100000) ms.push_back(v); }
		void clear() { ms.clear(); }
		// avg, p99, max, the frames over 2x the median
		void summary(float& avg, float& p99, float& mx, u32& spikes) const
		{
			avg = p99 = mx = 0;
			spikes = 0;
			if (ms.empty())
				return;
			std::vector<float> s = ms;
			std::sort(s.begin(), s.end());
			double sum = 0;
			for (float v : s)
				sum += v;
			avg = float(sum / s.size());
			p99 = s[std::min(s.size() - 1, size_t(s.size() * 0.99))];
			mx = s.back();
			const float median = s[s.size() / 2];
			for (float v : s)
				if (v > 2.f * median && v > median + 4.f)
					++spikes;
		}
	};
	frame_times	g_frames;		// the game frames since the last webui_stats
	double		g_last_frame = 0;
	double		g_stats_from = 0;

	// the counters of the views since the last call, into the log; reset - start them again
	// the main thread time of the anchors per frame (webui_stats)
	struct
	{
		double sum = 0, mx = 0;
		unsigned n = 0;
		void add(float ms)
		{
			if (ms <= 0.0005f)
				return; // no anchors this frame
			sum += ms, mx = _max(mx, double(ms)), ++n;
		}
	} g_anchors_ms;

	// the stats of the views closed since the last webui_stats: printed by the next one, marked "closed"
	std::vector<std::string> g_closed_stats;

	float pct(std::vector<float> v, float q)
	{
		if (v.empty())
			return 0.f;
		std::sort(v.begin(), v.end());
		return v[std::min(v.size() - 1, size_t(v.size() * q))];
	}

	// the two lines of a view for webui_stats; name_mark - "name" or "name (closed)"
	void view_stat_lines(const std::string& name, const char* name_mark, view_state& v, double span, bool reset,
						 std::vector<std::string>& out)
	{
		webui_backend::view_stats s;
		webui_backend::stats(name, s, reset);
		unsigned mf;
		double mms, mmax;
		webui_backend::main_stats(name, mf, mms, mmax, reset);
		char line[2048];
		xr_sprintf(line,
			"*   [%s] %s: painted %u (%.1f/s), browser thread %.2f ms avg %.2f max, %.1f Mpix/s; shown %u, "
			"held %u, dropped %u, mutex waits %u; main thread %u frames %.3f ms avg %.3f max; frame tag on the "
			"screen %u, last tag sent %u; drawn %u times; studio models %u in %u draws; input -> frame %.1f ms avg "
			"%.1f max (%u inputs), frame -> screen %.1f ms avg %.1f max",
			name_mark, paint_name(webui_backend::mode(name)), s.paints, s.paints / span,
			s.paints ? s.paint_ms / s.paints : 0.0, s.paint_ms_max, s.paint_mpix / span, s.latched, s.held,
			s.dropped, s.mutex_waits, mf, mf ? mms / mf : 0.0, mmax, v.shown, v.delivered,
			v.draws, v.preview_models, v.preview_draws,
			s.input_frames ? s.input_ms / s.input_frames : 0.0, s.input_ms_max, s.input_frames,
			s.latched ? s.latch_ms / s.latched : 0.0, s.latch_ms_max);
		out.push_back(line);
		// the hops, p50 / p95 (ms): a page's message to the game, the queue to Lua, the Lua handler, an input to the
		// frame painted after it, a painted frame to the screen
		xr_sprintf(line,
			"*   [%s] latency p50/p95 ms: page->game %.1f/%.1f (%u), queue->Lua %.1f/%.1f, Lua %.2f/%.2f (%u), "
			"input->frame %.1f/%.1f (%u), frame->screen %.1f/%.1f (%u), the whole path: input in the game -> its "
			"answer on the screen %.1f/%.1f (%u)%s", name_mark, pct(v.hop_page, .5f),
			pct(v.hop_page, .95f), u32(v.hop_page.size()), pct(v.hop_queue, .5f), pct(v.hop_queue, .95f),
			pct(v.hop_lua, .5f), pct(v.hop_lua, .95f), u32(v.hop_lua.size()), pct(s.input_samples, .5f),
			pct(s.input_samples, .95f), u32(s.input_samples.size()), pct(s.latch_samples, .5f),
			pct(s.latch_samples, .95f), u32(s.latch_samples.size()), pct(v.hop_path, .5f), pct(v.hop_path, .95f),
			u32(v.hop_path.size()), v.sync ? ", frame sync" : "");
		out.push_back(line);
		if (reset)
		{
			v.draws = v.preview_draws = v.preview_models = 0;
			v.hop_page.clear();
			v.hop_queue.clear();
			v.hop_path.clear();
			v.hop_lua.clear();
		}
	}

	void print_stats(LPCSTR title, bool reset)
	{
		const double span = _max(1.0, now_ms() - g_stats_from) / 1000.0;
		float avg, p99, mx;
		u32 spikes;
		g_frames.summary(avg, p99, mx, spikes);
		Msg("* webui stats %s: %.1f s, game frames %u: %.2f ms avg, p99 %.2f, max %.2f, spikes %u", title, span,
			u32(g_frames.ms.size()), avg, p99, mx, spikes);
		std::vector<std::string> lines;
		for (auto& it : g_views)
			view_stat_lines(it.first, it.first.c_str(), *it.second, span, reset, lines);
		for (const std::string& l : lines)
			Msg("%s", l.c_str());
		for (const std::string& l : g_closed_stats)
			Msg("%s", l.c_str());
		if (g_anchors_ms.n)
			Msg("*   anchors: %u frames, %.3f ms avg %.3f max on the main thread (projection, rays, the messages)",
				g_anchors_ms.n, g_anchors_ms.sum / g_anchors_ms.n, g_anchors_ms.mx);
		if (reset)
		{
			g_anchors_ms.sum = g_anchors_ms.mx = 0, g_anchors_ms.n = 0;
			g_closed_stats.clear();
			g_frames.clear();
			g_stats_from = now_ms();
		}
	}

	// -webui_bench on the command line: in the main menu, with no help, a page that changes all of itself 3 times a
	// second, in each paint mode; the numbers go to the log, then the game quits
	struct bench_t
	{
		bool		on = false;
		int			phase = -1;		// -1: waiting for the main menu
		double		phase_at = 0;
		bool		measuring = false;
	};
	bench_t g_bench;
	const char* const kBenchPhases[] = {"none", "cpu", "shared", "gpu"};
	const double kBenchWarmup = 2500, kBenchMeasure = 8000;

	void bench_tick();

	// =================================================================================================================
	// each frame, early (before the level): the screen views follow the screen, the events of the browser go to Lua,
	// the views latch their frames

	HANDLE		g_watch = INVALID_HANDLE_VALUE;
	double		g_reload_at = 0;

	void reload_all();

	void autoreload_tick()
	{
		if (!g_autoreload)
		{
			if (g_watch != INVALID_HANDLE_VALUE)
			{
				FindCloseChangeNotification(g_watch);
				g_watch = INVALID_HANDLE_VALUE;
			}
			return;
		}
		if (g_watch == INVALID_HANDLE_VALUE)
		{
			g_watch = FindFirstChangeNotificationA(content_root().c_str(), TRUE,
												   FILE_NOTIFY_CHANGE_LAST_WRITE | FILE_NOTIFY_CHANGE_FILE_NAME);
			if (g_watch == INVALID_HANDLE_VALUE)
				return;
		}
		if (WaitForSingleObject(g_watch, 0) == WAIT_OBJECT_0)
		{
			FindNextChangeNotification(g_watch);
			g_reload_at = now_ms() + 300; // a save is often several writes
		}
		if (g_reload_at && now_ms() >= g_reload_at)
		{
			g_reload_at = 0;
			Msg("* webui: files changed, reloading");
			reload_all();
		}
	}

	// the events of the browser to Lua: at the start of the frame (the pump) and again at its end, before the render, so a
	// message that came during the update is answered in this frame and its reply goes to the page a frame earlier
	double epoch_ms()
	{
		// GetSystemTimePreciseAsFileTime (Windows 8+; this project builds for an older API level): looked up once
		typedef VOID(WINAPI * precise_t)(LPFILETIME);
		static precise_t precise =
			(precise_t)GetProcAddress(GetModuleHandleA("kernel32.dll"), "GetSystemTimePreciseAsFileTime");
		FILETIME ft;
		if (precise)
			precise(&ft);
		else
			GetSystemTimeAsFileTime(&ft);
		return double((ULONGLONG(ft.dwHighDateTime) << 32 | ft.dwLowDateTime) - 116444736000000000ULL) / 10000.0;
	}

	void add_sample(std::vector<float>& v, double ms)
	{
		if (v.size() < 4096)
			v.push_back(float(ms));
	}

	// "ts": the epoch ms a page put into its message (the kit does), 0 - none
	double page_ts(const std::string& json)
	{
		const size_t at = json.find("\"ts\":");
		return at == std::string::npos ? 0.0 : atof(json.c_str() + at + 5);
	}

	// =================================================================================================================
	// the web talk window: CUITalkWnd stays the controller (its dialog gets every call as before) and this keeps a
	// mirror of the talk - the log, the questions, the flags - for Lua (webui.talk_state). When route("talk") gives a
	// page at the start of a talk, the page shows this talk: view kTalkView over the screen with the focus, the native
	// window not drawn (once the page has a frame: native until then). A window over the talk (trade, upgrade, any
	// dialog) hides the view; back on the top, shown again. The page failing or gone: native for the rest of the talk
	struct talk_line
	{
		int			n = 0;
		std::string	who, name, text, caption, texture, templ;	// the code page of the game
	};
	struct talk_question_t
	{
		std::string	id, text;
		int			num = 0;
		bool		final_phrase = false;
	};
	struct talk_state_t
	{
		CUITalkWnd*	wnd = nullptr;
		bool		web = false;		// the page is chosen for this talk
		bool		ready = false;		// it has painted: shown instead of the native window
		bool		failed = false;		// native for the rest of the talk
		bool		covered = false;
		std::vector<talk_line>		log;
		std::vector<talk_question_t>	questions;
		bool		trade = false, upgrade = false, can_break = true, osoznanie = false, topics = true;
		u16			npc = u16(-1), actor = u16(-1);
		unsigned	seq = 0;
		std::vector<std::string>	events;	// this frame's, sent once each at the end of the frame
	} g_talk;

	void talk_changed(const char* kind)
	{
		++g_talk.seq;
		if (std::find(g_talk.events.begin(), g_talk.events.end(), kind) == g_talk.events.end())
			g_talk.events.push_back(kind);
	}

	void talk_show_view(bool on)
	{
		view_state* v = find(kTalkView);
		if (!v)
			return;
		v->hud = on;
		v->hidden = !on;
		webui_backend::set_hidden(kTalkView, !on);
		if (on)
			set_focus(kTalkView);
		else if (g_focused == kTalkView)
			release_focus();
	}

	// the page went wrong: the native window takes the rest of the talk
	void talk_fallback(const char* why)
	{
		if (!g_talk.web || g_talk.failed)
			return;
		Msg("! webui: the web talk window %s: the native one for the rest of this talk", why);
		g_talk.failed = true;
		g_talk.ready = false;
		talk_show_view(false);
	}

	bool talk_escape()
	{
		if (!g_talk.wnd || !g_talk.web || g_talk.failed)
			return false;
		g_talk.wnd->WebClose(); // false: the talk may not be broken, the focus stays
		return true;
	}

	// each frame (update): the flags, the windows over the talk, the page ready or gone, the events
	void talk_tick()
	{
		if (g_talk.wnd)
		{
			bool trade, upgrade, can_break, oso, topics;
			u16 npc, actor;
			g_talk.wnd->WebInfo(trade, upgrade, can_break, oso, topics, npc, actor);
			if (trade != g_talk.trade || upgrade != g_talk.upgrade || can_break != g_talk.can_break ||
				oso != g_talk.osoznanie || topics != g_talk.topics || npc != g_talk.npc || actor != g_talk.actor)
			{
				g_talk.trade = trade, g_talk.upgrade = upgrade, g_talk.can_break = can_break;
				g_talk.osoznanie = oso, g_talk.topics = topics, g_talk.npc = npc, g_talk.actor = actor;
				talk_changed("update");
			}
			if (g_talk.web && !g_talk.failed)
			{
				view_state* v = find(kTalkView);
				if (!v)
					talk_fallback("is gone");
				else if (!g_talk.ready)
				{
					webui_backend::frame_info f;
					if (webui_backend::frame(kTalkView, f) && f.version)
					{
						g_talk.ready = true;
						talk_show_view(!g_talk.covered);
					}
				}
				if (g_talk.ready && !g_talk.failed)
				{
					// a window over the talk: the top input receiver is neither the talk nor our focus dialog
					CUIGameCustom* ui = CurrentGameUI();
					CUIDialogWnd* top = ui ? ui->TopInputReceiver() : nullptr;
					const bool covered = top && top != g_talk.wnd && top != g_dialog;
					if (covered != g_talk.covered)
					{
						g_talk.covered = covered;
						talk_show_view(!covered);
						talk_changed(covered ? "covered" : "uncovered");
					}
					else if (!covered && g_focused != kTalkView && top == g_talk.wnd)
						set_focus(kTalkView); // the focus went (a blur): the talk needs the input
				}
			}
		}
		if (!g_talk.events.empty())
		{
			const std::vector<std::string> events = std::move(g_talk.events);
			g_talk.events.clear();
			for (const std::string& k : events)
				lua_event("", "talk", k + " " + std::to_string(g_talk.seq));
		}
	}

	std::string talk_json(int from_n)
	{
		if (!g_talk.wnd)
			return "{\"open\":false}";
		std::string j = "{\"open\":true,\"web\":" + std::string(g_talk.web && !g_talk.failed ? "true" : "false") +
						",\"seq\":" + std::to_string(g_talk.seq) + ",\"mode\":" +
						(g_talk.topics ? "\"topics\"" : "\"dialog\"") + ",\"npc\":" + std::to_string(g_talk.npc) +
						",\"actor\":" + std::to_string(g_talk.actor) + ",\"trade\":" + (g_talk.trade ? "true" : "false") +
						",\"upgrade\":" + (g_talk.upgrade ? "true" : "false") + ",\"can_break\":" +
						(g_talk.can_break ? "true" : "false") + ",\"osoznanie\":" + (g_talk.osoznanie ? "true" : "false") +
						",\"covered\":" + (g_talk.covered ? "true" : "false") + ",\"log\":[";
		bool first = true;
		for (const talk_line& l : g_talk.log)
		{
			if (l.n <= from_n)
				continue;
			j += first ? "" : ",";
			first = false;
			j += "{\"n\":" + std::to_string(l.n) + ",\"who\":" + json_string(l.who) + ",\"name\":" + json_string(l.name) +
				 ",\"text\":" + json_string(l.text);
			if (l.who == "icon")
				j += ",\"caption\":" + json_string(l.caption) + ",\"texture\":" + json_string(l.texture) +
					 ",\"templ\":" + json_string(l.templ);
			j += "}";
		}
		j += "],\"questions\":[";
		first = true;
		for (const talk_question_t& q : g_talk.questions)
		{
			j += first ? "" : ",";
			first = false;
			j += "{\"id\":" + json_string(q.id) + ",\"text\":" + json_string(q.text) + ",\"num\":" +
				 std::to_string(q.num) + ",\"final\":" + (q.final_phrase ? "true" : "false") + "}";
		}
		return j + "]}";
	}

	// =================================================================================================================
	// the web loading screen: the page routed for the window id "loading" sits in the hidden view kLoadView between
	// loads. At the first LoadBegin it is shown and drawn over the native loading screen (native until its first new
	// frame) in LoadDraw and in the precache frames; it hears the stages as messages. When the native screen goes, it
	// stays over the game until the page says load.done (or 800 ms) - the page fades itself out - and hides again.
	// A blocking stage presents only at its LoadDraw (the stage rate); the pulses inside the long loops are a later step
	bool g_load_broken = false;	// its page did not load: the native screen
	// the page painted its next loading screen (load.ready painted:true) and the view keeps that frame: the next load
	// draws it from its very first frame. Between loads the view paints until the page says so, then it is hidden
	bool	g_load_primed = false;
	bool	g_load_priming = false;
	double	g_load_prime_until = 0;
	struct loading_t
	{
		bool	on = false;			// this load shows the page
		bool	fading = false;		// the game is on the screen; the page fades out
		bool	done = false;		// the page said load.done
		double	begin_ms = 0, fade_until = 0, last_draw = 0, max_gap = 0, end_ms = 0;
		unsigned begin_version = 0, draws = 0, stages = 0;
		bool	waiting_key = false;
		bool	primed = false;		// at begin: the kept frame is the page's loading screen
		bool	layer = false;		// the page is on a layer of its own over the window: the browser thread shows it
	} g_load;
	int g_load_overlay = 1;			// webui_load_overlay: the page on a layer of its own over the window, shown by the
									// browser thread; 0 - drawn by the main thread between the steps of the load

	void ensure_loading_view();
	void load_fade(bool on);
	int view_fps(const view_state& v);

	double load_t() { return now_ms() - g_load.begin_ms; }

	void load_send(const std::string& json)
	{
		if (find(kLoadView))
			webui_backend::send(kLoadView, json);
	}

	// the strings of the engine (the code page of the game) as JSON (UTF-8)
	std::string jgame(const char* s) { return json_string(game_to_utf8(s ? s : "")); }

	void loading_message(const std::string& data)
	{
		if (data.find("\"load.ready\"") != std::string::npos)
		{
			if (data.find("\"painted\":true") != std::string::npos && !g_load.on)
				g_load_primed = true; // hidden at the next tick (loading_tick)
		}
		else if (data.find("\"load.done\"") != std::string::npos)
			g_load.done = true;
		else if (data.find("\"load.stats\"") != std::string::npos)
			Msg("~ webui: loading screen page: %s", utf8_to_game(data.substr(0, 300)).c_str());
	}

	void loading_finish(bool ok)
	{
		if (!g_load.on || g_load.fading)
			return;
		g_load.end_ms = load_t();
		if (load_par::g_active & load_par::frames)
			if (view_state* v = find(kLoadView))
				webui_backend::set_frame_rate(kLoadView, view_fps(*v));
		if (g_load.layer)
		{
			const webui_backend::screen_info s = webui_backend::screen();
			Msg("~ webui: loading screen: on a layer of its own, %u frames in %.0f ms, the longest gap %.0f ms, later than "
				"50 ms: %u", s.frames, g_load.end_ms, s.gap_max, s.late);
		}
		char b[96];
		xr_sprintf(b, "{\"type\":\"load.end\",\"t\":%.0f,\"ok\":%s}", load_t(), ok ? "true" : "false");
		load_send(b);
		Msg("~ webui: loading screen: %.0f ms total, web ON, presents %u, the longest gap between presents %.0f ms, "
			"stages %u%s", g_load.end_ms, g_load.draws, g_load.max_gap, g_load.stages, ok ? "" : ", the load failed");
		if (!ok)
		{
			g_load.on = false;
			if (g_load.layer)
				webui_backend::screen_close();
			if (view_state* v = find(kLoadView))
			{
				v->hud = false;
				v->hidden = true;
				webui_backend::set_hidden(kLoadView, true);
			}
			return;
		}
		// over the game now, over the HUD and its hints too (a render callback of its own, the last of the frame)
		// until load.done or 800 ms
		g_load_primed = false; // its frames are the outro now
		g_load.fading = true;
		g_load.fade_until = now_ms() + 800.0;
		load_fade(true);
	}

	// each frame (update): the fade ends
	void loading_tick()
	{
		// between loads: the view paints until the page has its next loading screen painted, then it is hidden (the
		// frame it keeps is that screen)
		if (g_load_priming && !g_load.on && (g_load_primed || now_ms() >= g_load_prime_until))
		{
			g_load_priming = false;
			if (view_state* v = find(kLoadView))
			{
				v->hidden = true;
				webui_backend::set_hidden(kLoadView, true);
			}
		}
		if (!g_load.on || !g_load.fading)
			return;
		if (!g_load.done && now_ms() < g_load.fade_until)
			return;
		load_fade(false);
		if (g_load.layer)
			webui_backend::screen_close();
		g_load = loading_t();
		if (view_state* v = find(kLoadView))
		{
			v->hud = false; // not drawn; painting on until its next screen is ready
			g_load_priming = true;
			g_load_prime_until = now_ms() + 3000.0;
			load_send("{\"type\":\"load.hidden\"}"); // off the screen now: the page may paint the next one
		}
	}

	// the page of the loading screen was lost (its process, the GPU process, no frames any more). A reloaded page knows
	// nothing of this load - no level, no "press any key" -, so the native screen shows the rest of it, and the view is
	// made again after it (ensure_loading_view)
	void load_give_up()
	{
		g_load_broken = true;
		if (!g_load.on)
			return;
		Msg("! webui: loading screen: the page was lost %.0f ms after the start: the native one for the rest of this load",
			load_t());
		load_fade(false);
		if (g_load.layer)
			webui_backend::screen_close();
		g_load = loading_t();
		g_load_priming = g_load_primed = false;
		if (view_state* v = find(kLoadView))
		{
			v->hud = false;
			v->hidden = true;
			webui_backend::set_hidden(kLoadView, true);
		}
	}

	void load_event(int kind, int a, int b, const char* s1, const char* s2, const char* s3)
	{
		switch (kind)
		{
		case webui_load_begin:
		{
			g_load = loading_t();
			view_state* v = g_state == working && !g_load_broken ? find(kLoadView) : nullptr;
			if (!v || v->pending || !g_webui_update_texture)
				return; // the native screen
			g_load.on = true;
			g_load.primed = g_load_primed;
			g_load_priming = false;
			g_load.begin_ms = now_ms();
			webui_backend::frame_info f;
			g_load.begin_version = webui_backend::frame(kLoadView, f) ? f.version : 0;
			v->hud = false;
			v->hidden = false;
			webui_backend::set_hidden(kLoadView, false);
			g_load.layer = g_load_overlay && g_screenmode != 2 && // no layer over an exclusive full screen
						   webui_backend::screen_open(kLoadView, Device.m_hWnd, g_load.primed);
			if (!g_load.layer && (load_par::g_active & load_par::frames))
				webui_backend::set_frame_rate(kLoadView, load_par::fps()); // no frames that nobody sees
			const char* lang = "rus";
			if (pSettings->line_exist("string_table", "language"))
				lang = pSettings->r_string("string_table", "language");
			std::string j = "{\"type\":\"load.begin\",\"t\":0,\"from\":";
			j += g_pGameLevel ? "\"level\"" : "\"menu\"";
			j += ",\"kind\":" + jgame(g_pGamePersistent ? g_pGamePersistent->m_game_params.m_new_or_load : "");
			j += ",\"save\":" + jgame(g_pGamePersistent ? g_pGamePersistent->m_game_params.m_game_or_spawn : "");
			j += ",\"level\":\"\",\"level_title\":\"\",\"lang\":" + jgame(lang);
			j += ",\"stages\":17,\"width\":" + std::to_string(Device.dwWidth) + ",\"height\":" +
				 std::to_string(Device.dwHeight) + "}";
			load_send(j);
			break;
		}
		case webui_load_stage:
			if (g_load.on && !g_load.fading)
			{
				g_load.stages = u32(a);
				char j[96];
				xr_sprintf(j, "{\"type\":\"load.stage\",\"t\":%.0f,\"stage\":%d,\"stages\":%d}", load_t(), a, b);
				load_send(j);
			}
			break;
		case webui_load_tip:
			if (g_load.on && !g_load.fading)
			{
				char t[32];
				xr_sprintf(t, "%.0f", load_t());
				load_send(std::string("{\"type\":\"load.tip\",\"t\":") + t + ",\"header\":" + jgame(s1) +
						  ",\"number\":" + jgame(s2) + ",\"tip\":" + jgame(s3) + "}");
			}
			break;
		case webui_load_level:
			if (g_load.on && !g_load.fading && s1)
			{
				std::string level = s1;
				while (!level.empty() && (level.back() == '\\' || level.back() == '/'))
					level.pop_back();
				std::string logo = s2 ? s2 : "";
				for (char& c : logo)
					if (c == '\\')
						c = '/';
				char t[32];
				xr_sprintf(t, "%.0f", load_t());
				load_send(std::string("{\"type\":\"load.level\",\"t\":") + t + ",\"level\":" + jgame(level.c_str()) +
						  ",\"level_title\":" + jgame(*CStringTable().translate(level.c_str())) + ",\"logo\":" +
						  jgame(logo.c_str()) + "}");
			}
			break;
		case webui_load_end:
			if (g_load.on && !g_pGameLevel)
				loading_finish(false); // the loader ended with no level: it failed
			break;
		case webui_load_stop:
			loading_finish(true);
			break;
		}
	}

	// after the native loading screen is drawn: the page over it, once it painted a frame of this load
	bool load_draw()
	{
		if (!g_load.on || g_load.fading)
			return false;
		view_state* v = find(kLoadView);
		if (!v)
			return false;
		// a blocking stage runs no frame pump: the frame and the textures of the page here
		if (g_state == working)
			serve_textures();
		if (!g_load.layer)
		{
			webui_backend::latch(kLoadView, v->delivered, false);
			if (g_webui_update_texture)
				g_webui_update_texture(kLoadView);
			webui_backend::frame_info f;
			if (!webui_backend::frame(kLoadView, f) || !f.version || (f.version == g_load.begin_version && !g_load.primed))
				return false; // nothing of this load painted yet and no loading screen kept: the native screen shows
			draw_view(kLoadView, *v);
		}
		webui_backend::begin_frames(); // the next one
		const double t = now_ms();
		if (g_load.last_draw)
			g_load.max_gap = _max(g_load.max_gap, t - g_load.last_draw);
		g_load.last_draw = t;
		++g_load.draws;
		// the precache frames: how many are left (at most 10 a second)
		static double next_precache = 0;
		if (Device.dwPrecacheFrame && t >= next_precache)
		{
			next_precache = t + 100.0;
			char j[128];
			xr_sprintf(j, "{\"type\":\"load.precache\",\"t\":%.0f,\"left\":%u,\"total\":%u}", load_t(),
					   Device.dwPrecacheFrame, Device.dwPrecacheTotal);
			load_send(j);
		}
		return true;
	}

	void load_event_hook(int kind, int a, int b, const char* s1, const char* s2, const char* s3)
	{
		load_event(kind, a, b, s1, s2, s3);
	}
	bool load_draw_hook() { return load_draw(); }

	// frames of the loading page from inside the long steps of a load (xrEngine\load_par.h: the switches load_*, the
	// schedule, 30 a second). The main thread only: A-Life brings objects online from the second thread of the engine
	// too, a frame from there would use the D3D context while the main thread renders
	bool load_active_hook()
	{
		return (load_par::g_active & load_par::frames) && g_load.on && !g_load.layer && !g_load.fading &&
			   g_state == working && find(kLoadView);
	}
	void load_pulse_hook()
	{
		if (!load_par::main_thread() || !load_active_hook())
			return;
		if (!g_appLoaded)
		{
			pApp->LoadDraw(); // as a stage draws: the native screen, the page over it, the present
			return;
		}
		// the loader is done, the first frames bring the objects online (a frame of seconds): a present of the loading
		// screen from inside the frame. The precache frames count the presents: this one does not (and none when only
		// the last one is left: its end does the end of the precache)
		const u32 pre = Device.dwPrecacheFrame;
		if (pre == 1 || !load_screen_renderer.b_registered)
			return;
		if (Device.Begin())
		{
			pApp->load_draw_internal();
			Device.End();
		}
		Device.dwPrecacheFrame = pre;
	}

	// the fade into the game: the page over everything (after the HUD and the game's UI), the last of the frame
	class load_fade_render : public pureRender
	{
	public:
		bool added = false;
		void _BCL OnRender() override
		{
			if (!g_load.on || !g_load.fading || g_load.layer)
				return;
			if (view_state* v = find(kLoadView))
			{
				webui_backend::latch(kLoadView, v->delivered, false);
				draw_view(kLoadView, *v);
			}
		}
	};
	load_fade_render g_load_fade;

	void load_fade(bool on)
	{
		if (on && !g_load_fade.added)
			Device.seqRender.Add(&g_load_fade, 0);
		else if (!on && g_load_fade.added)
			Device.seqRender.Remove(&g_load_fade);
		g_load_fade.added = on;
	}

	// the page for "loading" in the hidden view, made (or made again) when it changed; not during a load
	void ensure_loading_view()
	{
		if (g_state != working || g_load.on || load_screen_renderer.b_registered) // the native one may be up (load_give_up)
			return;
		const std::string page = route("loading");
		view_state* v = find(kLoadView);
		if (page.empty())
		{
			if (v)
				close_view(kLoadView);
			return;
		}
		if (v && v->page == page && !g_load_broken)
			return;
		if (v)
			close_view(kLoadView);
		g_load_broken = false;
		g_load_primed = false;
		if (open_view(kLoadView, page.c_str(), 0, 0))
		{
			// painting (not drawn) until the page has its loading screen ready, then hidden (loading_tick)
			g_load_priming = true;
			g_load_prime_until = now_ms() + 5000.0;
		}
	}

	void drain_events()
	{
		webui_backend::event e;
		for (int n = 0; n < 256 && webui_backend::poll(e); ++n)
		{
			view_state* sv = find(e.view);
			if (sv && !sv->parent.empty()) // the view of a site: Lua knows only its page
			{
				const std::string parent = sv->parent;
				if (e.kind == webui_backend::ev_site)
					webui_backend::send(parent, e.data);
				else if (e.kind == webui_backend::ev_load_error)
				{
					Msg("! webui [%s]: the site: can't load %s", parent.c_str(), utf8_to_game(e.data).c_str());
					webui_backend::send(parent, "{\"type\":\"webui.site\",\"error\":true}");
				}
				else if (e.kind == webui_backend::ev_crashed)
				{
					Msg("! webui [%s]: the page process of the site ended (%s): closed", parent.c_str(),
						utf8_to_game(e.data).c_str());
					close_site(parent, "crash");
				}
				else if (e.kind == webui_backend::ev_console)
					Msg("~ webui [%s] site: %s", parent.c_str(), utf8_to_game(e.data).c_str());
				continue;
			}
			switch (e.kind)
			{
			case webui_backend::ev_site:
				break; // of a site closed meanwhile
			case webui_backend::ev_message:
			{
				view_state* v = find(e.view);
				if (e.seq && v)
					v->delivered = e.seq; // a new page counts from 1 again: the last one, not the most
				if (e.view == kLoadView)
					loading_message(e.data); // load.done, load.stats: the engine's (Lua hears them too)
				const double before = epoch_ms();
				lua_message(e.view, e.data, e.seq, addon_of_url(e.url));
				if ((v = find(e.view)) != nullptr) // the hops of this message (Lua may have closed the view)
				{
					const double after = epoch_ms();
					add_sample(v->hop_queue, before - e.at_ms);
					add_sample(v->hop_lua, after - before);
					const double ts = page_ts(e.data);
					if (ts > 0 && e.at_ms - ts > -50 && e.at_ms - ts < 60000)
						add_sample(v->hop_page, e.at_ms - ts);
				}
				break;
			}
			case webui_backend::ev_control:
				if (e.data == "blur")
				{
					if (g_focused == e.view)
						release_focus();
				}
				else if (e.data == "close")
				{
					close_view(e.view);
					lua_event(e.view, "closed", "");
				}
				break;
			case webui_backend::ev_loaded:
				if (e.view == kWarmView) // the page process is up: the warm-up page is done
				{
					if (find(kWarmView))
						close_view(kWarmView);
					Msg("* webui: preloaded (the page process up %u ms after the start of CEF)",
						u32(now_ms() - g_init_done_ms));
					break;
				}
				close_site(e.view); // a new page knows nothing of the site of the old one
				lua_event(e.view, "loaded", e.data);
				break;
			case webui_backend::ev_load_error:
				Msg("! webui [%s]: can't load %s", e.view.c_str(), utf8_to_game(e.data).c_str());
				if (e.view == kLoadView)
					load_give_up(); // the native loading screen then
				if (e.view == kTalkView)
					talk_fallback("did not load");
				lua_event(e.view, "load_error", e.data);
				break;
			case webui_backend::ev_console:
				Msg("~ webui [%s] %s", e.view.c_str(), utf8_to_game(e.data).c_str());
				break;
			case webui_backend::ev_stood:
				Msg("~ webui: [%s] stood: %s", e.view.c_str(), e.data.c_str());
				break;
			case webui_backend::ev_crashed:
			{
				// the page process ended: the input goes back at once; reloaded (kCrashReloads a minute), then given up
				// (a process holds several pages: this comes for each of them)
				if (!find(e.view))
					break;
				if (g_focused == e.view)
					release_focus();
				if (e.view == kTalkView)
					talk_fallback("lost its page process");
				if (e.view == kLoadView)
					load_give_up();
				view_state* v = find(e.view); // again: Lua closes the windows of addons on the "blur" of release_focus
				if (!v)
				{
					Msg("! webui [%s]: the page process ended (%s): the window is closed", e.view.c_str(),
						utf8_to_game(e.data).c_str());
					break;
				}
				const bool again = webui_health::crash(v->health, now_ms());
				Msg("! webui [%s]: the page process ended (%s): %s", e.view.c_str(), utf8_to_game(e.data).c_str(),
					again ? "reloading" : "too often: given up (the native window)");
				if (again)
				{
					webui_backend::reload(e.view);
					page_opened(e.view);
					lua_event(e.view, "crashed", std::to_string(v->health.crashes.size()));
				}
				else
					lua_event(e.view, "failed", "crashed " + std::to_string(v->health.crashes.size()) + " times a minute");
				break;
			}
			}
		}

	}

	void reopen_all();

	// the GPU process of the browser was lost: all its pages stand, the hidden ones too (the PDA, the inventory, the menu
	// would open dead). Reloaded at once; the input stays, as for a page that stopped painting
	void gpu_restarted()
	{
		std::vector<std::string> names;
		for (auto& it : g_views)
			names.push_back(it.first);
		Msg("! webui: the GPU process of the browser was lost and started again: %u page(s) reloaded", unsigned(names.size()));
		if (g_load.on)
			load_give_up();
		for (const std::string& name : names) // Lua may close views
		{
			view_state* v = find(name);
			if (!v)
				continue;
			const bool again = !v->parent.empty() || webui_health::crash(v->health, now_ms());
			if (again)
			{
				webui_backend::reload(name);
				page_opened(name);
			}
			else
				Msg("! webui [%s]: too often: given up (the native window)", name.c_str());
			if (v->parent.empty())
				lua_event(name, again ? "crashed" : "failed", again ? "gpu" : "the GPU process was lost too often");
		}
	}

	// the browser is given up in the middle of the game: the native windows for the rest of the run
	bool g_given_up = false;
	bool fail(LPCSTR why);
	void close_all_views()
	{
		close_sites();
		release_focus();
		while (!g_views.empty())
		{
			const std::string name = g_views.begin()->first;
			lua_event(name, "failed", "the browser is given up");
			if (find(name)) // Lua may have closed it
				close_view(name);
		}
	}

	void update()
	{
		const double t = now_ms();
		if (g_last_frame)
		{
			const float dt = float(t - g_last_frame);
			g_frames.add(dt);
			// a long frame: what webui did in it (the rest of the time is the game's)
			static double next_log = 0;
			if (dt > 50.f && g_frames.ms.size() > 30 && t >= next_log)
			{
				next_log = t + 500;
				const double ours = g_prof.models + g_prof.textures + g_prof.lua + g_prof.draw;
				Msg("~ webui: long frame %.0f ms: models %u (%.1f ms), textures %.1f ms, Lua %u calls (%.1f ms; the slowest "
					"%s %.1f ms), preview draw %.1f ms; the rest %.0f ms is not webui", dt, g_prof.nmodels, g_prof.models,
					g_prof.textures, g_prof.nlua, g_prof.lua, g_prof.lua_max_what.empty() ? "-" : g_prof.lua_max_what.c_str(),
					g_prof.lua_max, g_prof.draw, _max(0.0, double(dt) - ours));
			}
		}
		g_last_frame = t;
		g_prof = frame_prof();

		// the frames that showed an answer to an input were presented (this frame starts after them)
		for (auto& it : g_views)
			if (it.second->in_latched)
			{
				add_sample(it.second->hop_path, t - it.second->in_latched);
				it.second->in_latched = 0;
			}

		// two video cards, and CEF paints on the other one: its pictures do not open on the card of the game
		if (g_state == working && webui_backend::gpu_loops())
		{
			g_given_up = true;
			if (g_load.on)
				load_give_up();
			close_all_views();
			fail("the GPU process of the browser ends as soon as it starts (the video driver?): native windows");
			lua_event("", "core", "failed the GPU process of the browser keeps ending");
			FlushLog();
		}
		if (g_state == working && webui_backend::take_gpu_restart())
			gpu_restarted();
		if (g_state == working && webui_backend::take_gpu_lost())
		{
			Msg("! webui: the browser paints on another video card than the game: paint mode [%s], the views are made again",
				paint_name(webui_backend::supported_mode(webui_backend::paint_mode(g_paint))));
			reopen_all();
			FlushLog();
		}

		// the player switched addons on or off (webui_addon, webui.set_addon_enabled): the registry and every page
		// again, once for all the switches of a frame; then Lua hears it (the native windows of an addon come back)
		if (g_addons_changed)
		{
			g_addons_changed = false;
			if (g_registry_built)
				reload_all();
			std::string json = "{";
			for (const addon_t& a : g_addons)
				json += (json.size() > 1 ? "," : "") + json_string(a.folder) + ":" + (a.enabled ? "true" : "false");
			json += "}";
			lua_event("", "addons", json);
		}

		for (auto& it : g_views)
		{
			view_state& v = *it.second;
			if (!v.screen)
				continue;
			int w, h;
			float scale;
			screen_size(w, h, scale);
			if (w != v.w || h != v.h || scale != v.scale)
			{
				v.w = w;
				v.h = h;
				v.scale = scale;
				webui_backend::resize(it.first, w, h, scale);
			}
		}

		{
			CTimer tt;
			tt.Start();
			serve_textures();
			g_prof.textures += tt.GetElapsed_sec() * 1000.0;
		}

		drain_events();
		webui_fx::update();
		loading_tick();
		talk_tick();
		{
			static double next_check = 0;
			if (t >= next_check) // the mode of the window "loading" or its page may change (webui_mode, an addon)
			{
				next_check = t + 1000.0;
				ensure_loading_view();
			}
		}

		// the frames of this game frame; Lua hears the tags that reach the screen (Lua may close views here)
		std::vector<std::pair<std::string, unsigned>> shown;
		for (auto& it : g_views)
		{
			view_state& v = *it.second;
			// drawn in the last frame: it is taken right before it is drawn in this one too (late_latch)
			const bool late = !v.sync && Device.dwFrame - v.late_frame <= 1;
			if (!late && webui_backend::latch(it.first, v.delivered, v.sync))
				frame_taken(it.first, v);
			else if (!v.late_new)
				continue;
			v.late_new = false;
			webui_backend::frame_info f;
			if (webui_backend::frame(it.first, f) && f.seq && f.seq != v.shown)
			{
				v.shown = f.seq;
				shown.emplace_back(it.first, f.seq);
			}
		}
		for (const auto& s : shown)
			lua_frame(s.first, s.second);

		// the first frame of the first page (or 2 minutes): the line of the start; the files of CEF are its own now
		if (!g_kept_released && (webui_backend::start_painted() || t - g_init_done_ms > 120000))
		{
			g_kept_released = true;
			log_start_timeline();
			release_kept();
		}

		// the health of the views (webui_health): the first frame of a shown window, a page that never paints, a view
		// that stopped painting (a repaint asked, then reloaded). The actions after the loop: Lua may close views
		struct health_action
		{
			std::string view;
			webui_health::result r;
		};
		std::vector<health_action> acts;
		for (auto& it : g_views)
		{
			view_state& v = *it.second;
			if (!v.parent.empty())
				continue; // a site: the net is slow, a page of it may stand still for long
			const bool painting = !v.pending && !v.hidden;
			const bool visible = painting && (v.hud || (v.menu && in_main_menu()) || g_focused == it.first || v.world ||
											  it.first == g_pda_view || (it.first == kLoadView && g_load.on));
			const webui_health::result r =
				webui_health::tick(v.health, t, frame_version(it.first), painting, visible);
			if (r.first_frame || r.timeout || r.probe || r.stalled)
				acts.push_back({it.first, r});
		}
		for (const health_action& a : acts)
		{
			if (!find(a.view))
				continue;
			if (a.r.first_frame)
				Msg("~ webui: [%s] on the screen %.0f ms after it was asked", a.view.c_str(), a.r.first_ms);
			if (a.r.probe)
				webui_backend::invalidate(a.view);
			if (a.r.timeout)
			{
				Msg("! webui [%s]: no frame %.0f s after its page was opened (%s)%s", a.view.c_str(),
					webui_health::kNoFrameAfterOpen / 1000.0, find(a.view)->page.c_str(),
					g_focused == a.view ? ": the input goes back to the game" : "");
				if (g_focused == a.view)
					release_focus();
				lua_event(a.view, "timeout", "");
			}
			if (a.r.stalled && find(a.view))
			{
				if (a.view == kLoadView)
					load_give_up();
				Msg("! webui [%s]: no frame after a repaint was asked (a lost GPU or page process?): reloading",
					a.view.c_str());
				webui_backend::reload(a.view);
				page_opened(a.view);
				lua_event(a.view, "crashed", "stalled"); // reloaded by the engine: "loaded" follows
			}
		}

		// the widgets of the addons live in a level
		if (g_pGameLevel && !g_widgets_open)
			open_widgets();

		// the focused view lost its holder (the main menu went, a level started, a level is loading): the input goes back
		if (!g_focused.empty() && g_dialog)
		{
			CDialogHolder* holder = shown_holder();
			if (!holder || !g_dialog->IsShown() || g_dialog->GetHolder() != holder)
				release_focus();
		}

		// webui_bridge.on_tick: the timeouts of Lua (the questions of the permissions) also with no level
		static u32 next_tick = 0;
		if (Device.dwTimeContinual >= next_tick)
		{
			next_tick = Device.dwTimeContinual + 250;
			sync_widgets();
			::luabind::functor<void> f;
			if (ai().script_engine().functor("webui_bridge.on_tick", f))
				f();
		}

		autoreload_tick();
		if (g_bench.on)
			bench_tick();
	}

	class frame_pump : public pureFrame
	{
	public:
		void _BCL OnFrame() override { update(); }
	};
	frame_pump g_pump;

	void preview_tick();


	class late_pump : public pureFrame
	{
	public:
		void _BCL OnFrame() override
		{
			drain_events();
			preview_tick();
			// the anchors: the camera of this frame is set (the level updated), the render is next
			CTimer at;
			at.Start();
			webui_anchors::tick([](const std::string& name, float& w, float& h) {
				view_state* v = find(name);
				if (!v || v->pending || v->hidden)
					return false;
				w = float(v->w) / v->scale;
				h = float(v->h) / v->scale;
				return true;
			});
			g_anchors_ms.add(float(at.GetElapsed_sec() * 1000.0));
			webui_backend::begin_frames(); // all the data of this frame is sent: the pages paint while it is drawn
		}
	};
	late_pump g_late_pump;

	void lua_event(const std::string& view, LPCSTR kind, const std::string& data);
	void release_kept();
	u32 g_warm_ms_fwd();
	// one line a start: the files, then each step of CEF (webui_backend::start_timeline), once
	void log_start_timeline()
	{
		static bool done = false;
		if (done)
			return;
		done = true;
		Msg("* webui: the start, ms: files of CEF mapped in %u (a thread of the game start); CEF %s", g_warm_ms_fwd(),
			webui_backend::start_timeline().c_str());
	}

	bool fail(LPCSTR why)
	{
		const bool was_starting = g_state == starting;
		g_error = why;
		g_state = failed;
		Msg("! webui: %s", why);
		if (was_starting) // a script waiting for the browser: it stays native, with the reason
			lua_event("", "core", std::string("failed ") + why);
		release_kept();
		return false;
	}

	// loads libcef from bin\cef\ and starts the browser, once - on a thread of its own: true when it works; while it
	// starts false (g_state starting: views opened meanwhile wait, windows are native), a frame callback asks again
	int default_fps();
	int view_fps(const view_state& v);
	int addon_fps(const char* page);
	std::string	g_start_content;
	CTimer		g_start_timer;
	void finish_start();
	bool ensure_init();

	class start_poll : public pureFrame
	{
	public:
		void _BCL OnFrame() override
		{
			ensure_init();
			if (g_state != starting)
				Device.seqFrame.Remove(this);
		}
	};
	start_poll g_start_poll;

	bool ensure_init()
	{
		if (g_state == working)
			return true;
		if (g_state == failed)
			return false;
		if (g_state == starting)
		{
			const int st = webui_backend::start_state();
			if (st == 1)
				return false;
			if (st != 2)
				return fail(webui_backend::start_error());
			finish_start();
			return true;
		}

		const std::wstring cef = module_dir() + L"\\cef";
		if (GetFileAttributesW((cef + L"\\libcef.dll").c_str()) == INVALID_FILE_ATTRIBUTES)
			return fail("no bin\\cef\\libcef.dll: the CEF runtime of webui is not installed");

		string_path content, cache, log;
		FS.update_path(content, "$game_data$", "webui");
		// not under appdata\ : $app_data_root$ is scanned recursively at the start of the game, and the profile of
		// Chromium there (its folders and files) kills the start before the log opens; the root of the game is not
		// scanned
		FS.update_path(cache, "$fs_root$", "webui_cache");
		FS.update_path(log, "$logs$", "webui_cef.log");
		g_start_content = content;

		webui_backend::config cfg;
		cfg.cef_dir = cef;
		cfg.content_dir = to_wide(content, CP_ACP);
		cfg.cache_dir = to_wide(cache, CP_ACP);
		cfg.log_file = to_wide(log, CP_ACP);
		cfg.frame_rate = default_fps(); // the screen's rate up to 60
		cfg.devtools = dbg_mode();
		{
			// what the pages see as navigator.language (kit/js/lang.js): the language of the game, not of Windows
			const std::string l = game_language();
			cfg.languages = l == "rus" ? L"ru-RU,ru,en-US,en" : l == "ukr" ? L"uk-UA,uk,ru,en-US,en" : L"en-US,en";
		}
		g_webui_decode_texture = &webui_decode_dds;
		if (g_webui_adapter_luid)
			cfg.has_adapter = g_webui_adapter_luid(cfg.adapter_low, cfg.adapter_high);
		cfg.plain_shared = g_webui_plain_shared;
		cfg.can_open = g_webui_can_open;

		std::string error;
		g_start_timer.Start();
		Msg("* webui: starting CEF on its own thread (%s)...",
			cfg.has_adapter ? "the adapter of the game known" : "no adapter: cpu");
		FlushLog(); // a start that hangs shows where
		if (!webui_backend::start(cfg, error))
			return fail(error.c_str());
		g_state = starting;
		Device.seqFrame.Add(&g_start_poll, REG_PRIORITY_HIGH);
		return false;
	}

	// CEF is up (its thread said so): the rest of the start, on the game's thread
	void finish_start()
	{
		Msg("* webui: CEF initialized in %u ms (%s)", g_start_timer.GetElapsed_ms(), webui_backend::init_report());
		FlushLog();
		for (const char* prefix : {"tex/", "tex-region/", "tex-regions.json", "icon/", "save-thumb/"})
			webui_backend::add_deferred(prefix);

		g_webui_textures = &g_texture_source;
		Device.seqFrame.Add(&g_pump, REG_PRIORITY_HIGH - 1); // after the input, before the level
		Device.seqFrame.Add(&g_late_pump, REG_PRIORITY_LOW - 1); // after the level, before the render
		Device.seqRender.Add(&g_menu_render, 3);			 // after the main menu, under the cursor
		g_state = working;
		g_stats_from = now_ms();
		g_init_done_ms = now_ms();
		ensure_registry();
		const webui_backend::paint_mode best = webui_backend::supported_mode(webui_backend::paint_gpu);
		Msg("* webui: CEF works (started in %u ms), the pages of %s are in [%s]; paint modes up to [%s]%s%s",
			g_start_timer.GetElapsed_ms(), kContentUrl, g_start_content.c_str(), paint_name(best),
			*webui_backend::gpu_error() ? ": " : "", webui_backend::gpu_error());
		// the views opened while it started
		for (auto& it : g_views)
		{
			view_state& v = *it.second;
			if (!v.pending)
				continue;
			v.pending = false;
			v.fps_addon = addon_fps(v.page.c_str());
			if (!webui_backend::create(it.first, page_url(v.page.c_str()), v.w, v.h, v.scale,
									   webui_backend::paint_mode(g_paint), view_fps(v)))
				Msg("! webui.open [%s]: the browser was not created", it.first.c_str());
			else if (v.hidden)
				webui_backend::set_hidden(it.first, true);
		}
		g_webui_load_event = &load_event_hook; // the web loading screen
		g_webui_load_draw = &load_draw_hook;
		g_webui_load_active = &load_active_hook;
		g_webui_load_pulse = &load_pulse_hook;
		ensure_loading_view();
		if (!g_focus_wanted.empty())
		{
			const std::string f = g_focus_wanted;
			g_focus_wanted.clear();
			if (find(f))
				set_focus(f); // asked while CEF started
		}
		FlushLog(); // the log file is written only on a freeze, `flush` or the exit: these lines matter
		lua_event("", "core", "ready"); // the scripts that went native meanwhile go web from their next opening
	}

	// the refresh rate of the screen of the game (Hz; 60 when unknown)
	int screen_hz()
	{
		DEVMODEA dm = {};
		dm.dmSize = sizeof(dm);
		if (EnumDisplaySettingsA(nullptr, ENUM_CURRENT_SETTINGS, &dm) && dm.dmDisplayFrequency > 1)
			return int(dm.dmDisplayFrequency);
		return 60;
	}
	// a view's default: the screen's rate up to 60; asked for: 1..the screen's rate (over 60 on a fast screen), 240 most
	int default_fps() { return _min(60, screen_hz()); }
	int max_fps() { return _min(240, _max(60, screen_hz())); }

	// the frame rate of a view now: webui.frame_rate, else [addon] fps of its page's addon, else 0 (the default)
	int view_fps(const view_state& v)
	{
		const int f = v.fps_lua > 0 ? v.fps_lua : v.fps_addon;
		return f > 0 ? clampr(f, 1, max_fps()) : 0;
	}

	int addon_fps(const char* page)
	{
		const addon_t* a = find_addon(webui_backend::addon_of_url(page_url(page)));
		return a && a->enabled ? a->fps : 0;
	}

	bool open_view(LPCSTR name_, LPCSTR page, int w, int h)
	{
		const std::string name = view_name(name_);
		if (name.empty())
		{
			Msg("! webui.open: the name [%s] is not [a-z0-9_-]{1,48}", name_ ? name_ : "");
			return false;
		}
		const bool ready = ensure_init();
		if (!ready && g_state != starting)
			return false;
		if (find(name))
			close_view(name);

		auto v = std::make_unique<view_state>();
		v->screen = (w <= 0 || h <= 0);
		v->page = page ? page : "";
		if (v->screen)
			screen_size(v->w, v->h, v->scale);
		else
		{
			v->w = _min(_max(w, 16), 4096);
			v->h = _min(_max(h, 16), 4096);
			v->scale = 1.f;
		}
		v->fps_addon = addon_fps(page);
		webui_health::opened(v->health, now_ms(), 0);
		webui_health::asked(v->health, now_ms(), 0);
		if (!ready)
		{
			v->pending = true; // made when CEF is up (finish_start)
			g_views[name] = std::move(v);
			return true;
		}
		if (!webui_backend::create(name, page_url(page), v->w, v->h, v->scale, webui_backend::paint_mode(g_paint),
								   view_fps(*v)))
		{
			Msg("! webui.open [%s]: the browser was not created", name.c_str());
			return false;
		}
		g_views[name] = std::move(v);
		return true;
	}

	// the views made again (another paint mode): the same pages, sizes and flags; the pages start again
	void reopen_all()
	{
		if (g_state != working)
			return;
		close_sites();
		const std::string focused = g_focused;
		release_focus();
		for (auto& it : g_views)
		{
			view_state& v = *it.second;
			const std::string url = webui_backend::url(it.first);
			webui_backend::destroy(it.first);
			webui_backend::create(it.first, url.empty() ? page_url(v.page.c_str()) : url, v.w, v.h, v.scale,
								  webui_backend::paint_mode(g_paint), view_fps(v));
			if (v.hidden) // it sleeps on: else a closed window (the PDA) paints 60 pictures a second for nobody
				webui_backend::set_hidden(it.first, true);
			v.delivered = v.shown = 0;
		}
		if (!focused.empty() && find(focused))
			set_focus(focused);
	}

	// webui_reload: the addons again, every page again
	void reload_all()
	{
		webui_fx::clear_all(); // the pages start again (and an addon may be off now)
		close_sites();
		for (auto& it : g_views)
		{
			it.second->pins.clear();
			it.second->has_atlas = false;
		}
		webui_anchors::clear_all();
		clear_textures();
		build_registry();
		std::vector<std::string> names;
		for (auto& it : g_views)
		{
			names.push_back(it.first);
			const int was = view_fps(*it.second);
			it.second->fps_addon = addon_fps(it.second->page.c_str()); // [addon] fps edited, or the addon switched
			if (view_fps(*it.second) != was)
				webui_backend::set_frame_rate(it.first, view_fps(*it.second));
		}
		for (const std::string& name : names)
			if (find(name))
				webui_backend::reload(name);
		for (const std::string& name : names) // Lua may close or open views here
			if (find(name))
				lua_event(name, "reloaded", "");
		ensure_loading_view(); // the page of "loading" may be another one now (or none)
	}

	void bench_tick()
	{
		const double t = now_ms();
		if (g_bench.phase < 0)
		{
			// the main menu, a few seconds after the start (shaders, the menu itself)
			if (!in_main_menu() || Device.dwFrame < 200)
				return;
			if (!ensure_init())
			{
				if (g_state == starting)
					return;
				Msg("! webui bench: %s", g_error.c_str());
				Console->Execute("quit");
				g_bench.on = false;
				return;
			}
			g_bench.phase = 0;
			g_bench.phase_at = t;
			g_bench.measuring = false;
			Msg("* webui bench: %ux%u", Device.dwWidth, Device.dwHeight);
			return;
		}
		// the warm-up counts from the first frame of the page (the first start of CEF can take long)
		if (!g_bench.measuring && find("bench"))
		{
			webui_backend::frame_info f;
			if (!webui_backend::frame("bench", f))
			{
				if (t - g_bench.phase_at < 60000)
					g_bench.phase_at = t;
				return;
			}
		}
		if (!g_bench.measuring && t - g_bench.phase_at >= kBenchWarmup)
		{
			print_stats("(warm-up)", true); // the counters from here
			g_bench.measuring = true;
		}
		if (g_bench.measuring && t - g_bench.phase_at >= kBenchWarmup + kBenchMeasure)
		{
			string64 title;
			xr_sprintf(title, "bench [%s]", kBenchPhases[g_bench.phase]);
			print_stats(title, true);
			close_view("bench");
			++g_bench.phase;
			if (g_bench.phase >= int(std::size(kBenchPhases)))
			{
				Msg("* webui bench: done");
				g_bench.on = false;
				Console->Execute("quit");
				return;
			}
			g_bench.phase_at = t;
			g_bench.measuring = false;
			const char* mode = kBenchPhases[g_bench.phase];
			for (const xr_token* k = g_paint_tokens; k->name; ++k)
				if (0 == xr_strcmp(k->name, mode))
					g_paint = k->id;
			if (webui_backend::supported_mode(webui_backend::paint_mode(g_paint)) != webui_backend::paint_mode(g_paint))
				Msg("! webui bench: [%s] is not supported here (%s)", mode, webui_backend::gpu_error());
			if (open_view("bench", "demo/bench.html", 0, 0))
				find("bench")->menu = true;
		}
	}

	// =================================================================================================================
	// the console

	void apply_saved_settings();

	// a command with a function; args may be empty
	class CCC_WebUI : public IConsole_Command
	{
	public:
		typedef void (*fn_t)(LPCSTR args);
		CCC_WebUI(LPCSTR name, fn_t fn, LPCSTR info) : IConsole_Command(name), m_fn(fn), m_info(info)
		{
			bEmptyArgsHandled = true;
			bLowerCaseArgs = false;
		}
		void Execute(LPCSTR args) override { m_fn(args ? args : ""); }
		void Info(TInfo& I) override { xr_strcpy(I, m_info); }

	private:
		fn_t	m_fn;
		LPCSTR	m_info;
	};

	class CCC_WebUIPaint : public CCC_Token
	{
	public:
		CCC_WebUIPaint() : CCC_Token("webui_paint", &g_paint, g_paint_tokens) {}
		void Execute(LPCSTR args) override
		{
			const u32 was = g_paint;
			CCC_Token::Execute(args);
			if (g_paint != was && g_state == working)
			{
				Msg("* webui: paint mode [%s] for the views: they are made again",
					paint_name(webui_backend::supported_mode(webui_backend::paint_mode(g_paint))));
				reopen_all();
			}
		}
	};

	class CCC_WebUIGameFrames : public CCC_Integer
	{
	public:
		CCC_WebUIGameFrames() : CCC_Integer("webui_game_frames", &g_game_frames, 0, 1) {}
		void Execute(LPCSTR args) override
		{
			const int was = g_game_frames;
			CCC_Integer::Execute(args);
			webui_backend::set_game_frames(g_game_frames != 0);
			if (g_game_frames != was && g_state == working)
			{
				Msg("* webui: the pages paint %s: the views are made again",
					g_game_frames ? "for the frames of the game" : "by the clock of CEF");
				reopen_all();
			}
		}
	};

	// webui_window <id> web|native|default; saved as one line per window
	class CCC_WebUIWindow : public IConsole_Command
	{
	public:
		CCC_WebUIWindow() : IConsole_Command("webui_window") { bEmptyArgsHandled = true; }
		void Execute(LPCSTR args) override
		{
			string256 id = "", mode = "";
			sscanf(args ? args : "", "%255s %255s", id, mode);
			const std::string w = window_id(id);
			if (w.empty())
			{
				Msg("~ webui_window <window id> web|native|default; now:");
				for (const auto& it : g_window_modes)
					Msg("~   %s %s", it.first.c_str(), it.second == mode_web ? "web" : "native");
				return;
			}
			if (!xr_strcmp(mode, "web"))
				g_window_modes[w] = mode_web;
			else if (!xr_strcmp(mode, "native"))
				g_window_modes[w] = mode_native;
			else if (!xr_strcmp(mode, "default") || !mode[0])
				g_window_modes.erase(w);
			else
				InvalidSyntax();
		}
		void Save(IWriter* F) override
		{
			for (const auto& it : g_window_modes)
				F->w_printf("%s %s %s\r\n", cName, it.first.c_str(), it.second == mode_web ? "web" : "native");
		}
		void Info(TInfo& I) override { xr_strcpy(I, "<window id> web|native|default"); }
	};

	// webui_permission <addon> <permission> on|off|default; saved as one line per switch
	class CCC_WebUIPermission : public IConsole_Command
	{
	public:
		CCC_WebUIPermission() : IConsole_Command("webui_permission") { bEmptyArgsHandled = true; }
		void Execute(LPCSTR args) override
		{
			string256 addon = "", perm = "", mode = "", list = "";
			sscanf(args ? args : "", "%255s %255s %255s %255s", addon, perm, mode, list);
			if (!addon[0] || !perm[0])
			{
				ensure_registry();
				Msg("~ webui_permission <addon> <permission> on|off|ask|default; the addons and their permissions now:");
				for (const addon_t& a : g_addons)
				{
					std::string line;
					for (const std::string& pm : a.permissions)
						line += pm + " " + permission_state(a.folder, pm) + ", ";
					Msg("~   [%s] %s", a.folder.c_str(), line.empty() ? "(reads only)" : line.c_str());
				}
				return;
			}
			const std::string a = lower(addon), pm = lower(perm);
			if (!xr_strcmp(mode, "on"))
				g_perm_switch[a][pm] = perm_on;
			else if (!xr_strcmp(mode, "session"))
				g_perm_switch[a][pm] = perm_session;
			else if (!xr_strcmp(mode, "off"))
				g_perm_switch[a][pm] = perm_off;
			else if (!xr_strcmp(mode, "ask"))
				g_perm_switch[a][pm] = perm_ask;
			else if (!xr_strcmp(mode, "default") || !mode[0])
				g_perm_switch[a].erase(pm);
			else
				return InvalidSyntax();
			if (pm == "network")
			{
				// the list agreed to: the one of the saved line, else the one the addon has now (none before the
				// addons are read: then it is asked)
				const addon_t* ad = g_registry_built ? find_addon(a) : nullptr;
				const std::string agreed = list[0] ? lower(list) : ad ? net_list(*ad) : std::string();
				if (!xr_strcmp(mode, "on") || !xr_strcmp(mode, "session"))
					g_net_agreed[a] = agreed;
				else
					g_net_agreed.erase(a);
			}
			if (g_registry_built)
			{
				publish_hosts();
				// a page of the addons shows it (not for the lines of user.ltx at the start: nothing is built then)
				lua_event("", "permission", a + " " + pm + " " + permission_state(a, pm));
				// the effects of its views stop with the permission
				if ((pm == "screen.fx" || pm == "camera.fx") && !permitted(a, pm))
					for (auto& it : g_views)
						if (webui_backend::addon_of_url(webui_backend::url(it.first)) == a)
						{
							if (pm == "screen.fx")
								webui_fx::clear_screen(it.first);
							else
								webui_fx::clear_camera(it.first);
						}
			}
		}
		void Save(IWriter* F) override
		{
			for (const auto& a : g_perm_switch)
				for (const auto& p : a.second)
				{
					if (p.second == perm_session)
						continue; // till the game closes
					auto ag = g_net_agreed.find(a.first);
					const bool net = p.second == perm_on && p.first == "network";
					if (net && (ag == g_net_agreed.end() || ag->second.empty()))
						continue; // an "on" for no list: asked again anyway
					F->w_printf("%s %s %s %s%s%s\r\n", cName, a.first.c_str(), p.first.c_str(),
								p.second == perm_on ? "on" : p.second == perm_off ? "off" : "ask", net ? " " : "",
								net ? ag->second.c_str() : "");
				}
		}
		void Info(TInfo& I) override { xr_strcpy(I, "<addon> <permission> on|session|off|ask|default"); }
	};

	// webui_network 0|1: the network of every addon at once
	class CCC_WebUINetwork : public CCC_Integer
	{
	public:
		CCC_WebUINetwork() : CCC_Integer("webui_network", &g_network, 0, 1) {}
		void Execute(LPCSTR args) override
		{
			CCC_Integer::Execute(args);
			if (g_registry_built)
				publish_hosts();
		}
	};

	// webui_addon <folder> on|off|default; no args: the list. Saved as "webui_addon <folder> off" lines
	class CCC_WebUIAddon : public IConsole_Command
	{
	public:
		CCC_WebUIAddon() : IConsole_Command("webui_addon") { bEmptyArgsHandled = true; }
		void Execute(LPCSTR args) override
		{
			string256 folder = "", mode = "";
			sscanf(args ? args : "", "%255s %255s", folder, mode);
			if (!folder[0])
			{
				ensure_registry();
				Msg("~ webui_addon <folder> on|off|default; the addons now:");
				for (const addon_t& a : g_addons)
					Msg("~   [%s] %s: %s%s", a.folder.c_str(), a.name.c_str(), a.enabled ? "on" : "off",
						a.error.empty() ? "" : (" (broken: " + a.error + ")").c_str());
				return;
			}
			const std::string f = lower(folder);
			bool off;
			if (!xr_strcmp(mode, "off"))
				off = true;
			else if (!xr_strcmp(mode, "on") || !xr_strcmp(mode, "default"))
				off = false;
			else
				return InvalidSyntax();
			if (off == (g_addon_off.count(f) != 0))
				return;
			if (off)
				g_addon_off.insert(f);
			else
				g_addon_off.erase(f);
			if (g_registry_built && !find_addon(f))
				Msg("~ webui_addon: no addon [%s] now (kept for when it is there)", f.c_str());
			if (g_registry_built)
				g_addons_changed = true; // one reload for all the switches of this frame (user.ltx: nothing built yet)
		}
		void Save(IWriter* F) override
		{
			for (const std::string& f : g_addon_off)
				F->w_printf("%s %s off\r\n", cName, f.c_str());
		}
		void Info(TInfo& I) override { xr_strcpy(I, "<folder> on|off|default (no args: the list)"); }
	};

	// "<view> <rest>"
	void split_args(LPCSTR args, std::string& first, std::string& rest)
	{
		const std::string a = trim(args ? args : "");
		const size_t sp = a.find(' ');
		first = a.substr(0, sp);
		rest = (sp == std::string::npos) ? std::string() : trim(a.substr(sp + 1));
	}

	void cmd_stats(LPCSTR) { print_stats("", true); }

	// the cost of JSON on big inventories, hop by hop (webui_bench_json.script; a level must be loaded)
	void cmd_bench_json(LPCSTR args)
	{
		if (g_no_lua || !g_pGameLevel)
		{
			Msg("! webui_bench_json: load a game first");
			return;
		}
		const int rounds = atoi(args && *args ? args : "30");
		::luabind::functor<void> f;
		if (ai().script_engine().functor("webui_bench_json.start", f))
			f(rounds > 0 ? rounds : 30);
		else
			Msg("! webui_bench_json: no webui_bench_json.script");
	}
	void cmd_reload(LPCSTR args)
	{
		const std::string v = view_name(trim(args).c_str());
		if (!v.empty() && find(v))
			webui_backend::reload(v);
		else
			reload_all();
	}
	void cmd_open(LPCSTR args)
	{
		std::string view, page;
		split_args(args, view, page);
		if (view.empty() || page.empty())
		{
			Msg("~ webui_open <view> <page>: a view of the screen, shown over the HUD and the main menu");
			return;
		}
		if (open_view(view.c_str(), page.c_str(), 0, 0))
			if (view_state* v = find(view_name(view.c_str())))
				v->hud = v->menu = true;
	}
	void cmd_close(LPCSTR args)
	{
		const std::string v = view_name(trim(args).c_str());
		if (find(v))
			close_view(v);
	}
	void cmd_focus(LPCSTR args)
	{
		const std::string v = view_name(trim(args).c_str());
		if (find(v))
			set_focus(v);
	}
	void cmd_devtools(LPCSTR args)
	{
		const std::string v = view_name(trim(args).c_str());
		if (!dbg_mode())
			Msg("~ webui: DevTools only with -dbg");
		else if (find(v))
			webui_backend::devtools(v);
	}
	void cmd_eval(LPCSTR args)
	{
		std::string view, js;
		split_args(args, view, js);
		if (find(view_name(view.c_str())))
			webui_backend::execute(view_name(view.c_str()), game_to_utf8(js.c_str()));
	}
	void cmd_list(LPCSTR)
	{
		ensure_registry();
		Msg("* webui: mode [%s], paint [%s], %s", g_ui_mode == mode_web ? "web" : "native", paint_name(
			webui_backend::paint_mode(g_paint)), g_state == working ? "CEF works" : g_state == failed ? g_error.c_str()
																								  : "CEF not started");
		for (auto& it : g_views)
			Msg("*   view [%s] %s%s%s%s %dx%d %s", it.first.c_str(), paint_name(webui_backend::mode(it.first)),
				it.second->hud ? " hud" : "", it.second->menu ? " menu" : "", it.second->widget ? " widget" : "",
				it.second->w, it.second->h, webui_backend::url(it.first).c_str());
		for (const addon_t& a : g_addons)
			Msg("*   addon [%s] \"%s\" %s priority %d%s%s", a.folder.c_str(), a.name.c_str(), a.version.c_str(),
				a.priority, a.error.empty() ? "" : " OFF: ", a.error.c_str());
		for (const auto& it : g_windows)
			Msg("*   window [%s] -> %s (%s, priority %d), %s", it.first.c_str(), it.second.page.c_str(),
				it.second.addon.c_str(), it.second.priority, window_mode(it.first) == mode_web ? "web" : "native");
		for (const auto& it : g_widgets)
			Msg("*   widget [%s] -> %s (%s)", it.first.c_str(), it.second.page.c_str(), it.second.addon.c_str());
		for (const std::string& c : g_conflicts)
			Msg("~   conflict: %s", c.c_str());
	}

	void register_console()
	{
		static bool done = false;
		if (done || !Console)
			return;
		done = true;
		CMD3(CCC_Token, "webui_mode", &g_ui_mode, g_mode_tokens);
		static CCC_WebUIPaint c_paint;
		static CCC_WebUIGameFrames c_game_frames;
		static CCC_WebUIWindow c_window;
		static CCC_WebUIPermission c_permission;
		static CCC_WebUIAddon c_addon;
		static CCC_WebUINetwork c_network;
		static CCC_Integer c_load_overlay("webui_load_overlay", &g_load_overlay, 0, 1);
		Console->AddCommand(&c_network);
		Console->AddCommand(&c_addon);
		Console->AddCommand(&c_paint);
		Console->AddCommand(&c_game_frames);
		Console->AddCommand(&c_window);
		Console->AddCommand(&c_permission);
		CMD4(CCC_Integer, "webui_autoreload", &g_autoreload, 0, 1);
		CMD4(CCC_Integer, "webui_preload", &g_preload, 0, 1);
		static CCC_WebUI c_stats("webui_stats", &cmd_stats, "the counters of the views since the last call, in the log");
		static CCC_WebUI c_reload("webui_reload", &cmd_reload, "[view]: the addons and every page again (or one view)");
		static CCC_WebUI c_open("webui_open", &cmd_open, "<view> <page>: a view of the screen over the HUD and the menu");
		static CCC_WebUI c_close("webui_close", &cmd_close, "<view>");
		static CCC_WebUI c_focus("webui_focus", &cmd_focus, "<view>: the mouse and the keyboard to it (Esc back)");
		static CCC_WebUI c_devtools("webui_devtools", &cmd_devtools, "<view>: DevTools in a window of its own");
		static CCC_WebUI c_eval("webui_eval", &cmd_eval, "<view> <js>");
		static CCC_WebUI c_list("webui_list", &cmd_list, "the views, the addons, the windows, the conflicts");
		Console->AddCommand(&c_stats);
		Console->AddCommand(&c_reload);
		Console->AddCommand(&c_open);
		Console->AddCommand(&c_close);
		Console->AddCommand(&c_focus);
		Console->AddCommand(&c_devtools);
		Console->AddCommand(&c_eval);
		Console->AddCommand(&c_list);
		static CCC_WebUI c_bench_json("webui_bench_json", &cmd_bench_json,
			"[rounds]: what JSON costs for 50 / 300 / 1000 items, hop by hop (the log)");
		Console->AddCommand(&c_bench_json);
		apply_saved_settings();
	}

	// user.ltx ran before these commands existed: their lines again
	void apply_saved_settings()
	{
		string_path fn;
		FS.update_path(fn, "$app_data_root$", Console->ConfigFile);
		IReader* F = FS.r_open(fn);
		if (!F)
			return;
		string1024 line;
		while (!F->eof())
		{
			F->r_string(line, sizeof(line));
			_Trim(line);
			if (0 == strncmp(line, "webui_mode ", 11) || 0 == strncmp(line, "webui_paint ", 12) ||
				0 == strncmp(line, "webui_window ", 13) || 0 == strncmp(line, "webui_autoreload ", 17) ||
				0 == strncmp(line, "webui_permission ", 17) || 0 == strncmp(line, "webui_preload ", 14) ||
				0 == strncmp(line, "webui_network ", 14) ||
				0 == strncmp(line, "webui_game_frames ", 18) ||
				0 == strncmp(line, "webui_addon ", 12))
				Console->Execute(line);
		}
		FS.r_close(F);
	}

	// =================================================================================================================
	// the start of CEF before anyone needs it. CefInitialize on a cold machine takes 20-40 s on a hard disk: libcef.dll and
	// its data are paged in from the disk at random (tools\tests\webui_cef: 5900 hard faults, 27 s to CefInitialize,
	// the network service of Chromium restarted meanwhile). So at the start of the game a thread maps the files CEF needs
	// at its start (the images as images: CEF and its processes share these pages) and pages them in by large sequential
	// reads, and keeps them mapped until the first page is up: pages of a mapped view are not dropped as the file cache
	// is. Only what the start needs: not swiftshader, vulkan (a GPU-less fallback) or the other languages. Then CEF starts
	// at once, and a hidden page brings its page process up: the first window opens at once. webui_preload 0 turns it off
	// (CEF then starts at the first page, as before)

	std::atomic<bool>	g_warm_done{false};
	bool		g_preload_done = false;
	std::mutex	g_kept_mx;
	std::vector<void*> g_kept;		// the views of the files of CEF, unmapped when the first page is up
	bool		g_kept_closed = false;
	u32			g_warm_ms = 0, g_warm_mb = 0;
	u32 g_warm_ms_fwd() { return g_warm_ms; }

	// one file mapped and paged in by reads of 8 MB; bytes - its size
	bool keep_file(const std::wstring& path, bool image, unsigned long long& bytes)
	{
		HANDLE f = CreateFileW(path.c_str(), GENERIC_READ | (image ? GENERIC_EXECUTE : 0), FILE_SHARE_READ | FILE_SHARE_DELETE,
							   nullptr, OPEN_EXISTING, 0, nullptr);
		if (f == INVALID_HANDLE_VALUE)
			return false;
		LARGE_INTEGER size = {};
		GetFileSizeEx(f, &size);
		HANDLE m = CreateFileMappingW(f, nullptr, image ? (PAGE_EXECUTE_READ | SEC_IMAGE) : PAGE_READONLY, 0, 0, nullptr);
		CloseHandle(f);
		if (!m)
			return false;
		void* v = MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0);
		CloseHandle(m); // the view keeps the section
		if (!v)
			return false;
		SIZE_T n = SIZE_T(size.QuadPart);
		if (image)
		{
			const IMAGE_DOS_HEADER* dos = (const IMAGE_DOS_HEADER*)v;
			n = ((const IMAGE_NT_HEADERS*)((const char*)v + dos->e_lfanew))->OptionalHeader.SizeOfImage;
		}
		// PrefetchVirtualMemory (Windows 8+; the headers of the build are older): one read of each 8 MB, not a fault a page
		struct range_entry
		{
			PVOID	VirtualAddress;
			SIZE_T	NumberOfBytes;
		};
		static auto prefetch = (BOOL(WINAPI*)(HANDLE, ULONG_PTR, range_entry*, ULONG))GetProcAddress(
			GetModuleHandleW(L"kernel32.dll"), "PrefetchVirtualMemory");
		for (SIZE_T at = 0; at < n; at += SIZE_T(8) << 20)
		{
			range_entry r = {(char*)v + at, (std::min)(n - at, SIZE_T(8) << 20)};
			if (prefetch)
				prefetch(GetCurrentProcess(), 1, &r, 0);
			volatile char sum = 0;
			for (SIZE_T i = 0; i < r.NumberOfBytes; i += 4096)
				sum += ((const char*)r.VirtualAddress)[i];
		}
		bytes += n;
		std::lock_guard<std::mutex> lock(g_kept_mx);
		if (g_kept_closed)
			UnmapViewOfFile(v); // CEF is up already
		else
			g_kept.push_back(v);
		return true;
	}

	// the first page is up (or CEF failed): the pages are CEF's own now
	void release_kept()
	{
		std::lock_guard<std::mutex> lock(g_kept_mx);
		for (void* v : g_kept)
			UnmapViewOfFile(v);
		g_kept.clear();
		g_kept_closed = true;
	}

	void warm_files()
	{
		const std::wstring dir = module_dir() + L"\\cef";
		if (GetFileAttributesW((dir + L"\\libcef.dll").c_str()) == INVALID_FILE_ATTRIBUTES)
		{
			g_warm_done = true;
			return;
		}
		std::thread([dir] {
			load_io::g_disk_hold.fetch_add(1); // the read-ahead of a load waits for it (load_io.h)
			CTimer t;
			t.Start();
			unsigned long long bytes = 0;
			unsigned files = 0;
			for (const wchar_t* name : {L"libcef.dll", L"chrome_elf.dll", L"webui_helper.exe", L"d3dcompiler_47.dll",
										L"dxcompiler.dll"})
				files += keep_file(dir + L"\\" + name, true, bytes);
			// the language of CEF is the one of the UI of Windows (no locale is set): its pak, and en-US, the fallback
			std::vector<std::wstring> data = {L"resources.pak", L"icudtl.dat", L"v8_context_snapshot.bin",
											  L"chrome_100_percent.pak", L"chrome_200_percent.pak", L"locales\\en-US.pak"};
			wchar_t loc[LOCALE_NAME_MAX_LENGTH] = {};
			if (LCIDToLocaleName(MAKELCID(GetUserDefaultUILanguage(), SORT_DEFAULT), loc, LOCALE_NAME_MAX_LENGTH, 0))
			{
				const std::wstring full = loc, lang = full.substr(0, full.find(L'-'));
				for (const std::wstring& l : {full, lang})
					if (l != L"en-US" && GetFileAttributesW((dir + L"\\locales\\" + l + L".pak").c_str()) != INVALID_FILE_ATTRIBUTES)
					{
						data.push_back(L"locales\\" + l + L".pak");
						break;
					}
			}
			for (const std::wstring& name : data)
				files += keep_file(dir + L"\\" + name, false, bytes);
			load_io::g_disk_hold.fetch_sub(1);
			g_warm_ms = t.GetElapsed_ms();
			g_warm_mb = unsigned(bytes >> 20);
			Msg("* webui: the files of CEF mapped in %u ms (%u files, %u MB; kept until the first page is up)", g_warm_ms,
				files, g_warm_mb);
			g_warm_done = true;
		}).detach();
	}

	void preload_tick()
	{
		if (g_preload_done || !g_preload || g_bench.on)
			return;
		// the files are paged in (the device of the game is up: this is a frame): CEF now, not after the main menu
		if (!g_warm_done && g_state == not_tried)
			return;
		g_preload_done = true;
		ensure_init(); // starts it on its thread; the warm-up view waits for it
		if (g_state == failed)
			return;
		if (!find(kWarmView))
			open_view(kWarmView, "core/warm.html", 64, 64); // not drawn anywhere; closes itself when loaded
	}

	class preload_boot : public pureFrame
	{
	public:
		void _BCL OnFrame() override
		{
			preload_tick();
			if (g_preload_done || !g_preload)
				Device.seqFrame.Remove(this);
		}
	};
	preload_boot g_preload_boot;

	// the bench waits for the main menu in a frame callback of its own (the pump needs CEF)
	class bench_boot : public pureFrame
	{
	public:
		void _BCL OnFrame() override
		{
			if (g_state == working)
			{
				Device.seqFrame.Remove(this); // the pump runs it now
				return;
			}
			bench_tick();
			if (!g_bench.on)
				Device.seqFrame.Remove(this);
		}
	};
	bench_boot g_bench_boot;

	// =================================================================================================================
	// the Lua module

	// webui.state(): "off" (not started yet), "starting", "ready", "failed" (webui.last_error() says why). With it and
	// on_webui_event("", "core", "ready" | "failed <why>") a script does not poll: a window asked while it starts is
	// native that once, the next opening is web
	LPCSTR l_state()
	{
		switch (g_state)
		{
		case starting: return "starting";
		case working: return "ready";
		case failed: return "failed";
		default: return "off";
		}
	}

	// true while CEF starts too: the views opened then appear when it is up
	bool l_available()
	{
		ensure_init();
		return g_state == working || g_state == starting;
	}
	LPCSTR l_last_error() { return g_error.c_str(); }
	bool l_open(LPCSTR name, LPCSTR page) { return open_view(name, page, 0, 0); }
	bool l_open_sized(LPCSTR name, LPCSTR page, int w, int h) { return open_view(name, page, w, h); }

	void l_close(LPCSTR name)
	{
		const std::string n = view_name(name);
		if (find(n))
			close_view(n);
	}

	// webui.site_open(view, "youtube"|"google", query, x, y, w, h, via) -> "" or why not (args, permission, undeclared,
	// failed): the site in a browser of its own over the rect (CSS px) of the page. The page hears it as
	// {type:"webui.site"}. via: the addon whose module runs in a page that hosts the code of others (the PDA) - the site
	// is that addon's then, by its manifest and its permission; "" - of the addon of the page
	bool site_place(view_state& v, float x, float y, float w, float h)
	{
		const float cw = float(v.w) / v.scale, ch = float(v.h) / v.scale;
		if (!(x >= 0.f && y >= 0.f && w >= 64.f && h >= 64.f && x + w <= cw + 1.f && y + h <= ch + 1.f))
			return false;
		v.site_x = float(iFloor(x + .5f)), v.site_y = float(iFloor(y + .5f));
		v.site_w = float(iFloor(w + .5f)), v.site_h = float(iFloor(h + .5f));
		return true;
	}

	// put away for a while (the page shows something else there) and back: nothing of it is painted, no input, no sound
	void show_site(view_state& v, bool on)
	{
		view_state* s = site_of(v);
		if (!s || s->site_off == !on)
			return;
		s->site_off = !on;
		if (!v.hidden)
		{
			webui_backend::set_hidden(v.site, !on);
			webui_backend::site_sleep(v.site, !on);
		}
		const std::string page = s->parent;
		if (!on && g_dialog && g_focused == page)
			g_dialog->site_gone();
		if (!on && g_pda_input && g_pda_view == page)
			g_pda_input->site_gone();
	}

	bool l_site_show(LPCSTR name, bool on)
	{
		view_state* v = find(view_name(name));
		if (!v || !site_of(*v))
			return false;
		show_site(*v, on);
		return true;
	}

	LPCSTR l_site_open(LPCSTR name, LPCSTR kind_, LPCSTR query, float x, float y, float w, float h, LPCSTR via)
	{
		const std::string n = view_name(name), kind = lower(kind_ ? kind_ : "");
		view_state* v = find(n);
		if (!v || v->pending || v->world || !webui_backend::site_known(kind))
			return "args";
		const std::string of_page = webui_backend::addon_of_url(webui_backend::url(n));
		const std::string addon = via && via[0] ? lower(via) : of_page;
		if (addon != of_page && of_page != "core" && !permitted(of_page, "addons.host"))
			return "permission";
		const addon_t* a = find_addon(addon);
		if (!a || std::find(a->sites.begin(), a->sites.end(), kind) == a->sites.end())
			return "undeclared";
		if (!permitted(addon, "network"))
			return "permission";
		if (!site_place(*v, x, y, w, h))
			return "args";
		const std::string q = game_to_utf8(query ? query : "");
		if (view_state* s = site_of(*v))
			if (s->site_addon != addon) // another module of the page: a browser of its own
				close_site(n, "other");
		if (view_state* s = site_of(*v))
		{
			const int sw = iFloor(v->site_w * v->scale + .5f), sh = iFloor(v->site_h * v->scale + .5f);
			if (s->w != sw || s->h != sh)
				webui_backend::resize(v->site, s->w = sw, s->h = sh, v->scale);
			s->site_kind = kind;
			show_site(*v, true);
			return webui_backend::site_go(v->site, "home", kind, q) ? "" : "failed";
		}
		auto s = std::make_unique<view_state>();
		s->parent = n;
		s->site_kind = kind;
		s->site_addon = addon;
		s->w = iFloor(v->site_w * v->scale + .5f);
		s->h = iFloor(v->site_h * v->scale + .5f);
		s->scale = v->scale;
		const std::string site = n + "~site";
		if (!webui_backend::create_site(site, kind, q, addon, s->w, s->h, s->scale, webui_backend::paint_mode(g_paint)))
		{
			Msg("! webui.site_open [%s]: the browser was not created", n.c_str());
			return "failed";
		}
		v->site = site;
		g_views[site] = std::move(s);
		return "";
	}

	bool l_site_rect(LPCSTR name, float x, float y, float w, float h)
	{
		view_state* v = find(view_name(name));
		view_state* s = v ? site_of(*v) : nullptr;
		if (!s || !site_place(*v, x, y, w, h))
			return false;
		const int sw = iFloor(v->site_w * v->scale + .5f), sh = iFloor(v->site_h * v->scale + .5f);
		if (s->w != sw || s->h != sh || s->scale != v->scale)
			webui_backend::resize(v->site, s->w = sw, s->h = sh, s->scale = v->scale);
		return true;
	}

	bool l_site_go(LPCSTR name, LPCSTR what)
	{
		view_state* v = find(view_name(name));
		view_state* s = v ? site_of(*v) : nullptr;
		return s && webui_backend::site_go(v->site, what ? what : "", s->site_kind, std::string());
	}

	void l_site_close(LPCSTR name) { close_site(view_name(name)); }

	bool l_is_open(LPCSTR name) { return find(view_name(name)) != nullptr; }

	void l_navigate(LPCSTR name, LPCSTR page)
	{
		const std::string n = view_name(name);
		if (view_state* v = find(n))
		{
			close_site(n);
			v->page = page ? page : "";
			webui_backend::navigate(n, page_url(page));
			page_opened(n);
		}
	}

	void l_reload(LPCSTR name)
	{
		const std::string n = view_name(name);
		if (find(n))
		{
			close_site(n);
			webui_backend::reload(n);
			page_opened(n);
		}
	}

	void l_send(LPCSTR name, LPCSTR json)
	{
		const std::string n = view_name(name);
		if (!find(n))
			return;
		webui_backend::send(n, game_to_utf8(json)); // the helper gives it only to a page of webui.local
	}

	double epoch_ms();

	// webui.send, timed (webui_bench_json): -> the ms of the cp1251 -> UTF-8 conversion; -1 - no such view
	double l_send_timed(LPCSTR name, LPCSTR json)
	{
		const std::string n = view_name(name);
		if (!find(n))
			return -1.0;
		CTimer t;
		t.Start();
		std::string utf8 = game_to_utf8(json);
		const double conv = t.GetElapsed_sec() * 1000.0;
		webui_backend::send(n, std::move(utf8));
		return conv;
	}

	// the clock of the stats in Lua: ms since 1970, fractions of a ms (the page has the same: performance.timeOrigin +
	// performance.now(), and the helper stamps each message it gets with it)
	double l_now_ms() { return epoch_ms(); }

	// webui.save_warm(name): a thread reads and unpacks the save, CSavedGameWrapper(name) takes it then (webui_saves.h);
	// webui.save_warm_state(name): 0 none, 1 being read, 2 ready, 3 failed
	void l_save_warm(LPCSTR name) { webui_saves::warm(name); }
	int l_save_warm_state(LPCSTR name) { return webui_saves::warm_state(name); }

	void l_eval(LPCSTR name, LPCSTR js)
	{
		const std::string n = view_name(name);
		if (find(n))
			webui_backend::execute(n, game_to_utf8(js));
	}

	void l_hud(LPCSTR name, bool on)
	{
		if (view_state* v = find(view_name(name)))
		{
			if (on && !v->hud)
				asked_to_show(view_name(name));
			v->hud = on;
		}
	}

	void l_menu(LPCSTR name, bool on)
	{
		if (view_state* v = find(view_name(name)))
		{
			if (on && !v->menu)
				asked_to_show(view_name(name));
			v->menu = on;
		}
	}

	void l_focus(LPCSTR name, bool on)
	{
		const std::string n = view_name(name);
		if (on)
			set_focus(n);
		else
		{
			if (g_focus_wanted == n)
				g_focus_wanted.clear();
			if (g_focused == n)
				release_focus();
		}
	}

	bool l_is_focused(LPCSTR name) { return !g_focused.empty() && g_focused == view_name(name); }

	// Lua draws for the frames of this view (3D models of its cells): a frame waits (at most 2 game frames) until the
	// message of its tag is with Lua. Off by default: a page without 3D never waits
	void l_frame_sync(LPCSTR name, bool on)
	{
		if (view_state* v = find(view_name(name)))
			v->sync = on;
	}

	// a view kept loaded but not seen: the browser stops painting it (no frames, no requestAnimationFrame)
	void l_hidden(LPCSTR name, bool hidden)
	{
		const std::string n = view_name(name);
		if (view_state* v = find(n))
		{
			if (!hidden && v->hidden && (v->hud || v->menu || g_focused == n))
				asked_to_show(n);
			v->hidden = hidden;
			webui_backend::set_hidden(n, hidden);
			if (view_state* s = site_of(*v); s && !s->site_off)
			{
				webui_backend::set_hidden(v->site, hidden);
				webui_backend::site_sleep(v->site, hidden);
			}
		}
	}

	// webui.keep_esc(view, on): Esc goes to the page only and the focus stays (a page with its own "back"; the page
	// gives the input back with webui.blur())
	void l_keep_esc(LPCSTR name, bool on)
	{
		if (view_state* v = find(view_name(name)))
			v->keep_esc = on;
	}

	void l_devtools(LPCSTR name)
	{
		const std::string n = view_name(name);
		if (!dbg_mode())
			Msg("~ webui: DevTools only with -dbg");
		else if (find(n))
			webui_backend::devtools(n);
	}

	u32 l_frame_seq(LPCSTR name)
	{
		const view_state* v = find(view_name(name));
		return v ? v->shown : 0;
	}

	LPCSTR l_paint_mode(LPCSTR name)
	{
		const std::string n = view_name(name);
		return find(n) ? paint_name(webui_backend::mode(n)) : "";
	}

	bool l_in_menu() { return in_main_menu(); }

	LPCSTR l_texture(LPCSTR name)
	{
		static std::string s;
		s = texture_name(view_name(name));
		return s.c_str();
	}

	LPCSTR l_url(LPCSTR page)
	{
		static std::string s;
		s = page_url(page);
		return s.c_str();
	}

	// --- the modes
	LPCSTR l_mode() { return g_ui_mode == mode_web ? "web" : "native"; }
	void l_set_mode(LPCSTR m)
	{
		if (!xr_strcmp(m, "web"))
			g_ui_mode = mode_web;
		else if (!xr_strcmp(m, "native"))
			g_ui_mode = mode_native;
	}
	LPCSTR l_window_mode(LPCSTR id) { return window_mode(window_id(id)) == mode_web ? "web" : "native"; }
	void l_set_window_mode(LPCSTR id, LPCSTR m)
	{
		const std::string w = window_id(id);
		if (w.empty())
			return;
		if (!xr_strcmp(m, "web"))
			g_window_modes[w] = mode_web;
		else if (!xr_strcmp(m, "native"))
			g_window_modes[w] = mode_native;
		else
			g_window_modes.erase(w);
	}
	LPCSTR l_route(LPCSTR id)
	{
		static std::string s;
		s = route(window_id(id));
		return s.c_str();
	}
	LPCSTR l_window_page(LPCSTR id)
	{
		ensure_registry();
		static std::string s;
		auto it = g_windows.find(window_id(id));
		s = (it == g_windows.end()) ? std::string() : it->second.page;
		return s.c_str();
	}

	// --- the registry
	void l_register_window_p(LPCSTR id, LPCSTR page, int priority, LPCSTR addon)
	{
		const std::string w = window_id(id);
		if (w.empty() || !page || !*page)
		{
			Msg("! webui.register_window: a window id [a-z0-9_.:-] and a page are needed ([%s])", id ? id : "");
			return;
		}
		g_lua_windows[w] = page_t{page, std::string("lua:") + (addon && *addon ? addon : "?"), priority, 0};
		if (g_registry_built)
			build_registry();
	}
	void l_register_window(LPCSTR id, LPCSTR page) { l_register_window_p(id, page, 0, "script"); }
	void l_unregister_window(LPCSTR id)
	{
		if (g_lua_windows.erase(window_id(id)) && g_registry_built)
			build_registry();
	}
	void l_reload_addons() { reload_all(); }

	// the permissions an addon has now: the reads, and what it declared and the player did not switch off
	std::vector<std::string> granted_of(const std::string& addon)
	{
		std::vector<std::string> r;
		const addon_t* found = find_addon(addon);
		if (found && !found->enabled)
			return r;
		r.assign(std::begin(kReadPermissions), std::end(kReadPermissions));
		if (const addon_t* a = found)
			for (const std::string& pm : a->permissions)
				if (!is_read_permission(pm) && permitted(addon, pm))
					r.push_back(pm);
		return r;
	}

	std::string dialogs_json(const addon_t& a)
	{
		std::string r = "[";
		for (const addon_t::dialog_t& d : a.dialogs)
		{
			char reach[32];
			xr_sprintf(reach, "%.2f", d.reach);
			r += (r.size() > 1 ? "," : "") + std::string("{\"name\":") + json_string(d.name) + ",\"text\":" +
				 json_string(d.text) + ",\"answer\":" + json_string(d.answer) + ",\"window\":" +
				 json_string(d.window) + ",\"who\":" + json_string(d.who) + ",\"reach\":" + reach + "}";
		}
		return r + "]";
	}

	LPCSTR l_addons()
	{
		ensure_registry();
		static std::string s;
		s = "[";
		for (const addon_t& a : g_addons)
		{
			if (s.size() > 1)
				s += ",";
			s += "{\"folder\":" + json_string(a.folder) + ",\"name\":" + json_string(a.name) + ",\"version\":" +
				 json_string(a.version) + ",\"author\":" + json_string(a.author) + ",\"priority\":" +
				 std::to_string(a.priority) + ",\"theme\":" + json_string(a.theme) + ",\"module\":" +
				 json_string(a.module) + ",\"pages\":" + json_list(a.pages) + ",\"css\":" + json_list(a.css) +
				 ",\"permissions\":" + json_list(a.permissions) + ",\"granted\":" + json_list(granted_of(a.folder)) +
				 ",\"extends\":" + json_list(a.extends) + ",\"windows\":" + json_list(a.windows) +
				 ",\"hud\":" + json_list(a.hud) + ",\"enabled\":" + (a.enabled ? "true" : "false") +
				 ",\"builtin\":" + (a.builtin ? "true" : "false") +
				 ",\"description\":" + json_string(a.description) + ",\"fps\":" + std::to_string(a.fps) + ",\"dialogs\":" + dialogs_json(a) +
				 ",\"hosts\":" + json_list(a.hosts) + ",\"embeds\":" + json_list(a.embeds) + ",\"sites\":" + json_list(a.sites) + ",\"error\":" + json_string(a.error) + "}";
		}
		s += "]";
		return s.c_str();
	}
	LPCSTR l_windows()
	{
		ensure_registry();
		static std::string s;
		s = "{";
		for (const auto& it : g_windows)
		{
			if (s.size() > 1)
				s += ",";
			s += json_string(it.first) + ":{\"page\":" + json_string(it.second.page) + ",\"addon\":" +
				 json_string(it.second.addon) + ",\"priority\":" + std::to_string(it.second.priority) +
				 ",\"mode\":" + json_string(window_mode(it.first) == mode_web ? "web" : "native") + "}";
		}
		s += "}";
		return s.c_str();
	}
	LPCSTR l_conflicts()
	{
		ensure_registry();
		static std::string s;
		s = "[";
		for (const std::string& c : g_conflicts)
			s += (s.size() > 1 ? "," : "") + json_string(c);
		s += "]";
		return s.c_str();
	}
	int l_api_version() { return kApiVersion; }

	// the URL of the page in a view now (its main frame), "" - none
	LPCSTR l_page_url(LPCSTR name)
	{
		static std::string s;
		const std::string n = view_name(name);
		s = find(n) ? webui_backend::url(n) : std::string();
		return s.c_str();
	}
	// the addon of a URL as the engine sees it ("core" - a page of the game)
	LPCSTR l_addon_of(LPCSTR url)
	{
		static std::string s;
		s = addon_of_url(url ? url : "");
		return s.c_str();
	}
	bool l_debug() { return dbg_mode(); }
	LPCSTR l_permission_state(LPCSTR addon, LPCSTR perm)
	{
		ensure_registry();
		return permission_state(lower(addon ? addon : ""), lower(perm ? perm : ""));
	}
	LPCSTR l_focused() { return g_focused.c_str(); }
	bool l_permission(LPCSTR addon, LPCSTR perm)
	{
		ensure_registry();
		return permitted(lower(addon ? addon : ""), lower(perm ? perm : ""));
	}
	// webui.frame_rate(view, n): the most frames a second of the view (1..the screen's rate, 240 most; over 60 only in
	// the gpu paint mode - CEF); 0 - back to [addon] fps or the default. webui.frame_rate(view): the rate now
	void l_frame_rate_set(LPCSTR name, int fps)
	{
		const std::string n = view_name(name);
		view_state* v = find(n);
		if (!v)
			return;
		v->fps_lua = fps > 0 ? fps : 0;
		webui_backend::set_frame_rate(n, view_fps(*v));
	}
	int l_frame_rate_get(LPCSTR name)
	{
		view_state* v = find(view_name(name));
		if (!v)
			return 0;
		const int f = view_fps(*v);
		return f ? f : default_fps();
	}

	// webui.anchors(view, { {key=, id=, bone=, center=, pos=, up=, los=, use=}, ... }): points of the world the engine
	// projects each frame and sends to the page itself ({type:"anchors", f, a:[[key, x, y, dist, flags], ...]}, x, y in
	// the view's CSS px; flags 1 on the screen, 2 line of sight, 4 gone, 8 usable now). At most 32; nil or {} - none.
	// key: a string or a number; id: an object (else pos: a vector or {x, y, z}); bone: its bone (else center = true:
	// the centre of its bounds, else its position); up: metres up; los: the line of sight wanted; use: flag 8
	float lua_num(const ::luabind::object& o, float def);

	void l_anchors(LPCSTR view, const ::luabind::object& list)
	{
		const std::string n = view_name(view);
		if (!find(n))
			return;
		std::vector<webui_anchors::anchor> out;
		if (list.is_valid() && list.type() == LUA_TTABLE)
			for (int i = 1; i <= 32; ++i)
			{
				::luabind::object e = list[i];
				if (!e.is_valid() || e.type() != LUA_TTABLE)
					break;
				webui_anchors::anchor a;
				::luabind::object k = e["key"];
				if (k.is_valid() && k.type() == LUA_TSTRING)
					a.key = game_to_utf8(::luabind::object_cast<LPCSTR>(k));
				else if (k.is_valid() && k.type() == LUA_TNUMBER)
				{
					char b[32];
					xr_sprintf(b, "%.0f", ::luabind::object_cast<double>(k));
					a.key = b;
				}
				if (a.key.empty() || a.key.size() > 64)
					continue;
				::luabind::object id = e["id"];
				::luabind::object pos = e["pos"];
				if (id.is_valid() && id.type() == LUA_TNUMBER)
					a.id = u16(clampr(::luabind::object_cast<int>(id), 0, 0xFFFE));
				else if (pos.is_valid() && pos.type() == LUA_TUSERDATA)
					a.pos = ::luabind::object_cast<Fvector>(pos);
				else if (pos.is_valid() && pos.type() == LUA_TTABLE)
				{
					a.pos.x = lua_num(pos["x"], lua_num(pos[1], 0.f));
					a.pos.y = lua_num(pos["y"], lua_num(pos[2], 0.f));
					a.pos.z = lua_num(pos["z"], lua_num(pos[3], 0.f));
				}
				else
					continue; // neither an object nor a point
				::luabind::object bone = e["bone"];
				if (bone.is_valid() && bone.type() == LUA_TSTRING)
					a.bone = ::luabind::object_cast<LPCSTR>(bone);
				auto flag = [&](LPCSTR key) {
					::luabind::object f = e[key];
					return f.is_valid() && f.type() == LUA_TBOOLEAN && ::luabind::object_cast<bool>(f);
				};
				a.center = flag("center");
				a.los = flag("los");
				a.use = flag("use");
				a.up = clampr(lua_num(e["up"], 0.f), -5.f, 5.f);
				out.push_back(std::move(a));
			}
		webui_anchors::set(n, std::move(out));
	}

	// webui.pin(view, key, x, y, w, h, ax, ay): the cell (x, y, w, h CSS px) of the page drawn with its point (ax, ay,
	// fractions of the cell) at the anchor key of the view (webui.anchors), in the same game frame; hidden when the
	// anchor is off the screen, out of sight or gone. A pin of the key again: its cell changes. webui.unpin(view, key);
	// webui.unpin(view): all. webui.pin_scale(view, key, ref_dist): scaled by ref_dist / distance (0 - not).
	// webui.pin_atlas(view, x, y, w, h): the part of the page with the cards, not drawn in place (w 0 - none)
	void l_pin(LPCSTR view, LPCSTR key, float x, float y, float w, float h, float ax, float ay)
	{
		view_state* v = find(view_name(view));
		if (!v || !key || !*key || w <= 0.f || h <= 0.f || (v->pins.size() >= 32 && !v->pins.count(game_to_utf8(key))))
			return;
		auto& p = v->pins[game_to_utf8(key)];
		p.x = x, p.y = y, p.w = w, p.h = h;
		p.ax = clampr(ax, -1.f, 2.f), p.ay = clampr(ay, -1.f, 2.f);
	}
	void l_pin_scale(LPCSTR view, LPCSTR key, float ref_dist)
	{
		view_state* v = find(view_name(view));
		if (!v || !key)
			return;
		auto it = v->pins.find(game_to_utf8(key));
		if (it != v->pins.end())
			it->second.ref_dist = _max(0.f, ref_dist);
	}
	void l_unpin(LPCSTR view, LPCSTR key)
	{
		if (view_state* v = find(view_name(view)))
			v->pins.erase(game_to_utf8(key ? key : ""));
	}
	void l_unpin_all(LPCSTR view)
	{
		if (view_state* v = find(view_name(view)))
			v->pins.clear();
	}
	void l_pin_atlas(LPCSTR view, float x, float y, float w, float h)
	{
		view_state* v = find(view_name(view));
		if (!v)
			return;
		v->has_atlas = w > 0.f && h > 0.f;
		v->atlas_x = x, v->atlas_y = y, v->atlas_w = w, v->atlas_h = h;
	}

	// webui.world_surface(view, origin, du, dv): the page is on a model - the world point of its pixel (0,0), the vectors
	// to (w,0) and (0,h) (call it each frame if the model moves); focused, the mouse goes to it by a ray, the view is
	// not drawn on the screen. webui.world_surface(view, nil): a screen view again
	void l_world_surface(LPCSTR view, const ::luabind::object& origin, const ::luabind::object& du,
						 const ::luabind::object& dv)
	{
		view_state* v = find(view_name(view));
		if (!v)
			return;
		if (!origin.is_valid() || origin.type() != LUA_TUSERDATA || !du.is_valid() || du.type() != LUA_TUSERDATA ||
			!dv.is_valid() || dv.type() != LUA_TUSERDATA)
		{
			v->world = false;
			return;
		}
		v->w_origin = ::luabind::object_cast<Fvector>(origin);
		v->w_du = ::luabind::object_cast<Fvector>(du);
		v->w_dv = ::luabind::object_cast<Fvector>(dv);
		v->world = true;
	}
	void l_world_surface_nil(LPCSTR view, const ::luabind::object&) // world_surface(view, nil)
	{
		if (view_state* v = find(view_name(view)))
			v->world = false;
	}
	void l_world_surface_off(LPCSTR view)
	{
		if (view_state* v = find(view_name(view)))
			v->world = false;
	}
	// webui.world_hit(view): vector(u, v, 1 on the page | 0) of the last ray (the cursor while focused)
	Fvector l_world_hit(LPCSTR view)
	{
		Fvector r;
		r.set(0.f, 0.f, 0.f);
		if (view_state* v = find(view_name(view)))
			r.set(v->w_u, v->w_v, v->w_hit ? 1.f : 0.f);
		return r;
	}

	// webui.pda_screen(view, on): the page of view is the screen of the PDA in the hands (3D PDA): drawn on it instead
	// of the native window, the mouse on the PDA and the keys go to it (the keys also to the PDA, as before); not drawn
	// over the screen meanwhile. Off: a view as before
	void l_pda_screen(LPCSTR view, bool on)
	{
		const std::string n = view_name(view);
		view_state* v = find(n);
		if (on)
		{
			if (!v)
				return;
			g_pda_view = n;
			v->keep_esc = true;
			v->hud = false;
			if (g_focused == n)
				release_focus(); // the PDA's own dialog takes the input; no focus dialog of the view on the screen
			webui_backend::focus(n, true); // the caret and :focus in the page
		}
		else if (g_pda_view == n)
		{
			if (g_pda_input)
				g_pda_input->reset_input(); // the keys and buttons held on the page are let go there
			g_pda_view.clear();
			if (v && g_focused != n)
				webui_backend::focus(n, false);
		}
	}

	// webui.typing(view, on): the page says a text field of it has the focus (for a page whose focus CEF does not
	// report); webui.is_typing(view): that, or CEF says an editable element has the focus
	void l_typing(LPCSTR view, bool on)
	{
		if (view_state* v = find(view_name(view)))
			v->typing = on;
	}
	bool l_is_typing(LPCSTR view)
	{
		const std::string n = view_name(view);
		view_state* v = find(n);
		web_dialog* d = n == g_pda_view ? g_pda_input : n == g_focused ? g_dialog : nullptr;
		return v && (v->typing || webui_backend::text_input(n) || (d && d->view == n && d->site_typing()));
	}

	// --- the web talk window (window id "talk"): webui.talk_state(from_n) - the talk as JSON (the log after line from_n);
	// talk_ask(id) - a question of the list now; talk_trade / talk_upgrade / talk_close - as the native buttons and kQUIT
	LPCSTR l_talk_state(int from_n)
	{
		static std::string s;
		s = talk_json(from_n);
		return s.c_str();
	}
	LPCSTR l_talk_state0() { return l_talk_state(0); }
	bool l_talk_ask(LPCSTR id)
	{
		if (!g_talk.wnd || !id)
			return false;
		for (const talk_question_t& q : g_talk.questions)
			if (q.id == id)
				return g_talk.wnd->WebAsk(id);
		return false;
	}
	bool l_talk_trade()
	{
		if (!g_talk.wnd || !g_talk.trade)
			return false;
		g_talk.wnd->SwitchToTrade();
		return true;
	}
	bool l_talk_upgrade()
	{
		if (!g_talk.wnd || !g_talk.upgrade)
			return false;
		g_talk.wnd->SwitchToUpgrade();
		return true;
	}
	bool l_talk_close() { return g_talk.wnd && g_talk.wnd->WebClose(); }

	// --- the screen effects (webui_fx): the kit's SDK calls them for pages with screen.fx / camera.fx
	float lua_num(const ::luabind::object& o, float def)
	{
		return o.is_valid() && o.type() == LUA_TNUMBER ? ::luabind::object_cast<float>(o) : def;
	}
	// a field: {a, b, c} or {name_a=, name_b=, name_c=}
	void lua_vec(const ::luabind::object& t, const char* key, float* out, int n, const char* const* names)
	{
		if (!t.is_valid() || t.type() != LUA_TTABLE)
			return;
		::luabind::object f = t[key];
		if (!f.is_valid() || f.type() != LUA_TTABLE)
			return;
		for (int i = 0; i < n; ++i)
			out[i] = lua_num(f[i + 1], lua_num(f[names[i]], out[i]));
	}
	// webui.pp_set(view, slot 0..3, { blur, gray, duality = {h, v}, noise = {intensity, grain, fps},
	//                                 color_base / color_gray / color_add = {r, g, b} }, fade_ms)
	void l_pp_set(LPCSTR view, int slot, const ::luabind::object& t, float fade_ms)
	{
		const std::string n = view_name(view);
		if (!find(n) || !t.is_valid() || t.type() != LUA_TTABLE)
			return;
		webui_fx::pp_params p;
		p.blur = lua_num(t["blur"], p.blur);
		p.gray = lua_num(t["gray"], p.gray);
		static const char* const hv[] = {"h", "v"};
		static const char* const noise[] = {"intensity", "grain", "fps"};
		static const char* const rgb[] = {"r", "g", "b"};
		float d[2] = {p.dual_h, p.dual_v};
		lua_vec(t, "duality", d, 2, hv);
		p.dual_h = d[0], p.dual_v = d[1];
		float nz[3] = {p.noise_intensity, p.noise_grain, p.noise_fps};
		lua_vec(t, "noise", nz, 3, noise);
		p.noise_intensity = nz[0], p.noise_grain = nz[1], p.noise_fps = nz[2];
		lua_vec(t, "color_base", p.base, 3, rgb);
		lua_vec(t, "color_gray", p.gray_c, 3, rgb);
		lua_vec(t, "color_add", p.add, 3, rgb);
		webui_fx::pp_set(n, slot, p, fade_ms);
	}
	void l_pp_clear(LPCSTR view, int slot, float fade_ms) { webui_fx::pp_clear(view_name(view), slot, fade_ms); }
	// webui.displace(map_view, strength 0..1): the page of map_view is the displacement of the frame; 0 - off
	void l_displace(LPCSTR view, float strength)
	{
		const std::string n = view_name(view);
		if (find(n) || strength <= 0.f)
			webui_fx::displace(n, strength);
	}
	// webui.cam_shake(view, amplitude 0..1, period_ms, duration_ms)
	void l_cam_shake(LPCSTR view, float amplitude, float period_ms, float duration_ms)
	{
		const std::string n = view_name(view);
		if (find(n))
			webui_fx::shake(n, amplitude, period_ms, duration_ms);
	}

	// webui.game_news(from): the game's news log of the actor (the PDA's Logs tab) from index from (0 - all) as JSON:
	// [{"i":n,"type":"news"|"talk","caption":"...","text":"...","texture":"...","time":"dd.mm.yyyy hh:mm"}], at most 500
	// a call; the texts translated, in the code page of the game
	LPCSTR l_game_news(int from)
	{
		static std::string s;
		s = "[";
		CActor* actor = g_pGameLevel ? g_actor : nullptr; // not Actor(): no game object in the main menu
		if (actor && actor->game_news_registry)
		{
			const GAME_NEWS_VECTOR& news = actor->game_news_registry->registry().objects();
			const size_t first = size_t(_max(0, from));
			for (size_t i = first; i < news.size() && i < first + 500; ++i)
			{
				const GAME_NEWS_DATA& n = news[i];
				u32 y, mo, d, h, mi, sec, ms;
				split_time(n.receive_time, y, mo, d, h, mi, sec, ms);
				char when[32];
				xr_sprintf(when, "%02u.%02u.%04u %02u:%02u", d, mo, y, h, mi);
				const LPCSTR caption = n.news_caption.size() ? *CStringTable().translate(n.news_caption) : "";
				const LPCSTR text = n.news_text.size() ? *CStringTable().translate(n.news_text) : "";
				if (s.size() > 1)
					s += ",";
				s += "{\"i\":" + std::to_string(i) + ",\"type\":" +
					 json_string(n.m_type == GAME_NEWS_DATA::eTalk ? "talk" : "news") + ",\"caption\":" +
					 json_string(caption ? caption : "") + ",\"text\":" + json_string(text ? text : "") +
					 ",\"texture\":" + json_string(n.texture_name.size() ? n.texture_name.c_str() : "") +
					 ",\"time\":" + json_string(when) + "}";
			}
		}
		s += "]";
		return s.c_str();
	}

	// the player's switch of an addon (on unless switched off; a missing addon is "on")
	bool l_addon_enabled(LPCSTR folder) { return !g_addon_off.count(lower(folder ? folder : "")); }
	// saved like webui_addon; applied at the next update (the registry and the pages again), then
	// on_webui_event("", "addons", '{"folder":true|false,...}')
	void l_set_addon_enabled(LPCSTR folder, bool on)
	{
		string512 cmd;
		xr_sprintf(cmd, "webui_addon %s %s", folder ? folder : "", on ? "on" : "off");
		Console->Execute(cmd);
	}

	void l_set_permission(LPCSTR addon, LPCSTR perm, LPCSTR mode)
	{
		string512 cmd;
		xr_sprintf(cmd, "webui_permission %s %s %s", addon ? addon : "", perm ? perm : "", mode && *mode ? mode : "default");
		Console->Execute(cmd);
	}
	// the open views as JSON: ["name", ...]
	LPCSTR l_views()
	{
		static std::string s;
		s = "[";
		for (const auto& it : g_views)
			if (it.second->parent.empty())
				s += (s.size() > 1 ? "," : "") + json_string(it.first);
		s += "]";
		return s.c_str();
	}

	LPCSTR l_stats(LPCSTR name)
	{
		static std::string s;
		const std::string n = view_name(name);
		if (!find(n))
			return "";
		webui_backend::view_stats st;
		webui_backend::stats(n, st, false);
		unsigned mf;
		double mms, mmax;
		webui_backend::main_stats(n, mf, mms, mmax, false);
		string512 b;
		xr_sprintf(b, "{\"mode\":\"%s\",\"paints\":%u,\"paint_ms\":%.3f,\"paint_ms_max\":%.3f,\"shown\":%u,\"held\":%u,"
					  "\"dropped\":%u,\"main_frames\":%u,\"main_ms\":%.3f,\"main_ms_max\":%.3f}",
				   paint_name(webui_backend::mode(n)), st.paints, st.paints ? st.paint_ms / st.paints : 0.0,
				   st.paint_ms_max, st.latched, st.held, st.dropped, mf, mf ? mms / mf : 0.0, mmax);
		s = b;
		return s.c_str();
	}

	// the bounds of a model (meshes\<path>.ogf), cached: the radius of its sphere (0 - no such file, or not a skeleton
	// model: script_attachment:set_model asserts on those, so the 3D icons check first), the size and the center of
	// its box
	struct model_bounds
	{
		float	radius = 0.f;
		Fvector	size = {0.f, 0.f, 0.f};
		Fvector	center = {0.f, 0.f, 0.f};
		std::map<std::string, Fvector>	bones;	// where they are in the axes of the model, all its parts visible
	};

	const model_bounds& bounds_of(LPCSTR path)
	{
		static std::map<std::string, model_bounds> cache;
		static const model_bounds none;
		if (!path || !*path)
			return none;
		// the path may come from a page: short, letters, digits, _ - . and the separators, no way up
		const size_t len = xr_strlen(path);
		if (len > 200 || strstr(path, ".."))
			return none;
		for (const char* p = path; *p; ++p)
			if (!isalnum((unsigned char)*p) && *p != '_' && *p != '-' && *p != '.' && *p != '\\' && *p != '/')
				return none;
		string_path name;
		xr_strcpy(name, path);
		if (LPSTR ext = strext(name))
			if (0 == stricmp(ext, ".ogf"))
				*ext = 0;
		auto it = cache.find(name);
		if (it != cache.end())
			return it->second;
		model_bounds& b = cache[name];
		string_path fn;
		if (FS.exist(fn, "$game_meshes$", name, ".ogf"))
		{
			IRenderVisual* v = ::Render->model_Create(name);
			if (v)
			{
				if (IKinematics* k = v->dcast_PKinematics())
				{
					const vis_data& vd = v->getVisData();
					b.radius = vd.sphere.R;
					vd.box.getsize(b.size);
					vd.box.getcenter(b.center);
					k->CalculateBones_Invalidate();
					k->CalculateBones(TRUE);
					for (u16 i = 0; i < k->LL_BoneCount(); ++i)
						b.bones[k->LL_GetData(i).name.c_str()] = k->LL_GetTransform(i).c;
				}
				::Render->model_Delete(v);
			}
		}
		return b;
	}

	// --- the "studio" preview of the models of the cells (DX11; webui_icons3d.script uses it when webui.preview_available())

	bool l_preview_available() { return g_webui_preview_draw != nullptr && g_state == working; }
	// why the studio preview is (not) on, for the log of webui_icons3d
	LPCSTR l_preview_status()
	{
		if (g_state != working)
			return "off: webui does not run";
		if (!g_webui_preview_draw)
			return "off: the renderer has no preview (DX11 only)";
		return "on";
	}

	preview_t* find_preview(LPCSTR view, LPCSTR key)
	{
		view_state* v = find(view_name(view));
		if (!v || !key)
			return nullptr;
		auto it = v->previews.find(key);
		return it == v->previews.end() ? nullptr : it->second.get();
	}

	// a path of a model a page may give: short, letters, digits, _ - . and the separators, no way up
	bool safe_model_path(LPCSTR path)
	{
		if (!path || !*path || xr_strlen(path) > 200 || strstr(path, ".."))
			return false;
		for (const char* c = path; *c; ++c)
			if (!isalnum((unsigned char)*c) && *c != '_' && *c != '-' && *c != '.' && *c != '\\' && *c != '/')
				return false;
		return true;
	}

	// a model loaded (or from the pool) with its bones; null - no such file, or not a skeleton model
	IRenderVisual* load_preview_visual(const std::string& path)
	{
		if (IRenderVisual* v = pool_take(path))
			return v;
		string_path name, fn;
		xr_strcpy(name, path.c_str());
		if (LPSTR ext = strext(name))
			if (0 == stricmp(ext, ".ogf"))
				*ext = 0;
		if (!FS.exist(fn, "$game_meshes$", name, ".ogf"))
			return nullptr;
		IRenderVisual* v = ::Render->model_Create(name);
		if (!v)
			return nullptr;
		IKinematics* k = v->dcast_PKinematics();
		if (!k)
		{
			::Render->model_Delete(v);
			return nullptr;
		}
		k->CalculateBones_Invalidate();
		k->CalculateBones(TRUE);
		if (g_webui_preview_prepare)
			g_webui_preview_prepare(v); // its preview shaders now, in the loading frame: none compiled in a draw
		return v;
	}

	void set_bounds(preview_t& p)
	{
		const vis_data& vd = p.visual->getVisData();
		vd.box.getsize(p.size);
		vd.box.getcenter(p.center);
	}

	struct preview_job
	{
		std::string	view, key, path;	// view "" - a prewarm into the pool
	};
	std::deque<preview_job> g_preview_jobs;

	// the model of a cell: meshes\<visual>.ogf (a skeleton model). 1 - shown from now (it was loaded), 0 - queued: it
	// loads in a later frame, a few ms a frame, and webui_bridge.preview_loaded(view, key, ok) says when; -1 - refused
	int l_preview_set(LPCSTR view, LPCSTR key, LPCSTR visual)
	{
		const std::string vn = view_name(view);
		view_state* v = find(vn);
		if (!v || !key || !*key || xr_strlen(key) > 64 || v->previews.size() >= 512 || !safe_model_path(visual))
			return -1;
		auto& slot = v->previews[key];
		if (slot && slot->path == visual)
			return slot->loading ? 0 : 1;
		auto p = std::make_unique<preview_t>();
		p->path = visual;
		if (slot)
		{
			p->x = slot->x, p->y = slot->y, p->w = slot->w, p->h = slot->h;
			p->hd = slot->hd, p->pt = slot->pt, p->bk = slot->bk, p->light = slot->light;
			p->auto_orient = slot->auto_orient, p->tilt_p = slot->tilt_p, p->tilt_y = slot->tilt_y;
			p->cx = slot->cx, p->cy = slot->cy, p->cw = slot->cw, p->ch = slot->ch;
			p->cam_d = slot->cam_d, p->cam_x = slot->cam_x, p->cam_y = slot->cam_y;
			if (p->cam_d > 0.f)
				p->cam_c = bounds_of(visual).center;
		}
		if (IRenderVisual* pooled = pool_take(visual))
		{
			p->visual = pooled;
			set_bounds(*p);
			slot = std::move(p);
			return 1;
		}
		p->loading = true;
		slot = std::move(p); // the old one (another model) goes to the pool
		if (g_preview_jobs.size() < 4096)
			g_preview_jobs.push_back(preview_job{vn, key, visual});
		return 0;
	}

	// a model loaded into the pool ahead (the items of the player after a level load): the first open shows it at once
	void l_preview_prewarm(LPCSTR visual)
	{
		if (!safe_model_path(visual) || pool_has(visual) || g_preview_jobs.size() >= 4096)
			return;
		for (const preview_job& j : g_preview_jobs)
			if (j.view.empty() && j.path == visual)
				return;
		g_preview_jobs.push_back(preview_job{std::string(), std::string(), visual});
	}

	// the end of each update: the queued models, ~4 ms a frame (at least one), the cells first, then the prewarms
	void preview_tick()
	{
		if (g_preview_jobs.empty())
			return;
		std::vector<std::pair<preview_job, bool>> done;
		CTimer t;
		t.Start();
		for (int n = 0; !g_preview_jobs.empty() && (n == 0 || t.GetElapsed_sec() < 0.004f);)
		{
			// a job of a cell before a prewarm
			auto it = std::find_if(g_preview_jobs.begin(), g_preview_jobs.end(),
								   [](const preview_job& j) { return !j.view.empty(); });
			if (it == g_preview_jobs.end())
				it = g_preview_jobs.begin();
			preview_job job = *it;
			g_preview_jobs.erase(it);
			if (job.view.empty())
			{
				if (pool_has(job.path))
					continue;
				CTimer lt;
				lt.Start();
				pool_put(job.path, load_preview_visual(job.path));
				g_prof.models += lt.GetElapsed_sec() * 1000.0;
				++g_prof.nmodels;
				++n;
				continue;
			}
			view_state* v = find(job.view);
			if (!v)
				continue;
			auto pit = v->previews.find(job.key);
			if (pit == v->previews.end() || pit->second->path != job.path || !pit->second->loading)
				continue; // the cell went or wants another model now
			CTimer lt;
			lt.Start();
			IRenderVisual* vis = load_preview_visual(job.path);
			g_prof.models += lt.GetElapsed_sec() * 1000.0;
			++g_prof.nmodels;
			++n;
			if (!vis)
			{
				v->previews.erase(pit);
				done.emplace_back(job, false);
				continue;
			}
			preview_t& p = *pit->second;
			p.visual = vis;
			p.loading = false;
			set_bounds(p);
			p.apply_bones();
			done.emplace_back(job, true);
		}
		if (done.empty())
			return;
		const std::string who = "models";
		lua_timing timing("preview", who);
		std::vector<std::string> views;
		::luabind::functor<void> loaded;
		if (ai().script_engine().functor("webui_bridge.preview_loaded", loaded))
			for (const auto& d : done)
			{
				loaded(d.first.view.c_str(), d.first.key.c_str(), d.second);
				if (std::find(views.begin(), views.end(), d.first.view) == views.end())
					views.push_back(d.first.view);
			}
		// once a view a frame: the page learns of all its new models in one message
		::luabind::functor<void> batch;
		if (ai().script_engine().functor("webui_bridge.preview_done", batch))
			for (const std::string& vn : views)
				batch(vn.c_str());
	}

	void l_preview_place(LPCSTR view, LPCSTR key, float x, float y, float w, float h)
	{
		if (preview_t* p = find_preview(view, key))
		{
			p->x = clampr(x, -1.f, 2.f), p->y = clampr(y, -1.f, 2.f);
			p->w = clampr(w, 0.f, 1.f), p->h = clampr(h, 0.f, 1.f);
		}
	}

	// webui.preview_clip(view, key, x, y, w, h): only this part of the screen (fractions) shows the model - the visible
	// part of its scroll area; w or h <= 0 - none
	void l_preview_clip(LPCSTR view, LPCSTR key, float x, float y, float w, float h)
	{
		if (preview_t* p = find_preview(view, key))
		{
			if (w <= 0.f || h <= 0.f)
			{
				p->cx = p->cy = p->cw = p->ch = 0.f;
				return;
			}
			p->cx = clampr(x, -1.f, 2.f), p->cy = clampr(y, -1.f, 2.f);
			p->cw = clampr(w, 0.f, 1.f), p->ch = clampr(h, 0.f, 1.f);
		}
	}

	void l_preview_rotate(LPCSTR view, LPCSTR key, float heading, float pitch, float bank)
	{
		if (preview_t* p = find_preview(view, key))
			p->hd = heading, p->pt = pitch, p->bk = bank, p->auto_orient = false;
	}

	// turned by its own box when it is loaded: the longest side along the long side of the cell, the thinnest toward the
	// eye, then tilted (pitch, yaw degrees) - as webui_icons3d turns the attachments
	void l_preview_auto(LPCSTR view, LPCSTR key, float pitch, float yaw)
	{
		if (preview_t* p = find_preview(view, key))
			p->auto_orient = true, p->tilt_p = pitch, p->tilt_y = yaw;
	}

	void l_preview_light(LPCSTR view, LPCSTR key, float k)
	{
		if (preview_t* p = find_preview(view, key))
			p->light = clampr(k, 0.f, 4.f);
	}

	// a camera of its own instead of the framing to the cell: the center of the box of the model (webui.model_center) at
	// (px, py, dist) meters in the space of the camera (x right, y up, z forward), the same narrow lens; dist 0 - framed
	void l_preview_camera(LPCSTR view, LPCSTR key, float dist, float px, float py)
	{
		preview_t* p = find_preview(view, key);
		if (!p || !_valid(dist) || !_valid(px) || !_valid(py))
			return;
		if (dist > 0.f && p->cam_d <= 0.f)
			p->cam_c = bounds_of(p->path.c_str()).center;
		p->cam_d = dist > 0.f ? clampr(dist, 0.02f, 200.f) : 0.f;
		p->cam_x = clampr(px, -100.f, 100.f);
		p->cam_y = clampr(py, -100.f, 100.f);
	}

	// a part of the model of this cell only (a scope that is not on the weapon): with its children; also before it is loaded
	void l_preview_bone_visible(LPCSTR view, LPCSTR key, LPCSTR bone, bool on)
	{
		preview_t* p = find_preview(view, key);
		if (!p || !bone || !*bone || xr_strlen(bone) > 64 || (p->bones.size() >= 64 && !p->bones.count(bone)))
			return;
		p->bones[bone] = on;
		p->apply_bone(bone, on);
	}

	void l_preview_remove(LPCSTR view, LPCSTR key)
	{
		if (view_state* v = find(view_name(view)))
			if (key)
				v->previews.erase(key);
	}

	void l_preview_clear(LPCSTR view)
	{
		if (view_state* v = find(view_name(view)))
			v->previews.clear();
	}

	float l_model_radius(LPCSTR path) { return bounds_of(path).radius; }
	Fvector l_model_size(LPCSTR path) { return bounds_of(path).size; }
	Fvector l_model_center(LPCSTR path) { return bounds_of(path).center; }
	// webui.model_bone(path, bone): the place of a bone in the axes of the model (as model_center), or nil
	::luabind::object l_model_bone(lua_State* L, LPCSTR path, LPCSTR bone)
	{
		const model_bounds& b = bounds_of(path);
		auto it = b.bones.find(bone ? bone : "");
		if (it != b.bones.end())
			return ::luabind::object(L, it->second);
		::luabind::object none(L);
		lua_pushnil(L);
		none.set();
		return none;
	}

	// the depth of field of the frame (near, focus, far in meters), as the zoom of a weapon sets it: the world blurs
	// behind a page while the HUD and the camera-attached models (near) stay sharp; it eases in over 0.2 s. Drawn only
	// with r2_dof_enable on
	void l_set_dof(float n, float focus, float f) { GamePersistent().SetEffectorDOF(Fvector().set(n, focus, f)); }
	void l_restore_dof() { GamePersistent().RestoreEffectorDOF(); }

	// the turn of webui_icons3d.script (orientation()) in C++: the axes of the box by size; the longest along the long
	// side of the cell (x, or y for a tall cell; a long z across a wide cell points to -x, as the attachments did), the
	// middle across it, the thinnest to the camera (z); a mirror is undone on the thin axis; then the tilt
	void auto_orientation(const Fvector& size, bool tall, float pitch_deg, float yaw_deg, Fmatrix& R)
	{
		const float s[3] = {size.x, size.y, size.z};
		int order[3] = {0, 1, 2};
		std::sort(order, order + 3, [&](int a, int b) { return s[a] != s[b] ? s[a] > s[b] : a < b; });
		const int lng = order[0], mid = order[1], thin = order[2];
		Fvector cam[3];
		cam[0].set(1.f, 0.f, 0.f);
		cam[1].set(0.f, 1.f, 0.f);
		cam[2].set(0.f, 0.f, 1.f);
		Fvector rows[3];
		const float sign_long = (lng == 2 && !tall) ? -1.f : 1.f;
		rows[lng].set(cam[tall ? 1 : 0]).mul(sign_long);
		rows[mid].set(cam[tall ? 0 : 1]);
		rows[thin].set(cam[2]);
		const float det = rows[0].x * (rows[1].y * rows[2].z - rows[1].z * rows[2].y) -
						  rows[0].y * (rows[1].x * rows[2].z - rows[1].z * rows[2].x) +
						  rows[0].z * (rows[1].x * rows[2].y - rows[1].y * rows[2].x);
		if (det < 0.f)
			rows[thin].invert();
		const float p = deg2rad(pitch_deg), y = deg2rad(yaw_deg);
		const float cp = _cos(p), sp = _sin(p), cy = _cos(y), sy = _sin(y);
		for (Fvector& r : rows)
		{
			Fvector a;
			a.set(r.x, r.y * cp - r.z * sp, r.y * sp + r.z * cp);	// around x
			r.set(a.x * cy + a.z * sy, a.y, -a.x * sy + a.z * cy);	// around y
		}
		R.identity();
		R.i.set(rows[0]);
		R.j.set(rows[1]);
		R.k.set(rows[2]);
	}

	// the models of the cells of a view, each with the camera of its cell: the rotated box of the model fills 88% of the
	// cell (a narrow lens: 20 degrees, the look of an icon, not of a wide HUD), then the target goes under the page
	void draw_preview(view_state& v)
	{
		if (v.previews.empty() || !g_webui_preview_draw)
			return;
		const float SW = float(Device.dwWidth), SH = float(Device.dwHeight);
		const float tanv = tanf(deg2rad(10.f)), fill = 0.88f;
		std::vector<WebUIPreviewItem> items;
		items.reserve(v.previews.size());
		for (auto& it : v.previews)
		{
			const preview_t& p = *it.second;
			WebUIPreviewItem item;
			item.x = iFloor(p.x * SW + .5f);
			item.y = iFloor(p.y * SH + .5f);
			item.w = iFloor(p.w * SW + .5f);
			item.h = iFloor(p.h * SH + .5f);
			if (item.w < 2 || item.h < 2 || !p.visual || p.loading)
				continue;
			Fmatrix R;
			if (p.auto_orient)
				auto_orientation(p.size, float(item.h) > float(item.w) * 1.15f, p.tilt_p, p.tilt_y, R);
			else
				R.setHPB(deg2rad(p.hd), deg2rad(p.pt), deg2rad(p.bk));
			const float hx = p.size.x * .5f, hy = p.size.y * .5f, hz = p.size.z * .5f;
			const float ex = _abs(R.i.x) * hx + _abs(R.j.x) * hy + _abs(R.k.x) * hz;
			const float ey = _abs(R.i.y) * hx + _abs(R.j.y) * hy + _abs(R.k.y) * hz;
			const float ez = _abs(R.i.z) * hx + _abs(R.j.z) * hy + _abs(R.k.z) * hz;
			const float aspect = float(item.h) / float(item.w); // as Device.fASPECT: x_ndc = x * aspect / (z * tan)
			const float front = _max(_max(ey / (tanv * fill), ex * aspect / (tanv * fill)), 0.01f);
			const bool own = p.cam_d > 0.f; // preview_camera
			const float dist = own ? p.cam_d : front + ez;
			Fmatrix M;
			const Fvector& mid = own ? p.cam_c : p.center;
			M.translate(-mid.x, -mid.y, -mid.z);
			M.mulA_43(R);
			M.mulA_43(Fmatrix().translate(own ? p.cam_x : 0.f, own ? p.cam_y : 0.f, dist));
			CopyMemory(item.xform, &M, sizeof(item.xform));
			item.visual = p.visual;
			item.tan_half_fov = tanv;
			item.znear = _max(0.005f, (own ? dist - ez : front) * 0.5f);
			item.zfar = dist + ez + 1.f;
			item.key = p.light;
			if (p.cw > 0.f && p.ch > 0.f)
			{
				item.cx = iFloor(p.cx * SW + .5f);
				item.cy = iFloor(p.cy * SH + .5f);
				item.cw = iFloor(p.cw * SW + .5f);
				item.ch = iFloor(p.ch * SH + .5f);
				if (item.cw <= 0 || item.ch <= 0)
					continue; // nothing of it shows
			}
			items.push_back(item);
		}
		if (items.empty())
			return;
		CTimer dtm;
		dtm.Start();
		const char* tex = g_webui_preview_draw(items.data(), unsigned(items.size()));
		g_prof.draw += dtm.GetElapsed_sec() * 1000.0;
		++v.preview_draws;
		v.preview_models += unsigned(items.size());
		if (!tex || !*tex)
			return;
		if (!v.preview_shader->inited())
			v.preview_shader->create("hud\\default", tex);
		const float W = SW, H = SH;
		const u32 c = 0xffffffff;
		UIRender->StartPrimitive(6, IUIRender::ptTriList, IUIRender::pttTL);
		push_px(0.f, 0.f, c, 0.f, 0.f);
		push_px(W, 0.f, c, 1.f, 0.f);
		push_px(W, H, c, 1.f, 1.f);
		push_px(0.f, 0.f, c, 0.f, 0.f);
		push_px(W, H, c, 1.f, 1.f);
		push_px(0.f, H, c, 0.f, 1.f);
		UIRender->SetShader(*v.preview_shader);
		UIRender->FlushPrimitive();
	}
} // namespace

void script_register(lua_State* L)
{
	module(L, "webui")
	[
		def("available", &l_available),
		def("last_error", &l_last_error),
		def("open", &l_open),
		def("open", &l_open_sized),
		def("close", &l_close),
		def("is_open", &l_is_open),
		def("site_open", &l_site_open),
		def("site_rect", &l_site_rect),
		def("site_go", &l_site_go),
		def("site_show", &l_site_show),
		def("site_close", &l_site_close),
		def("navigate", &l_navigate),
		def("reload", &l_reload),
		def("send", &l_send),
		def("send_timed", &l_send_timed),
		def("addon_enabled", &l_addon_enabled),
		def("state", &l_state),
		def("pin", &l_pin),
		def("pin_scale", &l_pin_scale),
		def("unpin", &l_unpin),
		def("unpin", &l_unpin_all),
		def("pin_atlas", &l_pin_atlas),
		def("world_surface", &l_world_surface),
		def("world_surface", &l_world_surface_off),
		def("world_surface", &l_world_surface_nil),
		def("world_hit", &l_world_hit),
		def("pda_screen", &l_pda_screen),
		def("typing", &l_typing),
		def("is_typing", &l_is_typing),
		def("talk_state", &l_talk_state),
		def("talk_state", &l_talk_state0),
		def("talk_ask", &l_talk_ask),
		def("talk_trade", &l_talk_trade),
		def("talk_upgrade", &l_talk_upgrade),
		def("talk_close", &l_talk_close),
		def("anchors", &l_anchors),
		def("keep_esc", &l_keep_esc),
		def("game_news", &l_game_news),
		def("pp_set", &l_pp_set),
		def("pp_clear", &l_pp_clear),
		def("displace", &l_displace),
		def("cam_shake", &l_cam_shake),
		def("frame_rate", &l_frame_rate_set),
		def("frame_rate", &l_frame_rate_get),
		def("set_addon_enabled", &l_set_addon_enabled),
		def("now_ms", &l_now_ms),
		def("save_warm", &l_save_warm),
		def("save_warm_state", &l_save_warm_state),
		def("eval", &l_eval),
		def("hud", &l_hud),
		def("menu", &l_menu),
		def("focus", &l_focus),
		def("is_focused", &l_is_focused),
		def("devtools", &l_devtools),
		def("frame_seq", &l_frame_seq),
		def("frame_sync", &l_frame_sync),
		def("hidden", &l_hidden),
		def("paint_mode", &l_paint_mode),
		def("in_menu", &l_in_menu),
		def("texture", &l_texture),
		def("url", &l_url),
		def("mode", &l_mode),
		def("set_mode", &l_set_mode),
		def("window_mode", &l_window_mode),
		def("set_window_mode", &l_set_window_mode),
		def("route", &l_route),
		def("window_page", &l_window_page),
		def("register_window", &l_register_window),
		def("register_window", &l_register_window_p),
		def("unregister_window", &l_unregister_window),
		def("reload_addons", &l_reload_addons),
		def("addons", &l_addons),
		def("windows", &l_windows),
		def("conflicts", &l_conflicts),
		def("api_version", &l_api_version),
		def("page_url", &l_page_url),
		def("addon_of", &l_addon_of),
		def("debug", &l_debug),
		def("permission", &l_permission),
		def("permission_state", &l_permission_state),
		def("focused", &l_focused),
		def("set_permission", &l_set_permission),
		def("views", &l_views),
		def("stats", &l_stats),
		def("preview_available", &l_preview_available),
		def("preview_status", &l_preview_status),
		def("preview_set", &l_preview_set),
		def("preview_place", &l_preview_place),
		def("preview_rotate", &l_preview_rotate),
		def("preview_auto", &l_preview_auto),
		def("preview_clip", &l_preview_clip),
		def("preview_prewarm", &l_preview_prewarm),
		def("preview_light", &l_preview_light),
		def("preview_camera", &l_preview_camera),
		def("preview_bone_visible", &l_preview_bone_visible),
		def("preview_remove", &l_preview_remove),
		def("preview_clear", &l_preview_clear),
		def("model_radius", &l_model_radius),
		def("model_size", &l_model_size),
		def("model_center", &l_model_center),
		def("model_bone", &l_model_bone, raw<1>()),
		def("set_dof", &l_set_dof),
		def("restore_dof", &l_restore_dof)
	];

	register_console();
	static bool bench_checked = false;
	if (!bench_checked)
	{
		bench_checked = true;
		if (g_preload && g_state == not_tried)
		{
			warm_files();
			Device.seqFrame.Add(&g_preload_boot, REG_PRIORITY_LOW);
		}
		if (strstr(Core.Params, "-webui_bench"))
		{
			g_bench.on = true;
			Device.seqFrame.Add(&g_bench_boot, REG_PRIORITY_LOW);
		}
	}
}

// --- the web talk window (ui\UITalkWnd.cpp)
// --- the web page on the 3D PDA's screen (Level.cpp, ui/UIPdaWnd.cpp)
bool pda_draw()
{
	if (g_state != working || g_pda_view.empty())
		return false;
	view_state* v = find(g_pda_view);
	if (!v)
		return false;
	if (g_pda_input)
		g_pda_input->Update(); // the repeat of a held key
	draw_view(g_pda_view, *v);
	return true;
}

static web_dialog* pda_input()
{
	if (!g_pda_input)
		g_pda_input = xr_new<web_dialog>();
	g_pda_input->view = g_pda_view;
	return g_pda_input;
}

bool pda_mouse(float x, float y, int action)
{
	if (g_state != working || g_pda_view.empty() || !find(g_pda_view))
		return false;
	pda_input()->OnMouseAction(x, y, EUIMessages(action));
	return true;
}

bool pda_key(int dik, int action)
{
	view_state* v = g_state == working && !g_pda_view.empty() ? find(g_pda_view) : nullptr;
	if (!v)
		return false;
	web_dialog* d = pda_input();
	if (!CurrentGameUI() || !CurrentGameUI()->GetPdaMenu().IsEnabled())
	{
		d->reset_input(); // the device is lowered: the keys walk, the page does not hear them
		return false;
	}
	const bool site_esc = dik == DIK_ESCAPE && action == WINDOW_KEY_PRESSED && d->site_takes_esc();
	d->OnKeyboardAction(dik, EUIMessages(action));
	if (site_esc)
		return true; // it left the full screen of a video, the PDA stays
	// a text field of the page has the focus: the keys type, the PDA and the actor do not get them (Esc does)
	return dik != DIK_ESCAPE && (v->typing || webui_backend::text_input(g_pda_view) || d->site_typing());
}

// --- typing in a page (Level_input.cpp). The level gives a key to the scripts (on_key_press: hotkeys of mods), to its
// own actions and to the actor's movement around the window that has the input. With a text field of a page or of a site
// focused the key only types: it goes straight to that window.
static xr_vector<int> g_typed; // the keys that went down so: their hold and release are of the page too

static bool typing_now()
{
	CUIGameCustom* ui = g_state == working ? CurrentGameUI() : nullptr;
	CUIDialogWnd* top = ui ? ui->TopInputReceiver() : nullptr;
	if (!top || !top->IR_process())
		return false;
	web_dialog* d = nullptr;
	if (top == g_dialog)
		d = g_dialog;
	else if (top == &ui->GetPdaMenu() && psActorFlags.test(AF_3D_PDA) && !g_pda_view.empty())
		d = pda_input();
	view_state* v = d ? find(d->view) : nullptr;
	return v && (v->typing || webui_backend::text_input(d->view) || d->site_typing());
}

// the keys that never type: Esc, F1-F12, Print Screen, Pause, the mouse, the console and the screenshot
static bool never_types(int dik)
{
	if (dik >= 256 || dik == DIK_ESCAPE || dik == DIK_SYSRQ || dik == DIK_PAUSE || dik == DIK_F11 || dik == DIK_F12 ||
		(dik >= DIK_F1 && dik <= DIK_F10))
		return true;
	const EGameActions a = get_binded_action(dik);
	return a == kCONSOLE || a == kSCREENSHOT;
}

bool type_key(int dik, int action)
{
	const auto it = std::find(g_typed.begin(), g_typed.end(), dik);
	if (action == WINDOW_KEY_HOLD)
		return it != g_typed.end(); // the page repeats a held key itself
	if (action == WINDOW_KEY_RELEASED)
	{
		if (it == g_typed.end())
			return false;
		g_typed.erase(it);
		if (CurrentGameUI())
			CurrentGameUI()->IR_UIOnKeyboardRelease(dik);
		return true;
	}
	if (never_types(dik) || !typing_now())
		return false;
	if (it == g_typed.end())
		g_typed.push_back(dik);
	CurrentGameUI()->IR_UIOnKeyboardPress(dik);
	return true;
}

void talk_begin(CUITalkWnd* wnd)
{
	g_talk.log.clear();
	g_talk.questions.clear();
	g_talk.wnd = wnd;
	g_talk.web = g_talk.ready = g_talk.failed = g_talk.covered = false;
	g_talk.events.clear();
	if (g_state == working)
	{
		const std::string page = route("talk");
		view_state* v = find(kTalkView);
		if (!page.empty())
		{
			if (v && v->page != page)
			{
				close_view(kTalkView);
				v = nullptr;
			}
			if (!v && open_view(kTalkView, page.c_str(), 0, 0))
				v = find(kTalkView);
			if (v && !v->pending)
			{
				g_talk.web = true;
				v->keep_esc = true; // Esc: the talk's (talk_escape)
				webui_backend::set_hidden(kTalkView, false); // painting; shown once it has a frame (talk_tick)
				v->hidden = false;
			}
		}
	}
	talk_changed("open");
}

void talk_end()
{
	if (!g_talk.wnd)
		return;
	if (g_talk.web && find(kTalkView))
		talk_show_view(false); // kept loaded and hidden: the next talk opens at once
	g_talk.wnd = nullptr;
	g_talk.web = g_talk.ready = false;
	talk_changed("close");
}

bool talk_web() { return g_talk.wnd && g_talk.web && g_talk.ready && !g_talk.failed && !g_talk.covered; }

void talk_questions_clear()
{
	if (!g_talk.wnd)
		return;
	g_talk.questions.clear();
	talk_changed("update");
}

void talk_question(const char* text, const char* id, int number, bool final_phrase)
{
	if (!g_talk.wnd || g_talk.questions.size() >= 64)
		return;
	talk_question_t q;
	q.text = text ? text : "";
	q.id = id ? id : "";
	q.num = number + 1;
	q.final_phrase = final_phrase;
	g_talk.questions.push_back(q);
	talk_changed("update");
}

void talk_answer(const char* speaker, const char* text, bool actor)
{
	if (!g_talk.wnd)
		return;
	talk_line l;
	l.n = int(g_talk.log.size()) + 1;
	l.who = actor ? "actor" : "npc";
	l.name = speaker ? speaker : "";
	l.text = text ? text : "";
	g_talk.log.push_back(l);
	if (g_talk.log.size() > 400)
		g_talk.log.erase(g_talk.log.begin());
	talk_changed("update");
}

void talk_iconed(const char* caption, const char* text, const char* texture, const char* templ)
{
	if (!g_talk.wnd)
		return;
	talk_line l;
	l.n = g_talk.log.empty() ? 1 : g_talk.log.back().n + 1;
	l.who = "icon";
	l.caption = caption ? caption : "";
	l.text = text ? text : "";
	l.texture = texture ? texture : "";
	l.templ = templ ? templ : "";
	g_talk.log.push_back(l);
	talk_changed("update");
}

bool loading_on() { return g_load.on; }

void loading_key(bool waiting)
{
	if (!g_load.on)
		return;
	g_load.waiting_key = waiting;
	char j[96];
	xr_sprintf(j, "{\"type\":\"%s\",\"t\":%.0f}", waiting ? "load.wait_key" : "load.dismissed", load_t());
	load_send(j);
}

void render_hud()
{
	if (g_state != working || save_shot_frame())
		return;
	const bool menu = in_main_menu();
	for (auto& it : g_views)
		if (it.second->hud && it.first != g_focused && it.first != g_pda_view && !(menu && it.second->menu))
			draw_view(it.first, *it.second); // the focused one: its dialog; the PDA's: on the PDA
}

void on_level_destroy()
{
	// ~CLevel: Lua is not called from here (the scripts close their views in on_before_level_changing)
	g_no_lua = true;
	release_focus();
	if (g_dialog && g_dialog->IsShown()) // the holder of the level goes with it
	{
		g_dialog->Show(false);
		g_dialog->SetHolder(nullptr);
	}
	close_widgets();
	g_no_lua = false;
	clear_textures(); // up to ~0.5 GB of decoded atlases and PNGs: not across levels
	webui_fx::level_end();
	webui_anchors::clear_all();
	for (auto& it : g_views)
		it.second->previews.clear(); // the models of the level's resources
	g_preview_jobs.clear();
	pool_clear();
}

void on_app_end()
{
	if (g_watch != INVALID_HANDLE_VALUE)
	{
		FindCloseChangeNotification(g_watch);
		g_watch = INVALID_HANDLE_VALUE;
	}
	if (g_state == starting)
	{
		// quitting while CEF starts on its thread: the start ends, then CEF shuts down there
		Device.seqFrame.Remove(&g_start_poll);
		g_views.clear();
		webui_backend::shutdown();
		g_state = failed;
		return;
	}
	if (g_state != working && !g_given_up)
		return;
	release_focus();
	xr_delete(g_dialog);
	Device.seqRender.Remove(&g_menu_render);
	Device.seqFrame.Remove(&g_pump);
	Device.seqFrame.Remove(&g_late_pump);
	g_webui_textures = nullptr;
	g_webui_load_event = nullptr;
	g_webui_load_draw = nullptr;
	g_webui_load_active = nullptr;
	g_webui_load_pulse = nullptr;
	load_fade(false);
	g_pda_view.clear();
	xr_delete(g_pda_input);
	g_views.clear();
	g_preview_jobs.clear();
	pool_clear();
	g_tex_worker.stop();
	g_need_bytes.clear();
	g_tex_reader.reset();
	g_tex_reads.clear();
	g_wait_regions.clear();
	if (g_webui_preview_reset)
		g_webui_preview_reset();
	if (!webui_backend::shutdown())
		Msg("! webui: browsers did not close in 5 s: CEF is not shut down (the process ends without it)");
	g_state = failed;
	g_error = "the game is quitting";
}
} // namespace webui
