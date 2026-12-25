#include "stdafx.h"
#include "MonitorList.h"
#include "XR_IOConsole.h"

bool CRenderDevice::on_message(HWND hWnd, UINT uMsg, WPARAM wParam, LPARAM lParam, LRESULT& result)
{
	switch (uMsg)
	{
	case WM_SYSKEYDOWN:
		{
			return true;
		}
	case WM_ACTIVATE:
		{
#ifdef INGAME_EDITOR
        if (editor())
        {
            Device.b_is_Active = TRUE;
            break;
        }
#endif // #ifdef INGAME_EDITOR
			OnWM_Activate(wParam, lParam);
			return (false);
		}
	case WM_SETCURSOR:
		{
#ifdef INGAME_EDITOR
        if (editor())
            break;
#endif // #ifdef INGAME_EDITOR

			// the console has let the mouse go (windowed): the cursor of the system, as over any window (the arrow,
			// the sizing arrows at the frame), not the shape it had last (the busy one of the start)
			if (Console && Console->mouse_released())
				return (false);

			// over the picture no system cursor while the game holds the mouse, whatever the ShowCursor count is (a
			// show more than hides - a reset, a focus change, a message box - let the Windows cursor appear over the
			// game); the game draws its own. Out of focus the arrow, or the hidden one would stay over the window
			if (LOWORD(lParam) == HTCLIENT)
			{
				extern u32 g_screenmode;
				bool held = (psDeviceFlags2.test(rsAlwaysActive) && g_screenmode != 2) ? !!b_hide_cursor : !!b_is_Active;
				SetCursor(held ? NULL : LoadCursor(NULL, IDC_ARROW));
			}

			result = 1;
			return (true);
		}
	case WM_SYSCOMMAND:
		{
#ifdef INGAME_EDITOR
        if (editor())
            break;
#endif // #ifdef INGAME_EDITOR

			// Prevent moving/sizing and power loss in fullscreen mode
			switch (wParam)
			{
			case SC_MOVE:
			case SC_SIZE:
			case SC_MAXIMIZE:
			case SC_MONITORPOWER:
				result = 1;
				return (true);
			}
			return (false);
		}
	case WM_CLOSE:
		{
			Engine.Event.Defer("KERNEL:disconnect");
			Engine.Event.Defer("KERNEL:quit");								 
#ifdef INGAME_EDITOR
        if (editor())
            break;
#endif // #ifdef INGAME_EDITOR

			result = 0;
			return (true);
		}
	case WM_HOTKEY: // prevent 'ding' sounds caused by Alt+key combinations
	case WM_SYSCHAR:
		result = 0;
		return true;

	case WM_CHAR:
		Device.imgui().InputChar(wParam);
		return false;

	case WM_INPUTLANGCHANGE:
		Device.imgui().UpdateInputLang();
		return false;

	case WM_DISPLAYCHANGE:
		InterlockedExchange(&g_monitor_list_dirty, 1);
		return false;
	}

	return (false);
}

//-----------------------------------------------------------------------------
// Name: WndProc()
// Desc: Static msg handler which passes messages to the application class.
//-----------------------------------------------------------------------------
LRESULT CALLBACK WndProc(HWND hWnd, UINT uMsg, WPARAM wParam, LPARAM lParam)
{
	LRESULT result;
	if (Device.on_message(hWnd, uMsg, wParam, lParam, result))
		return (result);

	return (DefWindowProc(hWnd, uMsg, wParam, lParam));
}
