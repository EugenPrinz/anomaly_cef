#pragma once

// [ext:webui] hooks of the web views into the engine code (each call site is marked "// [ext:webui]")
//
// Off at build time: /p:EnableWebUI=false to MSBuild (the default) leaves ext\webui out of xrGame and libcef out of
// the exe, XR_WEBUI_ENABLED is 0 and the hooks below are empty inlines. On, the module still waits for Lua to ask:
// nothing of CEF loads until a script calls webui.open (or webui.available), and a game without bin\cef\ runs on with
// webui.available() false.
struct lua_State;
class CUITalkWnd;

#ifndef XR_WEBUI_ENABLED
#	define XR_WEBUI_ENABLED 0
#endif

namespace webui
{
#if XR_WEBUI_ENABLED
	// the Lua module "webui" (script_engine_export.cpp)
	void	script_register	(lua_State* L);
	// the views shown over the HUD (CHUDManager::RenderUI, under the game UI)
	void	render_hud		();
	// the level goes (CLevel::~CLevel): the view that held the input lets it go
	void	on_level_destroy();
	// the game quits (CGamePersistent::OnAppEnd): the browser shuts down
	void	on_app_end		();
	// the web loading screen: "press any key" shown (true) / the key pressed or no prompt (false)
	void	loading_key		(bool waiting);
	// the web talk window (CUITalkWnd stays the controller; ui\UITalkWnd.cpp): the talk begins / ends, its lines and
	// questions (translated, the code page of the game); talk_web: the page shows it (the native window not drawn)
	void	talk_begin		(CUITalkWnd* wnd);
	void	talk_end		();
	bool	talk_web		();
	void	talk_questions_clear();
	void	talk_question	(const char* text, const char* id, int number, bool final_phrase);
	void	talk_answer		(const char* speaker, const char* text, bool actor);
	void	talk_iconed		(const char* caption, const char* text, const char* texture, const char* templ);
	// the web page on the 3D PDA's screen (webui.pda_screen): draws it instead of the native PDA window (true - drawn,
	// Level.cpp); the mouse (true - taken, not to the native window) and the keys of CUIPdaWnd go to it
	// the web loading page shows (from the load to the end of its fade): the game's own loading text is not drawn
	bool	loading_on		();
	bool	pda_draw		();
	bool	pda_mouse		(float x, float y, int action);
	bool	pda_key			(int dik, int action);	// true - taken (a text field of the page has the focus)
	// CLevel's keys (WINDOW_KEY_PRESSED, _HOLD, _RELEASED): true - it types in a text field of a page, nobody else gets it
	bool	type_key		(int dik, int action);
#else
	inline void	script_register	(lua_State*)	{}
	inline void	render_hud		()				{}
	inline void	on_level_destroy()				{}
	inline void	on_app_end		()				{}
	inline void	loading_key		(bool)			{}
	inline void	talk_begin		(CUITalkWnd*)	{}
	inline void	talk_end		()				{}
	inline bool	talk_web		()				{ return false; }
	inline void	talk_questions_clear()			{}
	inline void	talk_question	(const char*, const char*, int, bool) {}
	inline void	talk_answer		(const char*, const char*, bool) {}
	inline void	talk_iconed		(const char*, const char*, const char*, const char*) {}
	inline bool	loading_on		()				{ return false; }
	inline bool	pda_draw		()				{ return false; }
	inline bool	pda_mouse		(float, float, int) { return false; }
	inline bool	pda_key			(int, int)		{ return false; }
	inline bool	type_key		(int, int)		{ return false; }
#endif
}
