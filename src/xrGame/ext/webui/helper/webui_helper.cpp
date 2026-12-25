// [ext:webui] the subprocess of CEF (renderer, GPU, utility): cef\webui_helper.exe next to libcef.dll.
// The game itself is the browser process; it starts this exe for everything else (CefSettings::browser_subprocess_path).
//
// In the renderer it gives every page window.webui, the bridge to the game:
//   webui.send(obj | string)  - a message to Lua (webui_bridge.on_message), objects go as JSON
//   webui.sendFrame(obj | string[, {hold}]) - the same, tagged with the frame that shows the page as it is now: the number goes
//                               into the 2x2 CSS pixels in the top left corner (the engine reads them out of the frame
//                               and paints them over), so the engine knows which message the frame on the screen shows
//                               (the 3D models of a page follow its frames exactly). Returns the number
//   webui.on(fn) / webui.off(fn) - the handlers of the messages from Lua (webui.send(name, json) there)
//   webui.blur()              - give the mouse and the keyboard back to the game
//   webui.close()             - close this view
#include <windows.h>

#include <string>

#include "include/cef_app.h"
#include "include/cef_render_process_handler.h"
#include "include/cef_v8.h"

namespace {

// ms since 1970 with fractions: the clock of the game's stats (the same machine, the same system time)
double epoch_ms()
{
	typedef VOID(WINAPI * precise_t)(LPFILETIME);
	static precise_t precise =
		reinterpret_cast<precise_t>(GetProcAddress(GetModuleHandleA("kernel32.dll"), "GetSystemTimePreciseAsFileTime"));
	FILETIME ft;
	if (precise)
		precise(&ft);
	else
		GetSystemTimeAsFileTime(&ft);
	ULARGE_INTEGER u;
	u.LowPart = ft.dwLowDateTime;
	u.HighPart = ft.dwHighDateTime;
	return double(u.QuadPart - 116444736000000000ULL) / 10000.0;
}

double qpc_ms()
{
	static LARGE_INTEGER f = [] { LARGE_INTEGER x; QueryPerformanceFrequency(&x); return x; }();
	LARGE_INTEGER c;
	QueryPerformanceCounter(&c);
	return double(c.QuadPart) * 1000.0 / double(f.QuadPart);
}

const char kShim[] = R"JS(
(function () {
	const w = window.webui;
	const handlers = [];
	const text = (m) => (typeof m === 'string' ? m : JSON.stringify(m));
	w.send = function (m) { w.__send(text(m)); };
	// the frame tag: an opaque 2x2 CSS px element in the top left corner, its color the number
	let seq = 0, tag = null;
	// opts.hold: the frame may wait (at most 2 game frames) until Lua has this message - for moves of 3D models already on
	// the screen (drag, scroll); new cells (an open, a tab, new items) do not ask it and are never waited for
	w.sendFrame = function (m, opts) {
		seq = (seq % 0x7FFFFF) + 1;
		const tagged = seq | ((opts && opts.hold) ? 0x800000 : 0);
		const root = document.documentElement;
		if (root) {
			if (!tag) {
				tag = document.createElement('webui-frame-tag');
				tag.setAttribute('aria-hidden', 'true');
				tag.style.cssText = 'all:initial!important;display:block!important;position:fixed!important;' +
					'left:0!important;top:0!important;width:2px!important;height:2px!important;margin:0!important;' +
					'z-index:2147483647!important;pointer-events:none!important;opacity:1!important;' +
					'transform:none!important;contain:strict!important;';
			}
			if (tag.parentNode !== root) root.appendChild(tag);
			tag.style.setProperty('background',
				'rgb(' + ((tagged >> 16) & 255) + ',' + ((tagged >> 8) & 255) + ',' + (tagged & 255) + ')', 'important');
		}
		w.__send(text(m), seq);
		return seq;
	};
	w.on = function (f) { if (typeof f === 'function') handlers.push(f); };
	w.off = function (f) { const i = handlers.indexOf(f); if (i >= 0) handlers.splice(i, 1); };
	w.blur = function () { w.__ctl('blur'); };
	w.close = function () { w.__ctl('close'); };
	// the last message from the game: { at (ms since 1970, when this process got it), bytes (UTF-8), str_ms (the
	// string into V8), parse_ms (JSON.parse) } - for measuring (webui_bench_json)
	let last = null;
	w.recvInfo = function () { return last; };
	w.__recv = function (m, info) {
		last = info || null;
		// the state of the game as CSS variables of the page (webui_bridge pushes them on change): --health, ...
		if (m && m.type === 'webui.vars' && m.vars && typeof m.vars === 'object') {
			const st = document.documentElement && document.documentElement.style;
			if (st) for (const k of Object.keys(m.vars)) if (/^--[a-z0-9-]+$/.test(k)) st.setProperty(k, String(m.vars[k]));
		}
		for (const f of handlers.slice()) {
			try { f(m); } catch (e) { console.error(e); }
		}
	};
	Object.freeze(w);
})();
)JS";

// window.webui.__send(string[, frame]) and window.webui.__ctl(string): a process message to the game
class BridgeHandler : public CefV8Handler
{
public:
	bool Execute(const CefString& name, CefRefPtr<CefV8Value>, const CefV8ValueList& args,
				 CefRefPtr<CefV8Value>&, CefString& exception) override
	{
		const bool send = (name == "__send");
		if (!send && name != "__ctl")
			return false;
		if (args.empty() || args.size() > 2 || !args[0]->IsString() || (args.size() == 2 && !args[1]->IsInt()))
		{
			exception = "webui: a string (and a frame number) is expected";
			return true;
		}
		// the context that entered the call: a frame that calls parent.webui.send(...) is that frame, not the page
		// that owns window.webui (the game drops messages of sub-frames)
		CefRefPtr<CefV8Context> context = CefV8Context::GetEnteredContext();
		if (!context || !context->GetFrame())
			return true;
		if (args[0]->GetStringValue().length() > (1u << 20))
		{
			exception = "webui: a message is limited to 1 MB";
			return true;
		}
		CefRefPtr<CefProcessMessage> msg = CefProcessMessage::Create(send ? "webui.send" : "webui.ctl");
		msg->GetArgumentList()->SetString(0, args[0]->GetStringValue());
		if (send && args.size() == 2)
			msg->GetArgumentList()->SetInt(1, args[1]->GetIntValue()); // the frame tag (sendFrame)
		context->GetFrame()->SendProcessMessage(PID_BROWSER, msg);
		return true;
	}

private:
	IMPLEMENT_REFCOUNTING(BridgeHandler);
};

bool is_webui(const std::string& url)
{
	static const char origin[] = "https://webui.local/";
	return url.size() >= sizeof(origin) - 1 && _strnicmp(url.c_str(), origin, sizeof(origin) - 1) == 0;
}

// "webui.pong": to the game, stage 0 - the page process heard the ping, 1 - the page got a frame after it
void pong(CefRefPtr<CefFrame> frame, int id, int stage)
{
	CefRefPtr<CefProcessMessage> msg = CefProcessMessage::Create("webui.pong");
	msg->GetArgumentList()->SetInt(0, id);
	msg->GetArgumentList()->SetInt(1, stage);
	frame->SendProcessMessage(PID_BROWSER, msg);
}
class PongHandler : public CefV8Handler
{
public:
	PongHandler(CefRefPtr<CefFrame> frame, int id) : m_frame(frame), m_id(id) {}
	bool Execute(const CefString&, CefRefPtr<CefV8Value>, const CefV8ValueList&, CefRefPtr<CefV8Value>&, CefString&) override
	{
		if (m_frame && m_frame->IsValid())
			pong(m_frame, m_id, 1);
		return true;
	}

private:
	CefRefPtr<CefFrame> m_frame;
	int					m_id;
	IMPLEMENT_REFCOUNTING(PongHandler);
};

class HelperApp : public CefApp, public CefRenderProcessHandler
{
public:
	CefRefPtr<CefRenderProcessHandler> GetRenderProcessHandler() override { return this; }

	// a process for pages of the net (webui_backend_cef.cpp, g_foreign): the main thread of a page with a video starves
	// under this switch
	void OnBeforeCommandLineProcessing(const CefString&, CefRefPtr<CefCommandLine> cl) override
	{
		if (cl->HasSwitch("webui-foreign"))
			cl->RemoveSwitch("disable-frame-rate-limit");
	}

	void OnContextCreated(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame> frame, CefRefPtr<CefV8Context> context) override
	{
		// the bridge to the game only for the pages of the game: the main frame of https://webui.local/; other content a view may show (an allowed host of an addon) never gets it. The game
		// checks the origin of each message again
		// only under a page of ours: the main frame of webui.local and its frames of any address (a page of a whole site,
		// webui_backend::create_site, and the player of YouTube in a frame are none: their main frame is another one or
		// lives in another process). A script put into every frame of www.youtube.com ended the process ("V8 error:
		// Maybe value is Nothing"); the policy of WebRTC (no UDP past a proxy) holds there without it
		CefRefPtr<CefFrame> top = browser->GetMainFrame();
		if (top && is_webui(top->GetURL().ToString()))
			no_webrtc(context);
		if (!frame->IsMain() || !is_webui(frame->GetURL().ToString()))
			return; // sub-frames get no bridge: a page could script a frame of another path and speak as it
		CefRefPtr<CefV8Handler> handler = new BridgeHandler();
		CefRefPtr<CefV8Value> obj = CefV8Value::CreateObject(nullptr, nullptr);
		obj->SetValue("__send", CefV8Value::CreateFunction("__send", handler), V8_PROPERTY_ATTRIBUTE_READONLY);
		obj->SetValue("__ctl", CefV8Value::CreateFunction("__ctl", handler), V8_PROPERTY_ATTRIBUTE_READONLY);
		context->GetGlobal()->SetValue("webui", obj, V8_PROPERTY_ATTRIBUTE_READONLY);

		CefRefPtr<CefV8Value> ret;
		CefRefPtr<CefV8Exception> exc;
		context->Eval(kShim, "webui://shim.js", 1, ret, exc);
	}

	// no WebRTC in the pages of the addons and their frames: ICE (STUN) would reach any host past the request filter of the game
	static void no_webrtc(CefRefPtr<CefV8Context> context)
	{
		CefRefPtr<CefV8Value> ret;
		CefRefPtr<CefV8Exception> exc;
		context->Eval("for (const n of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel',"
					  " 'RTCSessionDescription', 'RTCIceCandidate'])"
					  " try { Object.defineProperty(globalThis, n, { value: undefined, writable: false, configurable: false }); }"
					  " catch (e) {}", "webui://no_webrtc.js", 1, ret, exc);
	}

	// Lua -> the page (webui.send of Lua): delivered here, in the process that holds the document, and only to the main
	// frame of https://webui.local/ - a page of any other origin that defines window.webui itself gets nothing
	bool OnProcessMessageReceived(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame, CefProcessId,
								  CefRefPtr<CefProcessMessage> message) override
	{
		const bool ping = message->GetName() == "webui.ping"; // does the page still get frames (View::watch of the game)
		if (!ping && message->GetName() != "webui.recv")
			return false;
		if (!frame || !frame->IsMain() || !is_webui(frame->GetURL().ToString()))
			return true;
		if (ping)
		{
			const int id = message->GetArgumentList()->GetInt(0);
			pong(frame, id, 0);
			CefRefPtr<CefV8Context> c = frame->GetV8Context();
			if (!c || !c->Enter())
				return true;
			CefRefPtr<CefV8Value> raf = c->GetGlobal()->GetValue("requestAnimationFrame");
			if (raf && raf->IsFunction())
			{
				CefV8ValueList a;
				a.push_back(CefV8Value::CreateFunction("webuiPong", new PongHandler(frame, id)));
				raf->ExecuteFunction(nullptr, a);
			}
			c->Exit();
			return true;
		}
		CefRefPtr<CefV8Context> context = frame->GetV8Context();
		if (!context || !context->Enter())
			return true;
		CefRefPtr<CefV8Value> global = context->GetGlobal();
		CefRefPtr<CefV8Value> w = global->GetValue("webui");
		CefRefPtr<CefV8Value> json = global->GetValue("JSON");
		CefRefPtr<CefV8Value> recv = (w && w->IsObject()) ? w->GetValue("__recv") : nullptr;
		CefRefPtr<CefV8Value> parse = (json && json->IsObject()) ? json->GetValue("parse") : nullptr;
		if (recv && recv->IsFunction() && parse && parse->IsFunction())
		{
			const double at = epoch_ms();
			const double t0 = qpc_ms();
			const CefString text = message->GetArgumentList()->GetString(0);
			CefV8ValueList a;
			a.push_back(CefV8Value::CreateString(text));
			const double t1 = qpc_ms();
			CefRefPtr<CefV8Value> value = parse->ExecuteFunction(json, a);
			const double t2 = qpc_ms();
			if (value)
			{
				CefRefPtr<CefV8Value> info = CefV8Value::CreateObject(nullptr, nullptr);
				info->SetValue("at", CefV8Value::CreateDouble(at), V8_PROPERTY_ATTRIBUTE_NONE);
				info->SetValue("bytes", CefV8Value::CreateDouble(double(text.ToString().size())),
							   V8_PROPERTY_ATTRIBUTE_NONE);
				info->SetValue("str_ms", CefV8Value::CreateDouble(t1 - t0), V8_PROPERTY_ATTRIBUTE_NONE);
				info->SetValue("parse_ms", CefV8Value::CreateDouble(t2 - t1), V8_PROPERTY_ATTRIBUTE_NONE);
				CefV8ValueList b;
				b.push_back(value);
				b.push_back(info);
				recv->ExecuteFunction(w, b);
			}
		}
		context->Exit();
		return true;
	}

private:
	IMPLEMENT_REFCOUNTING(HelperApp);
};

} // namespace

int APIENTRY wWinMain(HINSTANCE instance, HINSTANCE, LPWSTR, int)
{
	CefMainArgs args(instance);
	CefRefPtr<HelperApp> app(new HelperApp());
	return CefExecuteProcess(args, app, nullptr);
}
