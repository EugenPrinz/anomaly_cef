#pragma once

// [ext:webui] hooks of the web views into the engine code (each call site is marked "// [ext:webui]")
//
// Off at build time: /p:EnableWebUI=false to MSBuild (the default) leaves ext\webui out of xrGame and libcef out of
// the exe, XR_WEBUI_ENABLED is 0 and the hooks below are empty inlines. On, the module still waits for Lua to ask:
// nothing of CEF loads until a script calls webui.open (or webui.available), and a game without bin\cef\ runs on with
// webui.available() false.
struct lua_State;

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
#else
	inline void	script_register	(lua_State*)	{}
	inline void	render_hud		()				{}
	inline void	on_level_destroy()				{}
	inline void	on_app_end		()				{}
#endif
}
