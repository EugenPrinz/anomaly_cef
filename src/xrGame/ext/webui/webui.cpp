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
#include "../../../Include/xrRender/UIRender.h"
#include "../../../Include/xrRender/UIShader.h"
#include "../../../Include/xrRender/RenderVisual.h"
#include "../../../Include/xrRender/Kinematics.h"
#include "../../../xrEngine/Render.h"
#include "../../ui/xrUIXmlParser.h"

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
#include <memory>
#include <string>
#include <vector>

using namespace ::luabind;

CDialogHolder* CurrentDialogHolder(); // HUDManager.cpp: the main menu when it is shown, else the UI of the game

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
	};
	frame_prof g_prof;

	// a Lua call timed into g_prof
	struct lua_timing
	{
		CTimer t;
		lua_timing() { t.Start(); }
		~lua_timing()
		{
			g_prof.lua += t.GetElapsed_sec() * 1000.0;
			++g_prof.nlua;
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
		bool			loading = false;	// queued: the model loads in a later frame (a few ms a frame)
		bool			auto_orient = false;// turned by its box (preview_auto): long side along the cell, thin to the eye
		float			tilt_p = 0.f, tilt_y = 0.f;	// degrees, after the auto turn
		preview_t() = default;
		preview_t(const preview_t&) = delete;
		preview_t& operator=(const preview_t&) = delete;
		~preview_t() { pool_put(path, visual); } // back to the pool, not deleted
	};

	struct view_state
	{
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
		std::vector<float> hop_page, hop_queue, hop_lua;	// ms: page -> game, game -> Lua, the Lua handler
		unsigned	preview_models = 0;	// the models in them
		ui_shader	shader;			// hud\default with "$webui$<name>"
		std::map<std::string, std::unique_ptr<preview_t>> previews;	// key -> the model of a cell
		ui_shader	preview_shader;	// hud\default with the preview target
	};

	enum init_state { not_tried, working, failed };
	init_state										g_state = not_tried;
	std::string										g_error;
	std::map<std::string, std::unique_ptr<view_state>>	g_views;
	std::string										g_focused;	// the view that holds the input
	const char	kWarmView[] = "webui-warm";	// the hidden page that brings the page process up (preload)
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
		return g_pGameLevel ? CurrentDialogHolder() : nullptr;
	}

	bool g_no_lua = false; // ~CLevel: no calls into Lua

	// --- Lua: webui_bridge.script
	// source: the addon of the page that sent it ("core" - a page of the game, not under addons\)
	void lua_message(const std::string& view, const std::string& data, unsigned seq, const std::string& source)
	{
		if (g_no_lua)
			return;
		lua_timing timing;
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
		lua_timing timing;
		::luabind::functor<void> f;
		if (ai().script_engine().functor("webui_bridge.on_event", f))
			f(view.c_str(), kind, utf8_to_game(data).c_str());
	}
	void lua_frame(const std::string& view, unsigned seq)
	{
		lua_timing timing;
		::luabind::functor<void> f;
		if (ai().script_engine().functor("webui_bridge.on_frame", f))
			f(view.c_str(), seq);
	}

	// --- drawing: the view over the whole screen
	void draw_preview(view_state& v);

	void draw_view(const std::string& name, view_state& v)
	{
		++v.draws;
		draw_preview(v); // the models of the cells first: the page lies over them
		if (!v.shader->inited())
			v.shader->create("hud\\default", texture_name(name).c_str());
		const float W = float(Device.dwWidth), H = float(Device.dwHeight);
		const u32 c = 0xffffffff;
		UIRender->StartPrimitive(6, IUIRender::ptTriList, IUIRender::pttTL);
		UIRender->PushPoint(0.f, 0.f, 0.f, c, 0.f, 0.f);
		UIRender->PushPoint(W, 0.f, 0.f, c, 1.f, 0.f);
		UIRender->PushPoint(W, H, 0.f, c, 1.f, 1.f);
		UIRender->PushPoint(0.f, 0.f, 0.f, c, 0.f, 0.f);
		UIRender->PushPoint(W, H, 0.f, c, 1.f, 1.f);
		UIRender->PushPoint(0.f, H, 0.f, c, 0.f, 1.f);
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
	// over the main menu: it goes to the holder of the dialogs that is shown, CurrentDialogHolder())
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
				draw_view(view, *v);
		}

		void Update() override
		{
			CUIDialogWnd::Update();
			// the repeat of a held key
			if (m_repeat_dik && Device.dwTimeContinual >= m_repeat_at)
			{
				if (pInput->iGetAsyncKeyState(m_repeat_dik))
				{
					press(m_repeat_dik);
					m_repeat_at = Device.dwTimeContinual + 35;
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
			const int cx = iFloor(x / UI_BASE_WIDTH * (float(v->w) / v->scale));
			const int cy = iFloor(y / UI_BASE_HEIGHT * (float(v->h) / v->scale));
			const int mods = key_mods() | m_buttons;
			using namespace webui_backend;
			switch (action)
			{
			case WINDOW_MOUSE_MOVE:			mouse_move(view, cx, cy, mods, false); break;
			case WINDOW_LBUTTON_DOWN:		button(cx, cy, mb_left, mod_left, false); break;
			case WINDOW_LBUTTON_UP:			button(cx, cy, mb_left, mod_left, true); break;
			case WINDOW_RBUTTON_DOWN:		button(cx, cy, mb_right, mod_right, false); break;
			case WINDOW_RBUTTON_UP:			button(cx, cy, mb_right, mod_right, true); break;
			case WINDOW_CBUTTON_DOWN:		button(cx, cy, mb_middle, mod_middle, false); break;
			case WINDOW_CBUTTON_UP:			button(cx, cy, mb_middle, mod_middle, true); break;
			case WINDOW_MOUSE_WHEEL_UP:		mouse_wheel(view, cx, cy, 0, 120, mods); break;
			case WINDOW_MOUSE_WHEEL_DOWN:	mouse_wheel(view, cx, cy, 0, -120, mods); break;
			default: break;
			}
			return true;
		}

		bool OnKeyboardAction(int dik, EUIMessages action) override
		{
			if (action == WINDOW_KEY_PRESSED)
			{
				press(dik);
				m_repeat_dik = is_modifier(dik) ? 0 : dik;
				m_repeat_at = Device.dwTimeContinual + 400;
				if (dik == DIK_ESCAPE)
					release_focus(); // Esc gives the input back to the game (the page hears it too)
			}
			else if (action == WINDOW_KEY_RELEASED)
			{
				int scan, vk;
				dik_to_key(dik, scan, vk);
				if (vk)
					webui_backend::key(view, vk, scan, true, key_mods());
				if (dik == m_repeat_dik)
					m_repeat_dik = 0;
			}
			return true;
		}

		bool OnKeyboardHold(int) override { return true; }

		void reset_input()
		{
			m_buttons = 0;
			m_repeat_dik = 0;
			m_clicks = 0;
		}

	private:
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
			webui_backend::key(view, vk, scan, false, mods);
			if (const wchar_t c = key_char(dik, vk))
				webui_backend::key_char(view, c, mods);
		}

		void button(int x, int y, webui_backend::mouse_button b, int flag, bool up)
		{
			if (!up)
			{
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
			webui_backend::mouse_click(view, x, y, b, up, m_clicks ? m_clicks : 1, key_mods() | m_buttons);
		}

		int		m_buttons = 0;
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
	class menu_render : public pureRender
	{
	public:
		void _BCL OnRender() override
		{
			if (g_state != working || !in_main_menu())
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

	void set_focus(const std::string& name)
	{
		if (g_focused == name || !find(name) || !shown_holder())
			return;
		release_focus();
		if (!g_dialog)
			g_dialog = xr_new<web_dialog>();
		g_dialog->view = name;
		g_dialog->reset_input();
		g_focused = name;
		webui_backend::focus(name, true);
		g_dialog->ShowDialog(false);
	}

	void print_stats(LPCSTR title, bool reset);
	void view_stat_lines(const std::string& name, const char* name_mark, view_state& v, double span, bool reset,
						 std::vector<std::string>& out);
	extern std::vector<std::string> g_closed_stats;
	extern double g_stats_from;
	double now_ms();

	void close_view(const std::string& name)
	{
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
		std::vector<std::string> windows;	// the window ids its [windows] gives pages for (won or lost)
		std::vector<std::string> hud;		// the view names of its [hud] widgets
		std::string	description;	// [addon] description
		bool		enabled = true;	// the player's switch (webui_addon): off - listed, nothing of it loaded
		std::string	error;		// why it is off, "" - it works
	};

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
				if (!str("name").empty())
					a.name = str("name");
				a.version = str("version");
				a.author = str("author");
				a.description = utf8_to_game(str("description"));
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
				for (const std::string& pm : split_list(str("permissions")))
					a.permissions.push_back(lower(pm));
				for (const std::string& h : split_list(str("hosts")))
				{
					const std::string host = lower(h);
					if (valid_host(host))
						a.hosts.push_back(host);
					else
						Msg("! webui: the addon [%s]: the host [%s] is not taken (a domain name like api.example.com: "
							"no IP, no localhost, no single label)", a.folder.c_str(), host.c_str());
				}
			}
			else
				a.error = "no [addon] section";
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
	// player can switch off per addon (webui_permission), and "network" is off until the player switches it on
	const char* const kReadPermissions[] = {"game.read", "actor.read", "inventory.read", "world.read"};
	const char* const kDangerous[] = {"inventory.write", "money.write", "actor.write", "spawn", "world.write",
									  "network"};
	enum perm_switch { perm_off = 0, perm_on = 1, perm_ask = 2 };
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
		auto sw = g_perm_switch.find(addon);
		if (sw != g_perm_switch.end())
		{
			auto it = sw->second.find(perm);
			if (it != sw->second.end())
				return it->second == perm_on ? "on" : it->second == perm_off ? "off" : "ask";
		}
		return is_dangerous(perm) ? "ask" : "on";
	}

	bool permitted(const std::string& addon, const std::string& perm)
	{
		return 0 == xr_strcmp(permission_state(addon, perm), "on");
	}

	// the hosts of the addons whose network permission is on, to the browser (requests, navigation, CSP)
	void publish_hosts()
	{
		std::map<std::string, std::vector<std::string>> hosts;
		for (const addon_t& a : g_addons)
			if (!a.hosts.empty() && permitted(a.folder, "network"))
				hosts[a.folder] = a.hosts;
		webui_backend::set_allowed_hosts(hosts);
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

	void open_widgets()
	{
		g_widgets_open = true;
		if (g_widgets.empty() || g_state != working)
			return;
		for (const auto& it : g_widgets)
		{
			if (find(it.first))
				continue; // a view of a script has the name
			if (open_view(it.first.c_str(), it.second.page.c_str(), 0, 0))
				if (view_state* v = find(it.first))
				{
					v->hud = true;
					v->widget = true;
				}
		}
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
		if (low.rfind("tex/", 0) == 0)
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

	bool read_dds(const std::string& file, std::string& out)
	{
		string_path fn;
		if (!FS.exist(fn, "$game_textures$", file.c_str(), ".dds"))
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

	// a job to the worker; the file read here the first time (the worker asks again if it dropped it since)
	void post_texture(tex_job&& job)
	{
		if (!g_sent_files.count(job.file))
		{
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
			"input->frame %.1f/%.1f (%u), frame->screen %.1f/%.1f (%u)%s", name_mark, pct(v.hop_page, .5f),
			pct(v.hop_page, .95f), u32(v.hop_page.size()), pct(v.hop_queue, .5f), pct(v.hop_queue, .95f),
			pct(v.hop_lua, .5f), pct(v.hop_lua, .95f), u32(v.hop_lua.size()), pct(s.input_samples, .5f),
			pct(s.input_samples, .95f), u32(s.input_samples.size()), pct(s.latch_samples, .5f),
			pct(s.latch_samples, .95f), u32(s.latch_samples.size()), v.sync ? ", frame sync" : "");
		out.push_back(line);
		if (reset)
		{
			v.draws = v.preview_draws = v.preview_models = 0;
			v.hop_page.clear();
			v.hop_queue.clear();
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
		if (reset)
		{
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

	void drain_events()
	{
		webui_backend::event e;
		for (int n = 0; n < 256 && webui_backend::poll(e); ++n)
		{
			switch (e.kind)
			{
			case webui_backend::ev_message:
			{
				view_state* v = find(e.view);
				if (e.seq && v)
					v->delivered = e.seq; // a new page counts from 1 again: the last one, not the most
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
				lua_event(e.view, "loaded", e.data);
				break;
			case webui_backend::ev_load_error:
				Msg("! webui [%s]: can't load %s", e.view.c_str(), utf8_to_game(e.data).c_str());
				lua_event(e.view, "load_error", e.data);
				break;
			case webui_backend::ev_console:
				Msg("~ webui [%s] %s", e.view.c_str(), utf8_to_game(e.data).c_str());
				break;
			}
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
				Msg("~ webui: long frame %.0f ms: models %u (%.1f ms), textures %.1f ms, Lua %u calls (%.1f ms), "
					"preview draw %.1f ms; the rest %.0f ms is not webui", dt, g_prof.nmodels, g_prof.models,
					g_prof.textures, g_prof.nlua, g_prof.lua, g_prof.draw, _max(0.0, double(dt) - ours));
			}
		}
		g_last_frame = t;
		g_prof = frame_prof();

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

		// the frames of this game frame; Lua hears the tags that reach the screen (Lua may close views here)
		std::vector<std::pair<std::string, unsigned>> shown;
		for (auto& it : g_views)
		{
			view_state& v = *it.second;
			if (!webui_backend::latch(it.first, v.delivered, v.sync))
				continue;
			if (g_webui_update_texture)
				g_webui_update_texture(it.first.c_str());
			webui_backend::frame_info f;
			if (webui_backend::frame(it.first, f) && f.seq && f.seq != v.shown)
			{
				v.shown = f.seq;
				shown.emplace_back(it.first, f.seq);
			}
		}
		for (const auto& s : shown)
			lua_frame(s.first, s.second);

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
		}
	};
	late_pump g_late_pump;

	bool fail(LPCSTR why)
	{
		g_error = why;
		g_state = failed;
		Msg("! webui: %s", why);
		return false;
	}

	// loads libcef from bin\cef\ and starts the browser, once
	bool ensure_init()
	{
		if (g_state != not_tried)
			return g_state == working;

		const std::wstring cef = module_dir() + L"\\cef";
		const std::wstring dll = cef + L"\\libcef.dll";
		if (GetFileAttributesW(dll.c_str()) == INVALID_FILE_ATTRIBUTES)
			return fail("no bin\\cef\\libcef.dll: the CEF runtime of webui is not installed");
		// the delay-loaded imports of libcef.dll find it loaded; its own DLLs come from its folder
		if (!LoadLibraryExW(dll.c_str(), nullptr, LOAD_WITH_ALTERED_SEARCH_PATH))
		{
			string256 why;
			xr_sprintf(why, "bin\\cef\\libcef.dll does not load (error %u)", GetLastError());
			return fail(why);
		}

		string_path content, cache, log;
		FS.update_path(content, "$game_data$", "webui");
		// not under appdata\: $app_data_root$ is scanned recursively at the start of the game, and the profile of
		// Chromium there (its folders and files) kills the start before the log opens; the root of the game is not
		// scanned
		FS.update_path(cache, "$fs_root$", "webui_cache");
		FS.update_path(log, "$logs$", "webui_cef.log");

		webui_backend::config cfg;
		cfg.cef_dir = cef;
		cfg.content_dir = to_wide(content, CP_ACP);
		cfg.cache_dir = to_wide(cache, CP_ACP);
		cfg.log_file = to_wide(log, CP_ACP);
		cfg.frame_rate = 60;
		cfg.devtools = dbg_mode();
		if (g_webui_adapter_luid)
			cfg.has_adapter = g_webui_adapter_luid(cfg.adapter_low, cfg.adapter_high);

		std::string error;
		CTimer timer;
		timer.Start();
		Msg("* webui: starting CEF (%s)...", cfg.has_adapter ? "the adapter of the game known" : "no adapter: cpu");
		FlushLog(); // a start that hangs shows where
		if (!webui_backend::init(cfg, error))
			return fail(error.c_str());
		Msg("* webui: CEF initialized in %u ms (%s)", timer.GetElapsed_ms(), webui_backend::init_report());
		FlushLog();
		for (const char* prefix : {"tex/", "tex-region/", "tex-regions.json", "icon/"})
			webui_backend::add_deferred(prefix);

		g_webui_textures = &g_texture_source;
		Device.seqFrame.Add(&g_pump, REG_PRIORITY_HIGH - 1); // after the input, before the level
		Device.seqFrame.Add(&g_late_pump, REG_PRIORITY_LOW - 1); // after the level, before the render
		Device.seqRender.Add(&g_menu_render, 3);			 // after the main menu, under the cursor
		g_state = working;
		g_stats_from = now_ms();
		ensure_registry();
		const webui_backend::paint_mode best = webui_backend::supported_mode(webui_backend::paint_gpu);
		Msg("* webui: CEF works (started in %u ms), the pages of %s are in [%s]; paint modes up to [%s]%s%s",
			timer.GetElapsed_ms(), kContentUrl, content, paint_name(best), *webui_backend::gpu_error() ? ": " : "",
			webui_backend::gpu_error());
		FlushLog(); // the log file is written only on a freeze, `flush` or the exit: these lines matter
		return true;
	}

	bool open_view(LPCSTR name_, LPCSTR page, int w, int h)
	{
		const std::string name = view_name(name_);
		if (name.empty())
		{
			Msg("! webui.open: the name [%s] is not [a-z0-9_-]{1,48}", name_ ? name_ : "");
			return false;
		}
		if (!ensure_init())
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
		if (!webui_backend::create(name, page_url(page), v->w, v->h, v->scale, webui_backend::paint_mode(g_paint)))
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
		const std::string focused = g_focused;
		release_focus();
		for (auto& it : g_views)
		{
			view_state& v = *it.second;
			const std::string url = webui_backend::url(it.first);
			webui_backend::destroy(it.first);
			webui_backend::create(it.first, url.empty() ? page_url(v.page.c_str()) : url, v.w, v.h, v.scale,
								  webui_backend::paint_mode(g_paint));
			v.delivered = v.shown = 0;
		}
		if (!focused.empty() && find(focused))
			set_focus(focused);
	}

	// webui_reload: the addons again, every page again
	void reload_all()
	{
		clear_textures();
		build_registry();
		std::vector<std::string> names;
		for (auto& it : g_views)
			names.push_back(it.first);
		for (const std::string& name : names)
			if (find(name))
				webui_backend::reload(name);
		for (const std::string& name : names) // Lua may close or open views here
			if (find(name))
				lua_event(name, "reloaded", "");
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
			string256 addon = "", perm = "", mode = "";
			sscanf(args ? args : "", "%255s %255s %255s", addon, perm, mode);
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
			else if (!xr_strcmp(mode, "off"))
				g_perm_switch[a][pm] = perm_off;
			else if (!xr_strcmp(mode, "ask"))
				g_perm_switch[a][pm] = perm_ask;
			else if (!xr_strcmp(mode, "default") || !mode[0])
				g_perm_switch[a].erase(pm);
			else
				return InvalidSyntax();
			if (g_registry_built)
			{
				publish_hosts();
				// a page of the addons shows it (not for the lines of user.ltx at the start: nothing is built then)
				lua_event("", "permission", a + " " + pm + " " + permission_state(a, pm));
			}
		}
		void Save(IWriter* F) override
		{
			for (const auto& a : g_perm_switch)
				for (const auto& p : a.second)
					F->w_printf("%s %s %s %s\r\n", cName, a.first.c_str(), p.first.c_str(),
								p.second == perm_on ? "on" : p.second == perm_off ? "off" : "ask");
		}
		void Info(TInfo& I) override { xr_strcpy(I, "<addon> <permission> on|off|ask|default"); }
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
		static CCC_WebUIWindow c_window;
		static CCC_WebUIPermission c_permission;
		static CCC_WebUIAddon c_addon;
		Console->AddCommand(&c_addon);
		Console->AddCommand(&c_paint);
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
				0 == strncmp(line, "webui_addon ", 12))
				Console->Execute(line);
		}
		FS.r_close(F);
	}

	// =================================================================================================================
	// the start of CEF before anyone needs it. CefInitialize on a cold machine takes seconds: libcef.dll and its data
	// (~400 MB) are read from the disk for the first time and scanned by the antivirus. So at the start of the game a
	// thread reads every file of bin\cef\ once (into the file cache, past the scanner), and in the main menu, when the
	// thread is done, CEF starts and a hidden page brings its page process up: the first window of a level opens at
	// once. webui_preload 0 turns it off (CEF then starts at the first page, as before)

	std::atomic<bool>	g_warm_done{false};
	bool		g_preload_done = false;

	void warm_files()
	{
		const std::wstring dir = module_dir() + L"\\cef";
		if (GetFileAttributesW((dir + L"\\libcef.dll").c_str()) == INVALID_FILE_ATTRIBUTES)
		{
			g_warm_done = true;
			return;
		}
		std::thread([dir] {
			SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
			CTimer t;
			t.Start();
			unsigned long long bytes = 0;
			std::vector<char> buf(1 << 20);
			std::vector<std::wstring> dirs{dir};
			while (!dirs.empty())
			{
				const std::wstring d = dirs.back();
				dirs.pop_back();
				WIN32_FIND_DATAW fd;
				HANDLE h = FindFirstFileW((d + L"\\*").c_str(), &fd);
				if (h == INVALID_HANDLE_VALUE)
					continue;
				do
				{
					if (fd.cFileName[0] == L'.')
						continue;
					const std::wstring path = d + L"\\" + fd.cFileName;
					if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)
					{
						dirs.push_back(path);
						continue;
					}
					HANDLE f = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
										   FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
					if (f == INVALID_HANDLE_VALUE)
						continue;
					DWORD got = 0;
					while (ReadFile(f, buf.data(), DWORD(buf.size()), &got, nullptr) && got)
						bytes += got;
					CloseHandle(f);
				} while (FindNextFileW(h, &fd));
				FindClose(h);
			}
			Msg("* webui: the files of CEF read in %u ms (%u MB)", t.GetElapsed_ms(), unsigned(bytes >> 20));
			g_warm_done = true;
		}).detach();
	}

	void preload_tick()
	{
		if (g_preload_done || !g_preload || g_bench.on)
			return;
		// the main menu shown for a moment (it is loaded and drawn), the files read
		static u32 menu_frames = 0;
		if (!in_main_menu())
			return;
		if (++menu_frames < 60 || !g_warm_done)
			return;
		g_preload_done = true;
		if (!ensure_init())
			return;
		g_init_done_ms = now_ms();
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

	bool l_available() { return ensure_init(); }
	LPCSTR l_last_error() { return g_error.c_str(); }
	bool l_open(LPCSTR name, LPCSTR page) { return open_view(name, page, 0, 0); }
	bool l_open_sized(LPCSTR name, LPCSTR page, int w, int h) { return open_view(name, page, w, h); }

	void l_close(LPCSTR name)
	{
		const std::string n = view_name(name);
		if (find(n))
			close_view(n);
	}

	bool l_is_open(LPCSTR name) { return find(view_name(name)) != nullptr; }

	void l_navigate(LPCSTR name, LPCSTR page)
	{
		const std::string n = view_name(name);
		if (view_state* v = find(n))
		{
			v->page = page ? page : "";
			webui_backend::navigate(n, page_url(page));
		}
	}

	void l_reload(LPCSTR name)
	{
		const std::string n = view_name(name);
		if (find(n))
			webui_backend::reload(n);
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

	void l_eval(LPCSTR name, LPCSTR js)
	{
		const std::string n = view_name(name);
		if (find(n))
			webui_backend::execute(n, game_to_utf8(js));
	}

	void l_hud(LPCSTR name, bool on)
	{
		if (view_state* v = find(view_name(name)))
			v->hud = on;
	}

	void l_menu(LPCSTR name, bool on)
	{
		if (view_state* v = find(view_name(name)))
			v->menu = on;
	}

	void l_focus(LPCSTR name, bool on)
	{
		const std::string n = view_name(name);
		if (on)
			set_focus(n);
		else if (g_focused == n)
			release_focus();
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
		if (find(n))
			webui_backend::set_hidden(n, hidden);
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
				 ",\"description\":" + json_string(a.description) +
				 ",\"hosts\":" + json_list(a.hosts) + ",\"error\":" + json_string(a.error) + "}";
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
				if (v->dcast_PKinematics())
				{
					const vis_data& vd = v->getVisData();
					b.radius = vd.sphere.R;
					vd.box.getsize(b.size);
					vd.box.getcenter(b.center);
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
			done.emplace_back(job, true);
		}
		if (done.empty())
			return;
		lua_timing timing;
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
			const float dist = front + ez;
			Fmatrix M;
			M.translate(-p.center.x, -p.center.y, -p.center.z);
			M.mulA_43(R);
			M.mulA_43(Fmatrix().translate(0.f, 0.f, dist));
			CopyMemory(item.xform, &M, sizeof(item.xform));
			item.visual = p.visual;
			item.tan_half_fov = tanv;
			item.znear = _max(0.005f, front * 0.5f);
			item.zfar = dist + ez + 1.f;
			item.key = p.light;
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
		UIRender->PushPoint(0.f, 0.f, 0.f, c, 0.f, 0.f);
		UIRender->PushPoint(W, 0.f, 0.f, c, 1.f, 0.f);
		UIRender->PushPoint(W, H, 0.f, c, 1.f, 1.f);
		UIRender->PushPoint(0.f, 0.f, 0.f, c, 0.f, 0.f);
		UIRender->PushPoint(W, H, 0.f, c, 1.f, 1.f);
		UIRender->PushPoint(0.f, H, 0.f, c, 0.f, 1.f);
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
		def("navigate", &l_navigate),
		def("reload", &l_reload),
		def("send", &l_send),
		def("send_timed", &l_send_timed),
		def("addon_enabled", &l_addon_enabled),
		def("set_addon_enabled", &l_set_addon_enabled),
		def("now_ms", &l_now_ms),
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
		def("preview_prewarm", &l_preview_prewarm),
		def("preview_light", &l_preview_light),
		def("preview_remove", &l_preview_remove),
		def("preview_clear", &l_preview_clear),
		def("model_radius", &l_model_radius),
		def("model_size", &l_model_size),
		def("model_center", &l_model_center),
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

void render_hud()
{
	if (g_state != working)
		return;
	const bool menu = in_main_menu();
	for (auto& it : g_views)
		if (it.second->hud && it.first != g_focused && !(menu && it.second->menu)) // the focused one: its dialog
			draw_view(it.first, *it.second);
}

void on_level_destroy()
{
	// ~CLevel: Lua is not called from here (the scripts close their views in on_before_level_changing)
	g_no_lua = true;
	release_focus();
	close_widgets();
	g_no_lua = false;
	clear_textures(); // up to ~0.5 GB of decoded atlases and PNGs: not across levels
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
	if (g_state != working)
		return;
	release_focus();
	xr_delete(g_dialog);
	Device.seqRender.Remove(&g_menu_render);
	Device.seqFrame.Remove(&g_pump);
	Device.seqFrame.Remove(&g_late_pump);
	g_webui_textures = nullptr;
	g_views.clear();
	g_preview_jobs.clear();
	pool_clear();
	g_tex_worker.stop();
	g_need_bytes.clear();
	g_wait_regions.clear();
	if (g_webui_preview_reset)
		g_webui_preview_reset();
	if (!webui_backend::shutdown())
		Msg("! webui: browsers did not close in 5 s: CEF is not shut down (the process ends without it)");
	g_state = failed;
	g_error = "the game is quitting";
}
} // namespace webui
