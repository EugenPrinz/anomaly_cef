// [ext:webui] webui_backend on CEF (Chromium Embedded Framework), off-screen.
//
// Built as C++20 without the precompiled header of xrGame (the headers of CEF want C++20; xrGame.vcxproj sets both for
// this file only). libcef.dll is delay-loaded by the exe: webui.cpp loads it from bin\cef\ before init(), so a game
// without that folder runs on, with no web views.
//
// Threads: init/shutdown/create/... come from the main thread of the game. CEF runs its own UI thread
// (multi_threaded_message_loop): OnPaint, OnAcceleratedPaint, the popups, OnBeforeClose and the messages of the pages
// arrive there. The Send*Event and the other methods of CefBrowserHost / CefFrame used here may be called on any thread
// of the browser process (cef_browser.h, cef_frame.h).
//
// Frames: each view has 3 slots. The UI thread of CEF writes a free slot (neither the ready one nor the latched one)
// and makes it the ready one; latch() at the start of a game frame makes the ready one the latched one, and the
// renderer reads only that until the next latch. So nobody waits for a copy of the other: the main thread takes the
// mutex of the view only to swap two indices.
//
// Three ways for the pixels (paint_mode):
// - cpu:    OnPaint gives BGRA in memory (premultiplied alpha). The dirty rects go into the image of the view (straight
//           alpha, as the UI and model shaders of the engine blend), from there into the slot; the renderer uploads the
//           dirty rect of the latched slot (UpdateSubresource on the main thread).
// - shared: as cpu, but the slots are D3D11 textures of a device of our own (made on the adapter of the game's device)
//           shared with the renderer by a keyed mutex: the UI thread uploads, the main thread only copies on the GPU.
// - gpu:    shared_texture_enabled: CEF paints on the GPU and gives a shared texture (OnAcceleratedPaint); a pixel shader
//           on our device copies it into the slot, straight alpha. No pixels cross the CPU.
//
// Frame tags: window.webui.sendFrame(msg) of a page (helper\webui_helper.cpp) paints its sequence number into the 2x2
// CSS pixels in the top left corner (an opaque rgb) and sends the message with that number. Once a view has sent one,
// each frame here reads that pixel (the tag of the frame) and paints the corner over with the pixels next to it.
#ifndef NOMINMAX
#	define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#	define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <d3d11_4.h>
#include <dxgi1_2.h>
#include <dcomp.h>
#include <dwmapi.h>
#include <d3dcompiler.h>
#include <wrl/client.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <thread>
#include <cstring>
#include <deque>
#include <map>
#include <mutex>
#include <set>
#include <vector>

#include "include/cef_app.h"
#include "include/cef_browser.h"
#include "include/cef_client.h"
#include "include/cef_parser.h"
#include "include/cef_request_context.h"
#include "include/cef_request_context_handler.h"
#include "include/cef_scheme.h"
#include "include/cef_stream.h"
#include "include/cef_task.h"
#include "include/cef_values.h"
#include "include/wrapper/cef_stream_resource_handler.h"

#include "webui_backend.h"

#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "dxgi.lib")
#pragma comment(lib, "dwmapi.lib")

using Microsoft::WRL::ComPtr;

namespace webui_backend
{
namespace
{
	const char kHost[] = "webui.local";
	const int kSlots = 3;
	// the versions of the frames, unique for all the views of the run (a view made again starts no old number)
	std::atomic<unsigned> g_version{0};

	std::atomic<bool>	g_ready{false};
	// the thread of CEF: CefInitialize, then it waits for the end, then CefShutdown (the same thread, as CEF wants);
	// the game's thread never waits for the start
	std::thread				g_cef_thread;
	std::atomic<int>		g_start_state{0};	// 0 - not started, 1 - starting, 2 - ready, 3 - failed
	std::string				g_start_error;		// with g_start_state 3 (written before it)
	std::mutex				g_quit_mx;
	std::condition_variable	g_quit_cv;
	bool					g_quit = false;
	std::string		g_init_report;
	// the steps of the start of CEF, ms from webui_backend::start (start_timeline: one line in the log)
	std::mutex		g_tl_mx;
	double			g_tl_base = 0;
	std::string		g_tl;
	std::atomic<bool> g_tl_painted{false};
	std::atomic<bool> g_tl_browser{false};
	double now_ms();
	void timeline(const std::string& step)
	{
		std::lock_guard<std::mutex> lock(g_tl_mx);
		if (!g_tl_base || g_tl.size() > 1500)
			return;
		g_tl += (g_tl.empty() ? "" : ", ") + step + " " + std::to_string(int(now_ms() - g_tl_base));
	}
	int				g_frame_rate = 60;
	std::atomic<bool>	g_game_frames{true};	// the views made from now on paint for the frames of the game
	std::atomic<double>	g_game_tick{0};			// the last begin_frames() of the game (ms)
	const int		kExtRate = 240;				// the limit of CEF itself for them (it delays a picture that comes early): off
	const double	kGameStands = 60;			// no frame of the game this long: the thread of CEF paints the views (ms)
	const double	kHiddenStep = 250;			// a hidden page with something new paints at most this often
	// a page that stood still asks for frames only when its script has changed something: the BeginFrame sent right after
	// the data comes too early and is lost. The thread of CEF sends it again, until a picture comes
	const double	kChaseStep = 2.5;
	const int		kChases = 3;
	std::atomic<bool>	g_chase{false};
	std::wstring	g_content_dir;

	double now_ms()
	{
		static LARGE_INTEGER freq = [] { LARGE_INTEGER f; QueryPerformanceFrequency(&f); return f; }();
		LARGE_INTEGER t;
		QueryPerformanceCounter(&t);
		return double(t.QuadPart) * 1000.0 / double(freq.QuadPart);
	}

	const char kOrigin[] = "https://webui.local/";
	const size_t kMaxMessage = 1u << 20; // the most bytes of a message of a page (a bigger one is dropped)

	// "https://webui.local/..." (any case of the scheme and the host)
	bool is_webui_url(const std::string& url)
	{
		return url.size() >= sizeof(kOrigin) - 1 && _strnicmp(url.c_str(), kOrigin, sizeof(kOrigin) - 1) == 0;
	}

	// the addon of a page of https://webui.local/, from the path as the content handler reads it (decoded, empty and "."
	// segments skipped): addons/<folder>/... -> <folder>, any other page -> "core"; "" - not a page of webui.local or a
	// path with "..": no rights
	std::string addon_of(const std::string& url)
	{
		if (!is_webui_url(url))
			return std::string();
		std::string rest = url.substr(sizeof(kOrigin) - 1);
		const size_t cut = rest.find_first_of("?#");
		if (cut != std::string::npos)
			rest.erase(cut);
		std::string path;
		for (size_t i = 0; i < rest.size(); ++i)
		{
			if (rest[i] == '%' && i + 2 < rest.size() && isxdigit((unsigned char)rest[i + 1]) &&
				isxdigit((unsigned char)rest[i + 2]))
			{
				path += char(std::stoi(rest.substr(i + 1, 2), nullptr, 16));
				i += 2;
			}
			else
				path += rest[i];
		}
		std::vector<std::string> parts;
		size_t at = 0;
		while (at <= path.size())
		{
			size_t e = path.find_first_of("/\\", at);
			if (e == std::string::npos)
				e = path.size();
			std::string part = path.substr(at, e - at);
			for (char& c : part)
				c = char(tolower((unsigned char)c));
			if (part == "..")
				return std::string();
			if (!part.empty() && part != ".")
				parts.push_back(part);
			at = e + 1;
		}
		if (parts.size() >= 2 && parts[0] == "addons")
			return parts[1];
		return parts.size() == 1 && parts[0] == "addons" ? std::string() : std::string("core");
	}

	// the hosts pages may reach (the addons with the network permission; set_allowed_hosts), lower case
	std::mutex					g_hosts_mx;
	std::map<std::string, net_rule>	g_addon_net;	// addon folder -> what it may reach
	std::map<int, std::string>	g_browser_addon;	// browser id -> the addon of its pages (the views' locks)
	// the player of YouTube without its cookies: the only page of another site that opens, in a frame. The processes of
	// the pages have no sandbox of the system yet (no_sandbox), so no other site may run its scripts here
	const char* const			kYoutubeFrame = "https://www.youtube-nocookie.com/embed/";
	// what the player itself loads (no ads, no sign-in: those hosts are not here)
	const char* const			kYoutubeHosts[] = {"youtube-nocookie.com", "youtube.com", "ytimg.com", "googlevideo.com",
												   "ggpht.com", "fonts.gstatic.com", "jnn-pa.googleapis.com"};
	bool						g_devtools = false;		// DevTools may open (-dbg): their requests pass

	std::string host_of_url(const std::string& url)
	{
		CefURLParts parts;
		if (!CefParseURL(url, parts))
			return std::string();
		std::string h = CefString(&parts.host).ToString();
		for (char& c : h)
			c = char(tolower((unsigned char)c));
		return h;
	}

	// the host itself or a name under it
	bool host_is(const std::string& host, const std::string& h)
	{
		return host == h || (host.size() > h.size() && host.compare(host.size() - h.size(), h.size(), h) == 0 &&
							 host[host.size() - h.size() - 1] == '.');
	}

	// a host the views of this addon may ask for (its own list only, while the player allows it). The page itself gets to
	// the hosts of the player of YouTube by no way: they are not in its connect-src (csp_for)
	bool host_allowed(const std::string& host, const std::string& addon)
	{
		std::lock_guard<std::mutex> lock(g_hosts_mx);
		auto it = g_addon_net.find(addon);
		if (addon.empty() || it == g_addon_net.end() || !it->second.on)
			return false;
		for (const std::string& h : it->second.hosts)
			if (host_is(host, h))
				return true;
		if (it->second.youtube)
			for (const char* h : kYoutubeHosts)
				if (host_is(host, h))
					return true;
		return false;
	}

	// a page of another site in a frame of this addon: the player of YouTube only
	bool frame_allowed(const std::string& url, const std::string& addon)
	{
		std::lock_guard<std::mutex> lock(g_hosts_mx);
		auto it = g_addon_net.find(addon);
		return !addon.empty() && it != g_addon_net.end() && it->second.on && it->second.youtube &&
			   url.compare(0, strlen(kYoutubeFrame), kYoutubeFrame) == 0;
	}

	// --- the whole sites (create_site). pages - the hosts a window may stand on, exactly these: no sign-in
	// (accounts.google.com), nothing with pages of anybody (sites.google.com, docs.google.com). hosts - what those pages
	// load (a host or a name under it); the ads and the trackers of others are not here
	struct site_def
	{
		const char*					id;
		const char*					home;
		const char*					search;
		std::vector<const char*>	pages, hosts;
	};
	// a page of the net is open (a site, a page of an addon with the player of YouTube in a frame): the page processes that
	// start now go without disable-frame-rate-limit. With it the main thread of a page that plays a video gets no frame
	// any more after some seconds (requestAnimationFrame stops, clicks do nothing, the video itself goes on); without it
	// the first picture of our own pages after a pause takes 25 ms, not 11 - so they keep it
	std::atomic<bool>			g_foreign{false};

	const site_def kSites[] = {
		{"youtube", "https://www.youtube.com/", "https://www.youtube.com/results?search_query=",
		 {"www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be", "consent.youtube.com"},
		 {"youtube.com", "youtu.be", "youtube-nocookie.com", "ytimg.com", "googlevideo.com", "ggpht.com",
		  "googleusercontent.com", "gstatic.com", "fonts.googleapis.com", "jnn-pa.googleapis.com",
		  "youtubei.googleapis.com", "www.google.com"}},
		{"google", "https://www.google.com/", "https://www.google.com/search?q=",
		 {"www.google.com", "google.com", "consent.google.com"},
		 {"google.com", "gstatic.com", "googleusercontent.com", "fonts.googleapis.com", "ggpht.com", "ytimg.com"}},
	};
	std::map<int, std::string>	g_browser_site;	// browser id of a site view -> its addon (g_hosts_mx)

	const site_def* find_site(const std::string& id)
	{
		for (const site_def& s : kSites)
			if (id == s.id)
				return &s;
		return nullptr;
	}

	bool is_https(const std::string& url) { return !_strnicmp(url.c_str(), "https://", 8); }

	// page: the window may stand on it; else: a page of the allowed sites may load it
	bool site_allowed(const std::string& url, const std::string& addon, bool page)
	{
		const std::string host = is_https(url) ? host_of_url(url) : std::string();
		if (host.empty() || addon.empty())
			return false;
		std::lock_guard<std::mutex> lock(g_hosts_mx);
		auto it = g_addon_net.find(addon);
		if (it == g_addon_net.end() || !it->second.on)
			return false;
		for (const std::string& id : it->second.sites)
			if (const site_def* s = find_site(id))
				for (const char* h : page ? s->pages : s->hosts)
					if (page ? host == h : host_is(host, h))
						return true;
		return false;
	}

	std::string addon_of_site(CefRefPtr<CefBrowser> browser)
	{
		if (!browser)
			return std::string();
		std::lock_guard<std::mutex> lock(g_hosts_mx);
		auto it = g_browser_site.find(browser->GetIdentifier());
		return it == g_browser_site.end() ? std::string() : it->second;
	}

	std::string site_url(const site_def& s, const std::string& query)
	{
		if (query.empty())
			return s.home;
		if (!strcmp(s.id, "youtube") && query.size() == 13 && !query.compare(0, 2, "v=") &&
			std::all_of(query.begin() + 2, query.end(), [](unsigned char c) { return c < 128 && (isalnum(c) || c == '-' || c == '_'); }))
			return std::string(s.home) + "watch?" + query;
		CefString q;
		q.FromString(query);
		return s.search + CefURIEncode(q, true).ToString();
	}

	std::string addon_of_browser(CefRefPtr<CefBrowser> browser)
	{
		if (!browser)
			return std::string();
		std::lock_guard<std::mutex> lock(g_hosts_mx);
		auto it = g_browser_addon.find(browser->GetIdentifier());
		return it == g_browser_addon.end() ? std::string() : it->second;
	}

	// the events for poll()
	std::mutex			g_events_mx;
	std::deque<event>	g_events;
	size_t				g_events_bytes = 0;

	void push_event(const std::string& view, event_kind kind, std::string data, unsigned seq = 0,
					std::string url = std::string())
	{
		if (kind == ev_console && data.size() > 4096)
		{
			data.resize(4096);
			data += "...";
		}
		std::lock_guard<std::mutex> lock(g_events_mx);
		g_events_bytes += data.size() + url.size();
		FILETIME ft;
		GetSystemTimePreciseAsFileTime(&ft); // epoch ms, as a page's performance.timeOrigin + performance.now()
		const double at = double((ULONGLONG(ft.dwHighDateTime) << 32 | ft.dwLowDateTime) - 116444736000000000ULL) / 10000.0;
		g_events.push_back(event{view, kind, std::move(data), seq, std::move(url), at});
		// nobody polls, or a page floods: drop the oldest (at most 4096 events, 16 MB)
		while (g_events.size() > 1 && (g_events.size() > 4096 || g_events_bytes > (16u << 20)))
		{
			g_events_bytes -= g_events.front().data.size() + g_events.front().url.size();
			g_events.pop_front();
		}
	}

	// browsers created and not closed yet (shutdown waits for 0)
	std::mutex				g_open_mx;
	std::condition_variable	g_open_cv;
	int						g_open = 0;

	void browser_gone()
	{
		{
			std::lock_guard<std::mutex> lock(g_open_mx);
			--g_open;
		}
		g_open_cv.notify_all();
	}

	int cef_modifiers(int mods)
	{
		int r = 0;
		if (mods & mod_shift)	r |= EVENTFLAG_SHIFT_DOWN;
		if (mods & mod_ctrl)	r |= EVENTFLAG_CONTROL_DOWN;
		if (mods & mod_alt)		r |= EVENTFLAG_ALT_DOWN;
		if (mods & mod_left)	r |= EVENTFLAG_LEFT_MOUSE_BUTTON;
		if (mods & mod_right)	r |= EVENTFLAG_RIGHT_MOUSE_BUTTON;
		if (mods & mod_middle)	r |= EVENTFLAG_MIDDLE_MOUSE_BUTTON;
		return r;
	}

	// 255/a in 16.16, for the alphas 1..254 (no division per pixel)
	struct unpremultiply_table
	{
		uint32_t recip[256];
		unpremultiply_table()
		{
			recip[0] = 0;
			for (unsigned a = 1; a < 256; ++a)
				recip[a] = (255u * 65536u + a / 2) / a;
		}
	};
	const unpremultiply_table g_unpremul;

	// n pixels, premultiplied -> straight alpha
	void copy_unpremultiply(uint8_t* to, const uint8_t* from, int n)
	{
		const uint32_t* src = reinterpret_cast<const uint32_t*>(from);
		uint32_t* dst = reinterpret_cast<uint32_t*>(to);
		for (int i = 0; i < n; ++i)
		{
			const uint32_t p = src[i];
			const uint32_t a = p >> 24;
			if (a == 255 || a == 0)
			{
				dst[i] = p;
				continue;
			}
			const uint32_t r = g_unpremul.recip[a];
			const uint32_t b = std::min(255u, ((p & 0xFF) * r + 32768) >> 16);
			const uint32_t g = std::min(255u, (((p >> 8) & 0xFF) * r + 32768) >> 16);
			const uint32_t c = std::min(255u, (((p >> 16) & 0xFF) * r + 32768) >> 16);
			dst[i] = (a << 24) | (c << 16) | (g << 8) | b;
		}
	}

	CefRect union_rect(const CefRect& a, const CefRect& b)
	{
		if (a.IsEmpty())
			return b;
		if (b.IsEmpty())
			return a;
		const int x0 = std::min(a.x, b.x), y0 = std::min(a.y, b.y);
		const int x1 = std::max(a.x + a.width, b.x + b.width), y1 = std::max(a.y + a.height, b.y + b.height);
		return CefRect(x0, y0, x1 - x0, y1 - y0);
	}

	CefRect clip_rect(const CefRect& r, int w, int h)
	{
		const int x0 = std::clamp(r.x, 0, w), y0 = std::clamp(r.y, 0, h);
		const int x1 = std::clamp(r.x + r.width, 0, w), y1 = std::clamp(r.y + r.height, 0, h);
		return (x1 > x0 && y1 > y0) ? CefRect(x0, y0, x1 - x0, y1 - y0) : CefRect();
	}

	// --- the D3D11 device of the UI thread of CEF (shared / gpu)
	const char kComposeHlsl[] = R"HLSL(
Texture2D<float4> src : register(t0);
cbuffer params : register(b0) { int2 offset; int marker; int pad; };
float4 vs(uint id : SV_VertexID) : SV_Position
{
	float2 uv = float2((id << 1) & 2, id & 2);
	return float4(uv * float2(2, -2) + float2(-1, 1), 0, 1);
}
float4 ps(float4 pos : SV_Position) : SV_Target
{
	int2 p = int2(pos.xy);
	if (p.x < marker && p.y < marker)
		p.x += marker; // the frame tag of the page: the pixels next to it instead
	float4 c = src.Load(int3(p - offset, 0));
	return c.a > 0 ? float4(saturate(c.rgb / c.a), c.a) : float4(0, 0, 0, 0);
}
)HLSL";

	struct compose_params
	{
		int offset_x, offset_y, marker, pad;
	};

	struct gpu_device
	{
		ComPtr<ID3D11Device>		dev;
		ComPtr<ID3D11Device1>		dev1;
		ComPtr<ID3D11DeviceContext>	ctx;
		ComPtr<ID3D11VertexShader>	vs;
		ComPtr<ID3D11PixelShader>	ps;
		ComPtr<ID3D11Buffer>		cb;
		ComPtr<ID3D11Texture2D>		staging;	// 1x1, the frame tag of a gpu frame
		bool						compose = false;	// the shaders are there: paint_gpu works
		bool						plain = false;		// the shared textures have no keyed mutex (config::plain_shared)
		ComPtr<ID3D11Query>			done;				// plain: the GPU has drawn the frame
		std::mutex					mx;			// the context (the UI thread of CEF only, but to be sure)
	};
	gpu_device g_gpu;
	bool g_has_device = false;

	// the layer over the window of the game (screen_open). All of it under g_gpu.mx
	struct screen_layer
	{
		ComPtr<IDCompositionDevice>	dev;
		ComPtr<IDCompositionTarget>	target;		// of hwnd, kept: a window has one of them
		ComPtr<IDCompositionVisual>	visual;
		ComPtr<IDXGISwapChain1>		chain;
		HWND						hwnd = nullptr;
		const void*					owner = nullptr;	// the view, nullptr - closed
		int							w = 0, h = 0;
		double						last = 0;
		screen_info					info;

		bool open(HWND wnd, const void* view)
		{
			if (!g_gpu.dev)
				return false;
			if (!dev)
			{
				typedef HRESULT(WINAPI * create_t)(IDXGIDevice*, REFIID, void**);
				const HMODULE m = LoadLibraryW(L"dcomp.dll"); // Windows 8+
				const auto create = m ? reinterpret_cast<create_t>(GetProcAddress(m, "DCompositionCreateDevice")) : nullptr;
				ComPtr<IDXGIDevice> dx;
				if (!create || FAILED(g_gpu.dev.As(&dx)) || FAILED(create(dx.Get(), IID_PPV_ARGS(&dev))))
				{
					dev.Reset();
					return false;
				}
			}
			if (!target || hwnd != wnd)
			{
				target.Reset();
				visual.Reset();
				if (FAILED(dev->CreateTargetForHwnd(wnd, TRUE, &target)) || FAILED(dev->CreateVisual(&visual)))
				{
					target.Reset();
					return false;
				}
				hwnd = wnd;
			}
			owner = view;
			last = 0;
			info = screen_info();
			return true;
		}
		bool make_chain(int width, int height)
		{
			chain.Reset();
			ComPtr<IDXGIDevice> dx;
			ComPtr<IDXGIAdapter> adapter;
			ComPtr<IDXGIFactory2> factory;
			if (FAILED(g_gpu.dev.As(&dx)) || FAILED(dx->GetAdapter(&adapter)) || FAILED(adapter->GetParent(IID_PPV_ARGS(&factory))))
				return false;
			DXGI_SWAP_CHAIN_DESC1 d = {};
			d.Width = UINT(width);
			d.Height = UINT(height);
			d.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
			d.SampleDesc.Count = 1;
			d.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
			d.BufferCount = 2;
			d.Scaling = DXGI_SCALING_STRETCH;
			d.SwapEffect = DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL;
			d.AlphaMode = DXGI_ALPHA_MODE_PREMULTIPLIED; // as CEF paints
			if (FAILED(factory->CreateSwapChainForComposition(g_gpu.dev.Get(), &d, nullptr, &chain)))
				return false;
			w = width;
			h = height;
			RECT r = {};
			GetClientRect(hwnd, &r);
			D2D_MATRIX_3X2_F m = {};
			m._11 = r.right > 0 ? float(r.right) / float(w) : 1.f;
			m._22 = r.bottom > 0 ? float(r.bottom) / float(h) : 1.f;
			visual->SetTransform(m);
			return SUCCEEDED(visual->SetContent(chain.Get()));
		}
		void show(ID3D11Texture2D* picture, int width, int height, double t)
		{
			if (!owner || !picture || ((!chain || w != width || h != height) && !make_chain(width, height)))
				return;
			ComPtr<ID3D11Texture2D> back;
			if (FAILED(chain->GetBuffer(0, IID_PPV_ARGS(&back))))
				return;
			g_gpu.ctx->CopyResource(back.Get(), picture);
			back.Reset();
			if (FAILED(chain->Present(0, 0)))
			{
				close(); // a lost device: the game shows the loading screen itself
				return;
			}
			if (!info.shown)
			{
				target->SetRoot(visual.Get());
				dev->Commit();
				info.shown = true;
			}
			if (last)
			{
				info.gap_max = std::max(info.gap_max, t - last);
				info.late += t - last > 50.0;
			}
			last = t;
			++info.frames;
		}
		void close()
		{
			owner = nullptr;
			info.shown = false;
			if (target)
			{
				target->SetRoot(nullptr);
				visual->SetContent(nullptr);
				dev->Commit();
			}
			chain.Reset();
		}
	};
	screen_layer g_screen;
	// its clock: a frame of the page for each frame of the display
	std::thread			g_screen_clock;
	std::atomic<bool>	g_screen_on{false};
	std::string g_gpu_error;
	std::string	g_adapter_luid;					// "high,low" of the adapter of the game, for the GPU process of CEF
	std::atomic<int>	g_open_failed{0};		// textures of CEF that did not open on the device of the game's adapter
	std::atomic<bool>	g_opened{false};		// one did
	std::atomic<bool>	g_gpu_lost{false};		// so CEF paints on another video card: the pages go by the CPU
	constexpr int		kOpenFailedMax = 3;

	bool create_device(const config& cfg)
	{
		ComPtr<IDXGIFactory1> factory;
		if (FAILED(CreateDXGIFactory1(IID_PPV_ARGS(&factory))))
		{
			g_gpu_error = "no DXGI factory";
			return false;
		}
		ComPtr<IDXGIAdapter1> adapter;
		for (UINT i = 0;; ++i)
		{
			ComPtr<IDXGIAdapter1> a;
			if (FAILED(factory->EnumAdapters1(i, &a)) || i > 64) // any failure ends it (not only NOT_FOUND)
				break;
			DXGI_ADAPTER_DESC1 d;
			if (SUCCEEDED(a->GetDesc1(&d)) && d.AdapterLuid.LowPart == cfg.adapter_low &&
				d.AdapterLuid.HighPart == cfg.adapter_high)
			{
				adapter = a;
				break;
			}
		}
		if (!adapter)
		{
			g_gpu_error = "the adapter of the game is not found";
			return false;
		}
		const D3D_FEATURE_LEVEL levels[] = {D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1};
		HRESULT hr = D3D11CreateDevice(adapter.Get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
									   levels, UINT(std::size(levels)), D3D11_SDK_VERSION, &g_gpu.dev, nullptr,
									   &g_gpu.ctx);
		if (FAILED(hr))
		{
			g_gpu_error = "D3D11CreateDevice failed";
			return false;
		}
		ComPtr<ID3D11Multithread> mt;
		if (SUCCEEDED(g_gpu.ctx.As(&mt)))
			mt->SetMultithreadProtected(TRUE);
		g_gpu.dev.As(&g_gpu.dev1);

		D3D11_TEXTURE2D_DESC sd = {};
		sd.Width = sd.Height = 1;
		sd.MipLevels = sd.ArraySize = 1;
		sd.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
		sd.SampleDesc.Count = 1;
		sd.Usage = D3D11_USAGE_STAGING;
		sd.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
		g_gpu.dev->CreateTexture2D(&sd, nullptr, &g_gpu.staging);

		g_gpu.plain = cfg.plain_shared;
		if (g_gpu.plain)
		{
			const D3D11_QUERY_DESC qd = {D3D11_QUERY_EVENT, 0};
			g_gpu.dev->CreateQuery(&qd, &g_gpu.done);
		}
		// a page in a texture the renderer can't open would be invisible: tried before the first page
		if (cfg.can_open)
		{
			sd.Width = sd.Height = 16;
			sd.Usage = D3D11_USAGE_DEFAULT;
			sd.CPUAccessFlags = 0;
			sd.BindFlags = D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET;
			sd.MiscFlags = g_gpu.plain ? D3D11_RESOURCE_MISC_SHARED : D3D11_RESOURCE_MISC_SHARED_KEYEDMUTEX;
			ComPtr<ID3D11Texture2D> probe;
			ComPtr<IDXGIResource> res;
			HANDLE handle = nullptr;
			if (FAILED(g_gpu.dev->CreateTexture2D(&sd, nullptr, &probe)) || FAILED(probe.As(&res)) ||
				FAILED(res->GetSharedHandle(&handle)) || !cfg.can_open(handle))
			{
				g_gpu_error = "the renderer can't open a texture of the browser";
				return false;
			}
		}

		// the compose shaders (gpu): d3dcompiler_47 is a part of Windows 10+
		if (HMODULE dc = LoadLibraryW(L"d3dcompiler_47.dll"))
		{
			auto compile = reinterpret_cast<pD3DCompile>(GetProcAddress(dc, "D3DCompile"));
			ComPtr<ID3DBlob> vsb, psb, err;
			if (compile &&
				SUCCEEDED(compile(kComposeHlsl, sizeof(kComposeHlsl) - 1, "webui_compose", nullptr, nullptr, "vs",
								  "vs_4_0", D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &vsb, &err)) &&
				SUCCEEDED(compile(kComposeHlsl, sizeof(kComposeHlsl) - 1, "webui_compose", nullptr, nullptr, "ps",
								  "ps_4_0", D3DCOMPILE_OPTIMIZATION_LEVEL3, 0, &psb, &err)) &&
				SUCCEEDED(g_gpu.dev->CreateVertexShader(vsb->GetBufferPointer(), vsb->GetBufferSize(), nullptr,
														&g_gpu.vs)) &&
				SUCCEEDED(g_gpu.dev->CreatePixelShader(psb->GetBufferPointer(), psb->GetBufferSize(), nullptr,
													   &g_gpu.ps)))
			{
				D3D11_BUFFER_DESC bd = {};
				bd.ByteWidth = sizeof(compose_params);
				bd.Usage = D3D11_USAGE_DEFAULT;
				bd.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
				g_gpu.compose = g_gpu.dev1 && SUCCEEDED(g_gpu.dev->CreateBuffer(&bd, nullptr, &g_gpu.cb));
			}
			if (!g_gpu.compose)
				g_gpu_error = "the compose shaders did not compile";
		}
		else
			g_gpu_error = "no d3dcompiler_47.dll";
		return true;
	}

	// a slot of a view: the pixels of one frame
	struct slot
	{
		int								w = 0, h = 0;
		std::vector<uint8_t>			px;			// cpu
		ComPtr<ID3D11Texture2D>			tex;		// shared / gpu
		ComPtr<IDXGIKeyedMutex>			km;
		ComPtr<ID3D11RenderTargetView>	rtv;
		HANDLE							handle = nullptr;
		std::vector<CefRect>			stale;		// where it is behind the image of the view (cpu sources)
		bool							whole = true;	// all of it is stale
		unsigned						version = 0;
		unsigned						seq = 0;
		double							published_ms = 0;	// when it became the ready one
		bool							hold = false;		// the page asked this frame to wait for its message
	};

	// one browser, off-screen
	class View : public CefClient,
				 public CefRenderHandler,
				 public CefLifeSpanHandler,
				 public CefLoadHandler,
				 public CefDisplayHandler,
				 public CefContextMenuHandler,
				 public CefJSDialogHandler,
				 public CefRequestHandler,
				 public CefDownloadHandler,
				 public CefDialogHandler
	{
	public:
		std::string	m_site_addon;	// not empty: a view of a site (create_site), of this addon; fixed before the browser is made
		std::atomic<bool> m_fullscreen{false};
		bool is_site() const { return !m_site_addon.empty(); }

		// the window of the game around the site: its address, title and buttons (the UI thread of CEF)
		std::string	m_site_url, m_site_title;
		bool		m_site_loading = true, m_site_back = false, m_site_forward = false;
		void push_site(const std::string& blocked = std::string())
		{
			CefRefPtr<CefDictionaryValue> d = CefDictionaryValue::Create();
			d->SetString("type", "webui.site");
			if (!blocked.empty())
				d->SetString("blocked", blocked.substr(0, 500));
			else
			{
				d->SetString("url", m_site_url.substr(0, 500));
				d->SetString("title", m_site_title.substr(0, 300));
				d->SetBool("loading", m_site_loading);
				d->SetBool("back", m_site_back);
				d->SetBool("forward", m_site_forward);
			}
			CefRefPtr<CefValue> v = CefValue::Create();
			v->SetDictionary(d);
			push_event(m_name, ev_site, CefWriteJSON(v, JSON_WRITER_DEFAULT).ToString());
		}

		// the frames of a site view: true - cancelled
		bool site_browse(CefRefPtr<CefFrame> frame, const std::string& url)
		{
			if (url.compare(0, 6, "about:") == 0)
				return false;
			const bool main = !frame || frame->IsMain();
			if (site_allowed(url, m_site_addon, main))
				return false;
			if (main)
				push_site(url);
			return true;
		}

		// --- CefDialogHandler: no file windows (a page may not ask for the files of the player)
		CefRefPtr<CefDialogHandler>	GetDialogHandler() override { return this; }
		bool OnFileDialog(CefRefPtr<CefBrowser>, FileDialogMode, const CefString&, const CefString&,
						  const std::vector<CefString>&, const std::vector<CefString>&, const std::vector<CefString>&,
						  CefRefPtr<CefFileDialogCallback> callback) override
		{
			callback->Cancel();
			return true;
		}

		void OnFullscreenModeChange(CefRefPtr<CefBrowser>, bool on) override { m_fullscreen = on; }
		void OnTitleChange(CefRefPtr<CefBrowser>, const CefString& title) override
		{
			if (!is_site())
				return;
			m_site_title = title.ToString();
			push_site();
		}
		void OnAddressChange(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame, const CefString& url) override
		{
			if (!is_site() || !frame->IsMain())
				return;
			m_site_url = url.ToString();
			push_site();
		}
		void OnLoadingStateChange(CefRefPtr<CefBrowser> browser, bool loading, bool back, bool forward) override
		{
			if (!is_site())
				return;
			if (!loading) // the page it went to is on the screen, whatever painted last
			{
				browser->GetHost()->Invalidate(PET_VIEW);
				dirty();
			}
			m_site_loading = loading, m_site_back = back, m_site_forward = forward;
			push_site();
		}

		View(const std::string& name, int w, int h, float scale, paint_mode mode) : m_name(name), m_mode(mode),
			m_w(std::max(1, w)), m_h(std::max(1, h)), m_scale(scale > 0.01f ? scale : 1.f)
		{
		}

		paint_mode mode() const { return m_mode; }

		// --- the frames made for the game (external BeginFrame), any thread
		bool				m_ext = false;			// fixed when the browser is made
		std::atomic<bool>	m_screen{false};		// on the layer over the window: g_screen_clock asks for its frames
		// what it painted last, on the layer
		void show_last()
		{
			std::lock_guard<std::mutex> lock(g_gpu.mx);
			if (g_screen.owner == this)
				g_screen.show(m_vtex.Get(), m_vw, m_vh, now_ms());
		}
		std::atomic<double>	m_begin_at{0.0};
		std::atomic<int>	m_dirty{3};				// frames wanted at once: data, an input, a show came
		std::atomic<double>	m_painted_at{0.0}, m_chase_at{0.0};
		std::atomic<int>	m_chases{0};
		void dirty(int frames = 3)
		{
			if (m_ext && m_dirty.load() < frames)
				m_dirty = frames; // a few: what the page does about it may take a frame or two more
		}
		bool due(double t, bool stands) const
		{
			const double since = t - m_begin_at.load();
			const bool now = m_dirty.load() > 0;
			if (m_hidden.load())
				return now && since >= kHiddenStep; // its picture stays fresh: shown at once
			const int asked = m_fps.load();
			if (now && !asked)
				return since >= (m_mode == paint_gpu ? 2.0 : 10.0); // a frame painted on the CPU costs it 2-3 ms: one for each of the game
			const double step = 1000.0 / (asked ? asked : g_frame_rate);
			return since >= step - (stands ? 1.0 : std::min(4.0, step * .25)); // the frames of the game are not even
		}
		void begin(double t)
		{
			CefRefPtr<CefBrowserHost> h = host();
			if (!h)
				return;
			m_begin_at = t;
			if (m_dirty.load() > 0)
			{
				--m_dirty;
				m_chase_at = t;
				m_chases = kChases;
				g_chase = true;
			}
			h->SendExternalBeginFrame();
		}
		// the thread of CEF -> more to do
		bool chase(double t)
		{
			if (m_chases.load() <= 0)
				return false;
			if (m_painted_at.load() >= m_begin_at.load())
			{
				m_chases = 0;
				return false;
			}
			if (t - m_chase_at.load() >= (m_mode == paint_gpu ? kChaseStep : 8.0) - .3) // (a frame on the CPU takes longer to come)
			{
				m_chase_at = t;
				--m_chases;
				if (CefRefPtr<CefBrowserHost> h = host())
					h->SendExternalBeginFrame();
			}
			return m_chases.load() > 0;
		}

		// --- for the main thread
		CefRefPtr<CefBrowser> browser()
		{
			std::lock_guard<std::mutex> lock(m_mx);
			return m_browser;
		}
		CefRefPtr<CefBrowserHost> host()
		{
			CefRefPtr<CefBrowser> b = browser();
			return b ? b->GetHost() : nullptr;
		}
		void close()
		{
			CefRefPtr<CefBrowser> b;
			{
				std::lock_guard<std::mutex> lock(m_mx);
				m_closing = true;
				b = m_browser;
			}
			if (b)
			{
				b->GetHost()->CloseDevTools();
				b->GetHost()->CloseBrowser(true);
			}
		}
		// true - the scale changed
		bool set_size(int w, int h, float scale)
		{
			std::lock_guard<std::mutex> lock(m_mx);
			const bool scale_changed = (scale != m_scale);
			m_w = std::max(1, w);
			m_h = std::max(1, h);
			m_scale = scale > 0.01f ? scale : 1.f;
			return scale_changed;
		}

		bool latch(unsigned delivered_seq, bool hold)
		{
			std::lock_guard<std::mutex> lock(m_mx);
			if (m_ready < 0)
				return false;
			const slot& r = m_slots[m_ready];
			// the frame shows a tag whose message is not with Lua yet: the old frame one more game frame (a lost
			// message must not stop the view: not more than 30 times in a row)
			// held only for a view whose Lua draws for its frames (webui.frame_sync), and at most 2 game frames: a page
			// without 3D never waits, a late message costs at most 2 frames
			if (hold && r.hold && r.seq && r.seq > delivered_seq && r.seq > m_gave_up)
			{
				if (m_held < 2)
				{
					++m_held;
					++m_stats.held;
					return false;
				}
				m_gave_up = r.seq; // its message never came: this tag and the older ones are not held again
			}
			m_held = 0;
			const double waited = now_ms() - m_slots[m_ready].published_ms;
			m_stats.latch_ms += waited;
			m_stats.latch_ms_max = std::max(m_stats.latch_ms_max, waited);
			if (m_stats.latch_samples.size() < 4096)
				m_stats.latch_samples.push_back(float(waited));
			m_latched = m_ready;
			m_ready = -1;
			m_take_dirty = union_rect(m_take_dirty, m_ready_dirty);
			m_ready_dirty = CefRect();
			++m_stats.latched;
			return true;
		}

		bool frame(frame_info& f)
		{
			std::lock_guard<std::mutex> lock(m_mx);
			if (m_latched < 0)
				return false;
			const slot& s = m_slots[m_latched];
			f.w = unsigned(s.w);
			f.h = unsigned(s.h);
			f.version = s.version;
			f.seq = s.seq;
			f.painted_ms = s.published_ms;
			f.bits = s.px.empty() ? nullptr : s.px.data();
			f.shared = s.handle;
			const CefRect d = clip_rect(m_take_dirty, s.w, s.h);
			f.dirty_x = unsigned(d.x);
			f.dirty_y = unsigned(d.y);
			f.dirty_w = unsigned(d.width);
			f.dirty_h = unsigned(d.height);
			return f.w && f.h && (f.bits || f.shared);
		}

		void taken(unsigned version, unsigned us)
		{
			std::lock_guard<std::mutex> lock(m_mx);
			if (m_latched >= 0 && m_slots[m_latched].version == version)
				m_take_dirty = CefRect();
			const double ms = us / 1000.0;
			++m_main_frames;
			m_main_ms += ms;
			m_main_ms_max = std::max(m_main_ms_max, ms);
		}

		void main_stats(unsigned& frames, double& ms, double& ms_max, bool reset)
		{
			std::lock_guard<std::mutex> lock(m_mx);
			frames = m_main_frames;
			ms = m_main_ms;
			ms_max = m_main_ms_max;
			if (reset)
			{
				m_main_frames = 0;
				m_main_ms = m_main_ms_max = 0;
			}
		}

		void stats(view_stats& s, bool reset)
		{
			std::lock_guard<std::mutex> lock(m_mx);
			s = m_stats;
			if (reset)
				m_stats = view_stats();
		}

		// --- CefClient
		CefRefPtr<CefRenderHandler>			GetRenderHandler() override { return this; }
		CefRefPtr<CefLifeSpanHandler>		GetLifeSpanHandler() override { return this; }
		CefRefPtr<CefLoadHandler>			GetLoadHandler() override { return this; }
		CefRefPtr<CefDisplayHandler>		GetDisplayHandler() override { return this; }
		CefRefPtr<CefContextMenuHandler>	GetContextMenuHandler() override { return this; }
		CefRefPtr<CefJSDialogHandler>		GetJSDialogHandler() override { return this; }
		CefRefPtr<CefRequestHandler>		GetRequestHandler() override { return this; }
		CefRefPtr<CefDownloadHandler>		GetDownloadHandler() override { return this; }

		// --- CefRequestHandler: the frames stay on https://webui.local/ (but the player of YouTube in a frame of an addon
		// the player allowed it to: it never gets window.webui, the helper gives that to webui.local frames only)
		bool OnBeforeBrowse(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame, CefRefPtr<CefRequest> request, bool,
							bool) override
		{
			const std::string url = request->GetURL().ToString();
			if (is_site())
				return site_browse(frame, url);
			if (is_webui_url(url))
			{
				// a view stays with the addon it was opened for: a page can not take its view to a page of another
				// addon or of the game (which would run with other rights); the engine's own navigations may
				if (frame && !frame->IsMain() && !m_addon_lock.empty() && addon_of(url) != m_addon_lock)
				{
					push_event(m_name, ev_console, "webui: a frame of another addon blocked: " + url);
					return true;
				}
				if (frame && frame->IsMain())
				{
					const std::string target = addon_of(url);
					if (m_engine_nav.exchange(false) || m_addon_lock.empty())
						m_addon_lock = target.empty() ? "?" : target;
					else if (target != m_addon_lock)
					{
						push_event(m_name, ev_console, "webui: navigation blocked: a page of [" + m_addon_lock +
															   "] may not open a page of [" + target + "]: " + url);
						return true;
					}
				}
				return false;
			}
			if (url == "about:blank")
				return false;
			if (frame && !frame->IsMain() && frame_allowed(url, m_addon_lock))
				return false;
			push_event(m_name, ev_console, "webui: navigation blocked: " + url);
			return true; // cancel
		}

		void OnRenderProcessTerminated(CefRefPtr<CefBrowser>, TerminationStatus status, int error_code,
									   const CefString& error) override
		{
			push_event(m_name, ev_crashed, "status " + std::to_string(int(status)) + ", code " +
											   std::to_string(error_code) + ": " + error.ToString());
		}

		// --- CefDownloadHandler: no downloads
		bool CanDownload(CefRefPtr<CefBrowser>, const CefString& url, const CefString&) override
		{
			push_event(m_name, ev_console, "webui: download blocked: " + url.ToString());
			return false;
		}
		bool OnBeforeDownload(CefRefPtr<CefBrowser>, CefRefPtr<CefDownloadItem>, const CefString&,
							  CefRefPtr<CefBeforeDownloadCallback>) override
		{
			return true; // handled: the callback is never called, nothing is saved
		}

		// the UI thread of CEF
		bool OnProcessMessageReceived(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame, CefProcessId,
									  CefRefPtr<CefProcessMessage> message) override
		{
			const std::string name = message->GetName().ToString();
			if (name == "webui.pong")
			{
				CefRefPtr<CefListValue> a = message->GetArgumentList();
				if (a->GetSize() == 2 && a->GetInt(0) == m_ping.load())
				{
					double none = 0.0;
					if (a->GetInt(1) == 0)
						m_ping_heard.compare_exchange_strong(none, now_ms());
					else
						m_ping_framed = true;
				}
				return true;
			}
			if (name != "webui.send" && name != "webui.ctl")
				return false;
			// only the main frame of a page of https://webui.local/ speaks to the game (the helper gives the bridge to it
			// only; this is the second check, in the process that trusts nobody). The URL is the one the document loaded
			// with: history.pushState can change GetURL() without a new document
			if (!frame || !frame->IsMain())
			{
				push_event(m_name, ev_console, "webui: a message of a sub-frame dropped (the bridge is for the main frame)");
				return true;
			}
			const std::string url = m_doc_url;
			if (!is_webui_url(url))
			{
				push_event(m_name, ev_console, "webui: a message of a page not from https://webui.local/ dropped: " + url);
				return true;
			}
			CefRefPtr<CefListValue> args = message->GetArgumentList();
			if (args->GetSize() < 1 || args->GetType(0) != VTYPE_STRING)
				return true;
			if (name == "webui.ctl")
			{
				push_event(m_name, ev_control, args->GetString(0).ToString());
				return true;
			}
			unsigned seq = 0;
			if (args->GetSize() > 1 && args->GetType(1) == VTYPE_INT)
				seq = unsigned(std::max(0, args->GetInt(1)));
			std::string data = args->GetString(0).ToString();
			if (data.size() > kMaxMessage)
			{
				push_event(m_name, ev_console, "webui: a message of " + std::to_string(data.size()) +
												   " bytes dropped (at most " + std::to_string(kMaxMessage) + ")");
				return true;
			}
			if (seq)
				m_sync = true; // from now on the frames carry the tag
			push_event(m_name, ev_message, std::move(data), seq, url);
			return true;
		}

		// --- CefRenderHandler
		// an editable element of the page has the focus (CEF asks for a keyboard) or not
		void OnVirtualKeyboardRequested(CefRefPtr<CefBrowser>, TextInputMode mode) override
		{
			m_text_input = mode != CEF_TEXT_INPUT_MODE_NONE;
		}
		std::atomic<bool> m_text_input{false};

		void GetViewRect(CefRefPtr<CefBrowser>, CefRect& rect) override
		{
			std::lock_guard<std::mutex> lock(m_mx);
			rect = CefRect(0, 0, css_w(), css_h());
		}

		bool GetScreenInfo(CefRefPtr<CefBrowser>, CefScreenInfo& info) override
		{
			std::lock_guard<std::mutex> lock(m_mx);
			info.device_scale_factor = m_scale;
			info.rect = CefRect(0, 0, css_w(), css_h());
			info.available_rect = info.rect;
			return true;
		}

		void OnPopupShow(CefRefPtr<CefBrowser>, bool show) override
		{
			m_popup_shown = show;
			if (show)
				return;
			m_popup_rect = CefRect();
			if (m_mode == paint_gpu)
				compose_gpu();
			else
				compose(CefRect());
		}

		void OnPopupSize(CefRefPtr<CefBrowser>, const CefRect& rect) override
		{
			float scale;
			{
				std::lock_guard<std::mutex> lock(m_mx);
				scale = m_scale;
			}
			m_popup_rect = CefRect(int(rect.x * scale + .5f), int(rect.y * scale + .5f), int(rect.width * scale + .5f),
								   int(rect.height * scale + .5f));
		}

		// cpu, shared
		void OnPaint(CefRefPtr<CefBrowser>, PaintElementType type, const RectList& dirty, const void* buffer,
					 int width, int height) override
		{
			if (m_mode == paint_gpu)
				return;
			take_scale();
			const double t0 = now_ms();
			m_painted_at = t0;
			const uint8_t* src = static_cast<const uint8_t*>(buffer);
			double mpix = 0;
			CefRect changed;
			if (type == PET_VIEW)
			{
				if (m_img_w != width || m_img_h != height)
				{
					m_img_w = width;
					m_img_h = height;
					m_image.assign(size_t(width) * height * 4, 0);
					copy_into_image(src, CefRect(0, 0, width, height));
					changed = CefRect(0, 0, width, height);
					mpix += double(width) * height / 1e6;
				}
				else
				{
					for (const CefRect& d : dirty)
					{
						const CefRect r = clip_rect(d, width, height);
						copy_into_image(src, r);
						changed = union_rect(changed, r);
						mpix += double(r.width) * r.height / 1e6;
					}
				}
				m_seq = 0;
				m_hold = false;
				if (m_sync)
				{
					// the tag: an opaque pixel in the corner
					const uint32_t p = *reinterpret_cast<const uint32_t*>(src);
					if ((p >> 24) == 255)
					{
						m_seq = p & 0x7FFFFF;			// the number
						m_hold = (p & 0x800000) != 0;	// the page asked the frame to wait for its message
					}
					clear_tag_in_image();
					changed = union_rect(changed, CefRect(0, 0, marker(), marker()));
				}
			}
			else
			{
				m_popup.resize(size_t(width) * height * 4);
				copy_unpremultiply(m_popup.data(), src, width * height);
				m_popup_w = width;
				m_popup_h = height;
				mpix += double(width) * height / 1e6;
			}
			mpix += compose(changed);
			count_paint(now_ms() - t0, mpix);
		}

		// gpu: the texture of CEF lives during this call only
		void OnAcceleratedPaint(CefRefPtr<CefBrowser>, PaintElementType type, const RectList&,
								const CefAcceleratedPaintInfo& info) override
		{
			if (m_mode != paint_gpu || !g_gpu.compose)
				return;
			take_scale();
			const double t0 = now_ms();
			m_painted_at = t0;
			{
				std::lock_guard<std::mutex> lock(g_gpu.mx);
				ComPtr<ID3D11Texture2D> cef;
				if (FAILED(g_gpu.dev1->OpenSharedResource1(info.shared_texture_handle, IID_PPV_ARGS(&cef))))
				{
					// the very first one is enough (a still page paints once), later ones may be a hiccup
					if (++g_open_failed >= kOpenFailedMax || !g_opened)
						g_gpu_lost = true; // the game makes the views again without it (take_gpu_lost)
					return;
				}
				g_open_failed = 0;
				g_opened = true;
				D3D11_TEXTURE2D_DESC d;
				cef->GetDesc(&d);
				int w = int(d.Width), h = int(d.Height);
				if (info.extra.visible_rect.width > 0 && info.extra.visible_rect.height > 0)
				{
					w = std::min(w, info.extra.visible_rect.width);
					h = std::min(h, info.extra.visible_rect.height);
				}
				const bool view = (type == PET_VIEW);
				ComPtr<ID3D11Texture2D>& keep = view ? m_vtex : m_ptex;
				ComPtr<ID3D11ShaderResourceView>& srv = view ? m_vsrv : m_psrv;
				int& kw = view ? m_vw : m_pw;
				int& kh = view ? m_vh : m_ph;
				if (!keep || kw != w || kh != h)
				{
					keep.Reset();
					srv.Reset();
					D3D11_TEXTURE2D_DESC td = {};
					td.Width = UINT(w);
					td.Height = UINT(h);
					td.MipLevels = td.ArraySize = 1;
					td.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
					td.SampleDesc.Count = 1;
					td.Usage = D3D11_USAGE_DEFAULT;
					td.BindFlags = D3D11_BIND_SHADER_RESOURCE;
					if (FAILED(g_gpu.dev->CreateTexture2D(&td, nullptr, &keep)) ||
						FAILED(g_gpu.dev->CreateShaderResourceView(keep.Get(), nullptr, &srv)))
					{
						keep.Reset();
						srv.Reset();
						return;
					}
					kw = w;
					kh = h;
				}
				D3D11_BOX box = {0, 0, 0, UINT(w), UINT(h), 1};
				g_gpu.ctx->CopySubresourceRegion(keep.Get(), 0, 0, 0, 0, cef.Get(), 0, &box);
				g_gpu.ctx->Flush(); // CEF's texture is valid only during this call
				if (view && g_screen.owner == this)
					g_screen.show(keep.Get(), w, h, t0);
				if (view)
				{
					m_seq = 0;
					m_hold = false;
					if (m_sync && g_gpu.staging)
					{
						D3D11_BOX one = {0, 0, 0, 1, 1, 1};
						g_gpu.ctx->CopySubresourceRegion(g_gpu.staging.Get(), 0, 0, 0, 0, cef.Get(), 0, &one);
						D3D11_MAPPED_SUBRESOURCE m;
						if (SUCCEEDED(g_gpu.ctx->Map(g_gpu.staging.Get(), 0, D3D11_MAP_READ, 0, &m)))
						{
							const uint32_t p = *static_cast<const uint32_t*>(m.pData);
							if ((p >> 24) == 255)
							{
								m_seq = p & 0x7FFFFF;
								m_hold = (p & 0x800000) != 0;
							}
							g_gpu.ctx->Unmap(g_gpu.staging.Get(), 0);
						}
					}
				}
			}
			compose_gpu();
			count_paint(now_ms() - t0, 0);
		}

		// --- CefLifeSpanHandler
		// a link "in a new tab" of a site opens in the same window
		void site_open_here(CefRefPtr<CefBrowser> browser, const std::string& url, bool user)
		{
			if (!user)
				return;
			if (!site_allowed(url, m_site_addon, true))
				push_site(url);
			else if (CefRefPtr<CefFrame> f = browser->GetMainFrame())
				f->LoadURL(url);
		}
		bool OnOpenURLFromTab(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame>, const CefString& url,
							  CefRequestHandler::WindowOpenDisposition, bool user) override
		{
			if (is_site())
				site_open_here(browser, url.ToString(), user);
			return is_site();
		}

		bool OnBeforePopup(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame>, int, const CefString& url, const CefString&,
						   CefLifeSpanHandler::WindowOpenDisposition, bool user, const CefPopupFeatures&, CefWindowInfo&,
						   CefRefPtr<CefClient>&, CefBrowserSettings&, CefRefPtr<CefDictionaryValue>&,
						   bool*) override
		{
			if (is_site())
				site_open_here(browser, url.ToString(), user);
			return true; // no windows of their own: window.open does nothing
		}

		void OnAfterCreated(CefRefPtr<CefBrowser> browser) override
		{
			if (!g_tl_browser.exchange(true))
				timeline("[" + m_name + "] browser");
			if (is_site()) // before its first request
			{
				std::lock_guard<std::mutex> lock(g_hosts_mx);
				g_browser_site[browser->GetIdentifier()] = m_site_addon;
			}
			bool closing;
			{
				std::lock_guard<std::mutex> lock(m_mx);
				m_browser = browser;
				closing = m_closing;
			}
			if (closing) // destroyed before it was made
				browser->GetHost()->CloseBrowser(true);
			else if (const int fps = m_fps.load(); fps && !m_ext) // set while it was being made
				browser->GetHost()->SetWindowlessFrameRate(fps);
		}
		std::atomic<int>		m_fps{0};	// the frame rate asked for (0 - the default)

		// a view that only gets no frames is "visible" for its page: it hears of it as a message (the kit makes
		// document.hidden and visibilitychange of it)
		void tell_hidden(bool on)
		{
			CefRefPtr<CefBrowser> b = browser();
			CefRefPtr<CefFrame> f = b ? b->GetMainFrame() : nullptr;
			if (!f)
				return;
			CefRefPtr<CefProcessMessage> msg = CefProcessMessage::Create("webui.recv");
			msg->GetArgumentList()->SetString(0, on ? "{\"type\":\"webui.hidden\",\"on\":true}"
												   : "{\"type\":\"webui.hidden\",\"on\":false}");
			f->SendProcessMessage(PID_RENDERER, msg);
		}

		void OnBeforeClose(CefRefPtr<CefBrowser> browser) override
		{
			{
				std::lock_guard<std::mutex> lock(g_hosts_mx);
				g_browser_site.erase(browser->GetIdentifier());
				g_browser_addon.erase(browser->GetIdentifier());
			}
			{
				std::lock_guard<std::mutex> lock(m_mx);
				m_browser = nullptr;
			}
			browser_gone();
		}

		// --- CefLoadHandler
		void OnLoadStart(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame, TransitionType) override
		{
			if (frame->IsMain())
			{
				m_sync = false; // a new document: no tag until it sends one
				m_doc_url = frame->GetURL().ToString(); // who it is, fixed for the life of the document
				std::lock_guard<std::mutex> lock(g_hosts_mx);
				g_browser_addon[frame->GetBrowser()->GetIdentifier()] = addon_of(m_doc_url);
			}
		}

		void OnLoadEnd(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame, int status) override
		{
			if (frame->IsMain() && !m_tl_loaded)
			{
				m_tl_loaded = true;
				timeline("[" + m_name + "] loaded");
			}
			if (frame->IsMain())
			{
				if (m_ext && m_hidden.load())
					tell_hidden(true); // told before this page was there
				dirty();
				push_event(m_name, ev_loaded, std::to_string(status));
			}
		}

		void OnLoadError(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame, ErrorCode code, const CefString& text,
						 const CefString& url) override
		{
			if (frame->IsMain() && code != ERR_ABORTED)
				push_event(m_name, ev_load_error, url.ToString() + ": " + text.ToString());
		}

		// --- CefDisplayHandler
		bool OnConsoleMessage(CefRefPtr<CefBrowser>, cef_log_severity_t, const CefString& message,
							  const CefString& source, int line) override
		{
			if (is_site())
				return true; // the sites talk to their own developers
			push_event(m_name, ev_console, source.ToString() + ":" + std::to_string(line) + ": " + message.ToString());
			return true;
		}

		// --- CefContextMenuHandler: no menu (it would be a window of its own)
		void OnBeforeContextMenu(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>, CefRefPtr<CefContextMenuParams>,
								 CefRefPtr<CefMenuModel> model) override
		{
			model->Clear();
		}

		// --- CefJSDialogHandler: no alert/confirm/prompt (windows of their own too)
		bool OnJSDialog(CefRefPtr<CefBrowser>, const CefString&, JSDialogType, const CefString&, const CefString&,
						CefRefPtr<CefJSDialogCallback>, bool& suppress) override
		{
			suppress = true;
			return false;
		}

	private:
		int css_w() const { return std::max(1, int(m_w / m_scale + .5f)); }
		int css_h() const { return std::max(1, int(m_h / m_scale + .5f)); }

		// the size of the tag in pixels: 2 CSS pixels and a little more
		int marker() const { return int(std::ceil(2.f * m_paint_scale)) + 1; }

		// the scale for this paint (the main thread may change m_scale)
		void take_scale()
		{
			std::lock_guard<std::mutex> lock(m_mx);
			m_paint_scale = m_scale;
		}

		void count_paint(double ms, double mpix)
		{
			if (!g_tl_painted.exchange(true)) // the first frame of any page: the start is over
				timeline("[" + m_name + "] first frame");
			std::lock_guard<std::mutex> lock(m_mx);
			++m_stats.paints;
			m_stats.paint_ms += ms;
			m_stats.paint_ms_max = std::max(m_stats.paint_ms_max, ms);
			m_stats.paint_mpix += mpix;
		}

		// a rect of the image of CEF (premultiplied, the size of m_image) into m_image
		void copy_into_image(const uint8_t* src, const CefRect& r)
		{
			for (int y = r.y; y < r.y + r.height; ++y)
			{
				const size_t at = (size_t(y) * m_img_w + r.x) * 4;
				copy_unpremultiply(&m_image[at], src + at, r.width);
			}
		}

		// the tag of the page off the image: the pixels to the right of it instead
		void clear_tag_in_image()
		{
			const int b = marker();
			if (m_img_w < 2 * b || m_img_h < b)
				return;
			uint32_t* px = reinterpret_cast<uint32_t*>(m_image.data());
			for (int y = 0; y < b; ++y)
				for (int x = 0; x < b; ++x)
					px[size_t(y) * m_img_w + x] = px[size_t(y) * m_img_w + x + b];
		}

		// a free slot: neither the ready one nor the latched one
		int begin_write()
		{
			std::lock_guard<std::mutex> lock(m_mx);
			for (int i = 0; i < kSlots; ++i)
				if (i != m_ready && i != m_latched)
					return i;
			return -1; // never: 3 slots, 2 taken at most
		}

		void publish(int i, const CefRect& changed, unsigned seq)
		{
			std::lock_guard<std::mutex> lock(m_mx);
			for (int j = 0; j < kSlots; ++j)
			{
				if (j == i || changed.IsEmpty())
					continue;
				slot& o = m_slots[j];
				if (o.stale.size() >= 16) // too many: one rect around them all
				{
					CefRect u = changed;
					for (const CefRect& r : o.stale)
						u = union_rect(u, r);
					o.stale.assign(1, u);
				}
				else
					o.stale.push_back(changed);
			}
			if (m_ready >= 0)
				++m_stats.dropped;
			m_ready = i;
			unsigned v = ++g_version;
			if (v == 0)
				v = ++g_version;
			m_slots[i].version = v;
			m_slots[i].seq = seq;
			m_slots[i].hold = m_hold;
			m_slots[i].published_ms = now_ms();
			m_ready_dirty = union_rect(m_ready_dirty, changed);
			// the first frame after an input: how long the page took to show it
			const double in = m_input_at.exchange(0.0);
			if (in > 0)
			{
				const double ms = m_slots[i].published_ms - in;
				++m_stats.input_frames;
				m_stats.input_ms += ms;
				m_stats.input_ms_max = std::max(m_stats.input_ms_max, ms);
				if (m_stats.input_samples.size() < 4096)
					m_stats.input_samples.push_back(float(ms));
			}
		}

		// the slot as a shared texture of w x h; false - it could not be made
		bool ensure_texture(slot& s, int w, int h, bool render_target)
		{
			if (s.tex && s.w == w && s.h == h)
				return true;
			s.tex.Reset();
			s.km.Reset();
			s.rtv.Reset();
			s.handle = nullptr;
			s.px.clear();
			s.w = s.h = 0;
			s.whole = true;
			D3D11_TEXTURE2D_DESC td = {};
			td.Width = UINT(w);
			td.Height = UINT(h);
			td.MipLevels = td.ArraySize = 1;
			td.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
			td.SampleDesc.Count = 1;
			td.Usage = D3D11_USAGE_DEFAULT;
			td.BindFlags = D3D11_BIND_SHADER_RESOURCE | (render_target ? D3D11_BIND_RENDER_TARGET : 0);
			td.MiscFlags = g_gpu.plain ? D3D11_RESOURCE_MISC_SHARED : D3D11_RESOURCE_MISC_SHARED_KEYEDMUTEX;
			if (FAILED(g_gpu.dev->CreateTexture2D(&td, nullptr, &s.tex)) || (!g_gpu.plain && FAILED(s.tex.As(&s.km))))
			{
				s.tex.Reset();
				s.km.Reset();
				return false;
			}
			ComPtr<IDXGIResource> res;
			if (FAILED(s.tex.As(&res)) || FAILED(res->GetSharedHandle(&s.handle)) ||
				(render_target && FAILED(g_gpu.dev->CreateRenderTargetView(s.tex.Get(), nullptr, &s.rtv))))
			{
				s.tex.Reset();
				s.km.Reset();
				s.rtv.Reset();
				s.handle = nullptr;
				return false;
			}
			s.w = w;
			s.h = h;
			return true;
		}

		// the slot is written: the renderer may read it. Without a keyed mutex nothing makes its copy wait for our drawing:
		// the GPU has to be done with it first (under 1 ms; at most 50, the GPU may be full)
		void give(slot& s)
		{
			if (s.km)
			{
				s.km->ReleaseSync(0);
				g_gpu.ctx->Flush();
				return;
			}
			if (g_gpu.done)
				g_gpu.ctx->End(g_gpu.done.Get());
			g_gpu.ctx->Flush();
			const double t = now_ms();
			BOOL ok = FALSE;
			while (g_gpu.done && g_gpu.ctx->GetData(g_gpu.done.Get(), &ok, sizeof(ok), D3D11_ASYNC_GETDATA_DONOTFLUSH) == S_FALSE &&
				   now_ms() - t < 50.0)
				SwitchToThread();
		}

		// the image of the view (and the popup over it) into a free slot, which becomes the ready one (cpu, shared);
		// the megapixels copied
		double compose(CefRect changed)
		{
			if (m_image.empty())
				return 0;
			const CefRect popup = (m_popup_shown && !m_popup.empty())
				? clip_rect(CefRect(m_popup_rect.x, m_popup_rect.y, std::min(m_popup_rect.width, m_popup_w),
									std::min(m_popup_rect.height, m_popup_h)), m_img_w, m_img_h)
				: CefRect();
			changed = union_rect(changed, union_rect(popup, m_popup_last));
			m_popup_last = popup;
			const int i = begin_write();
			if (i < 0)
				return 0;
			slot& s = m_slots[i];
			const int w = m_img_w, h = m_img_h;
			double mpix = 0;

			if (m_mode == paint_cpu)
			{
				if (s.w != w || s.h != h || s.px.empty())
				{
					s.px.assign(size_t(w) * h * 4, 0);
					s.w = w;
					s.h = h;
					s.whole = true;
				}
				auto write = [&](const CefRect& r) {
					for (int y = r.y; y < r.y + r.height; ++y)
						memcpy(&s.px[(size_t(y) * w + r.x) * 4], &m_image[(size_t(y) * w + r.x) * 4],
							   size_t(r.width) * 4);
					mpix += double(r.width) * r.height / 1e6;
				};
				for_rects(s, changed, w, h, write);
				if (!popup.IsEmpty())
					for (int y = 0; y < popup.height; ++y)
						memcpy(&s.px[(size_t(popup.y + y) * w + popup.x) * 4],
							   &m_popup[(size_t(popup.y - m_popup_rect.y + y) * m_popup_w + (popup.x - m_popup_rect.x)) * 4],
							   size_t(popup.width) * 4);
			}
			else // shared
			{
				std::lock_guard<std::mutex> lock(g_gpu.mx);
				if (!ensure_texture(s, w, h, false))
					return 0;
				if (s.km && s.km->AcquireSync(0, 500) != S_OK)
				{
					std::lock_guard<std::mutex> lk(m_mx);
					++m_stats.mutex_waits;
					for (slot& o : m_slots) // this change reaches no slot now: they all redraw whole next time
						o.whole = true;
					return 0;
				}
				auto write = [&](const CefRect& r) {
					D3D11_BOX box = {UINT(r.x), UINT(r.y), 0, UINT(r.x + r.width), UINT(r.y + r.height), 1};
					g_gpu.ctx->UpdateSubresource(s.tex.Get(), 0, &box, &m_image[(size_t(r.y) * w + r.x) * 4],
												 UINT(w * 4), 0);
					mpix += double(r.width) * r.height / 1e6;
				};
				for_rects(s, changed, w, h, write);
				if (!popup.IsEmpty())
				{
					D3D11_BOX box = {UINT(popup.x), UINT(popup.y), 0, UINT(popup.x + popup.width),
									 UINT(popup.y + popup.height), 1};
					g_gpu.ctx->UpdateSubresource(s.tex.Get(), 0, &box,
						&m_popup[(size_t(popup.y - m_popup_rect.y) * m_popup_w + (popup.x - m_popup_rect.x)) * 4],
						UINT(m_popup_w * 4), 0);
				}
				give(s);
			}
			publish(i, changed, m_seq);
			return mpix;
		}

		// the rects a slot needs to be the image again: all of it, or what it missed and what changed now
		template <class F>
		void for_rects(slot& s, const CefRect& changed, int w, int h, F&& write)
		{
			if (s.whole)
				write(CefRect(0, 0, w, h));
			else
			{
				for (const CefRect& r : s.stale)
				{
					const CefRect c = clip_rect(r, w, h);
					if (!c.IsEmpty())
						write(c);
				}
				const CefRect c = clip_rect(changed, w, h);
				if (!c.IsEmpty())
					write(c);
			}
			s.stale.clear();
			s.whole = false;
		}

		// gpu: the copy of the view (and the popup) through the shader into a free slot
		void compose_gpu()
		{
			std::lock_guard<std::mutex> lock(g_gpu.mx);
			if (!m_vtex || !g_gpu.compose)
				return;
			const int i = begin_write();
			if (i < 0)
				return;
			slot& s = m_slots[i];
			if (!ensure_texture(s, m_vw, m_vh, true))
				return;
			if (s.km && s.km->AcquireSync(0, 500) != S_OK)
			{
				++m_stats.mutex_waits;
				return;
			}
			ID3D11DeviceContext* c = g_gpu.ctx.Get();
			ID3D11RenderTargetView* rtv = s.rtv.Get();
			c->OMSetRenderTargets(1, &rtv, nullptr);
			c->OMSetBlendState(nullptr, nullptr, 0xffffffff);
			c->OMSetDepthStencilState(nullptr, 0);
			c->RSSetState(nullptr);
			c->IASetInputLayout(nullptr);
			c->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
			c->VSSetShader(g_gpu.vs.Get(), nullptr, 0);
			c->PSSetShader(g_gpu.ps.Get(), nullptr, 0);
			ID3D11Buffer* cb = g_gpu.cb.Get();
			c->PSSetConstantBuffers(0, 1, &cb);

			// a pass of the shader: srv into the viewport rect `to`, read at (pixel - offset)
			auto pass = [&](ID3D11ShaderResourceView* srv, const CefRect& to, int ox, int oy, int marker) {
				const compose_params p = {ox, oy, marker, 0};
				c->UpdateSubresource(g_gpu.cb.Get(), 0, nullptr, &p, 0, 0);
				D3D11_VIEWPORT vp = {float(to.x), float(to.y), float(to.width), float(to.height), 0.f, 1.f};
				c->RSSetViewports(1, &vp);
				c->PSSetShaderResources(0, 1, &srv);
				c->Draw(3, 0);
			};
			pass(m_vsrv.Get(), CefRect(0, 0, m_vw, m_vh), 0, 0, m_sync ? marker() : 0);
			if (m_popup_shown && m_psrv)
			{
				const CefRect pr = clip_rect(CefRect(m_popup_rect.x, m_popup_rect.y, std::min(m_popup_rect.width, m_pw),
													 std::min(m_popup_rect.height, m_ph)), m_vw, m_vh);
				if (!pr.IsEmpty())
					pass(m_psrv.Get(), pr, m_popup_rect.x, m_popup_rect.y, 0);
			}
			ID3D11ShaderResourceView* none = nullptr;
			c->PSSetShaderResources(0, 1, &none);
			c->OMSetRenderTargets(0, nullptr, nullptr);
			give(s);
			s.stale.clear();
			s.whole = false;
			publish(i, CefRect(0, 0, m_vw, m_vh), m_seq);
		}

		const std::string		m_name;
		const paint_mode		m_mode;
		CefRefPtr<CefBrowser>	m_browser;
		bool					m_closing = false;
		bool					m_tl_loaded = false;	// its first load is in start_timeline
		int						m_w, m_h;
		float					m_scale;

		// under m_mx
		std::mutex				m_mx;
		slot					m_slots[kSlots];
		int						m_ready = -1;	// the newest finished slot, not latched yet
		int						m_latched = -1;	// the frame of this game frame
		CefRect					m_ready_dirty;	// changed in the frames since the last latch
		CefRect					m_take_dirty;	// changed since the renderer took a frame (cpu)
		int						m_held = 0;
		unsigned				m_gave_up = 0;
		view_stats				m_stats;
		unsigned				m_main_frames = 0;
		double					m_main_ms = 0, m_main_ms_max = 0;

		// the UI thread of CEF only
		std::string				m_doc_url;		// the URL the document of the main frame loaded with
		float					m_paint_scale = 1.f;
		std::string				m_addon_lock;	// the addon of the pages of this view ("" - none yet)
	public:
		std::atomic<bool>		m_engine_nav{true};	// the next navigation is the engine's (create, navigate, reload)
		std::atomic<double>		m_input_at{0.0};	// a click / key / wheel sent, no frame painted since (ms)
		std::atomic<bool>		m_hidden{false};	// webui.hidden: no frames come, an input is not timed

		// Chromium may stop giving the main thread of a page its frames (BeginMainFrame): the page lives, its timers and
		// messages go on, but requestAnimationFrame stands and the clicks wait behind the moves of the mouse for a frame that
		// does not come (5 s, then all at once). Seen on the PDA page and on pages with a video. After an input the page is
		// asked for a frame; none in time - it is told it was hidden and shown, which starts its frames again.
		// The main thread of the game, each frame
		void watch(double t)
		{
			const double step = t - m_watch_at;
			m_watch_at = t;
			const bool off = m_hidden.load() || m_screen.load() || !m_painted_at.load();
			if (off || step > 100) // the game stood: so did the frames
			{
				m_ping_sent = 0;
				return;
			}
			if (!m_ping_sent)
			{
				if (!m_ask.load() || t - m_ping_last < 250)
					return;
				m_ask = false;
				m_ping_last = m_ping_sent = t;
				m_wakes = 0;
				m_ping_heard = 0.0;
				m_ping_framed = false;
				const int id = ++m_ping;
				CefRefPtr<CefBrowser> b = browser();
				if (CefRefPtr<CefFrame> f = b ? b->GetMainFrame() : nullptr)
				{
					CefRefPtr<CefProcessMessage> msg = CefProcessMessage::Create("webui.ping");
					msg->GetArgumentList()->SetInt(0, id);
					f->SendProcessMessage(PID_RENDERER, msg);
				}
				return;
			}
			if (m_ping_framed.load())
			{
				if (m_wakes)
					push_event(m_name, ev_stood, "frames again " + std::to_string(int(t - m_wake_at)) + " ms after it was woken");
				m_ping_sent = 0;
				return;
			}
			const double heard = m_ping_heard.load();
			if (!heard) // its script is busy (or the page is being loaded): not this
			{
				if (t - m_ping_sent > 3000)
				{
					push_event(m_name, ev_stood, "busy: no answer for 3 s after an input");
					m_ping_sent = 0;
				}
				return;
			}
			const int fps = m_fps.load();
			const double patience = std::max(m_wakes ? 1000.0 : 350.0, fps ? 4000.0 / fps : 0.0);
			if (t - (m_wakes ? m_wake_at : heard) < patience)
				return;
			if (m_wakes == 3)
			{
				push_event(m_name, ev_stood, "still no frame after 3 tries");
				m_ping_sent = 0;
				return;
			}
			if (!m_wakes)
				push_event(m_name, ev_stood, "no frame for " + std::to_string(int(t - heard)) + " ms after an input: woken");
			++m_wakes;
			m_wake_at = t;
			if (CefRefPtr<CefBrowserHost> h = host())
			{
				h->WasHidden(true);
				h->WasHidden(false);
			}
			dirty();
		}
		void input_sent()
		{
			dirty();
			m_ask = true;
			if (m_hidden.load())
				return; // a hidden view paints nothing: the time to its next frame is not the latency of the page
			double none = 0.0;
			m_input_at.compare_exchange_strong(none, now_ms()); // the first one since the last frame
		}
	private:
		std::atomic<bool>		m_ask{false}, m_ping_framed{false};
		std::atomic<int>		m_ping{0};
		std::atomic<double>		m_ping_heard{0.0};
		double					m_watch_at = 0, m_ping_sent = 0, m_ping_last = 0, m_wake_at = 0; // the main thread
		int						m_wakes = 0;
		bool					m_sync = false;	// the page tags its frames
		unsigned				m_seq = 0;		// the tag of the last image
		bool					m_hold = false;	// and whether the page asked it to wait for its message
		std::vector<uint8_t>	m_image;		// the view, straight alpha, no popup, no tag (cpu, shared)
		int						m_img_w = 0, m_img_h = 0;
		std::vector<uint8_t>	m_popup;		// the open popup widget (the list of a <select>), straight alpha
		int						m_popup_w = 0, m_popup_h = 0;
		bool					m_popup_shown = false;
		CefRect					m_popup_rect;	// where it is, pixels
		CefRect					m_popup_last;	// where it was in the last frame
		ComPtr<ID3D11Texture2D>				m_vtex, m_ptex;	// gpu: the copies of the view and the popup
		ComPtr<ID3D11ShaderResourceView>	m_vsrv, m_psrv;
		int						m_vw = 0, m_vh = 0, m_pw = 0, m_ph = 0;

		IMPLEMENT_REFCOUNTING(View);
	};

	std::map<std::string, CefRefPtr<View>>	g_views;	// the main thread only
	std::mutex							g_ext_mx;
	std::vector<CefRefPtr<View>>		g_ext;	// those that paint for the frames of the game (any thread)

	void begin_due(double t, bool stands)
	{
		std::vector<CefRefPtr<View>> views;
		{
			std::lock_guard<std::mutex> lock(g_ext_mx);
			views = g_ext;
		}
		for (const CefRefPtr<View>& v : views)
			if (!v->m_screen.load() && v->due(t, stands))
				v->begin(t);
	}
	bool chase_all(double t)
	{
		std::vector<CefRefPtr<View>> views;
		{
			std::lock_guard<std::mutex> lock(g_ext_mx);
			views = g_ext;
		}
		bool more = false;
		for (const CefRefPtr<View>& v : views)
			more |= v->chase(t);
		return more;
	}

	CefRefPtr<View> find(const std::string& name)
	{
		auto it = g_views.find(name);
		return it == g_views.end() ? nullptr : it->second;
	}

	CefRefPtr<CefBrowserHost> host_of(const std::string& name)
	{
		CefRefPtr<View> v = find(name);
		return v ? v->host() : nullptr;
	}

	// the files made by the engine (set_file) and the extras of the pages (set_page_extra), by the lower-case path
	std::mutex							g_files_mx;
	std::map<std::string, std::string>	g_files;
	std::map<std::string, std::string>	g_extras;

	std::string norm_path(std::string p)
	{
		for (char& c : p)
			c = (c == '\\') ? '/' : char(tolower((unsigned char)c));
		while (!p.empty() && p[0] == '/')
			p.erase(0, 1);
		return p;
	}

	// --- every request of every view (pages, scripts, fetch, workers) and its frames: https://webui.local/, data:,
	// blob: and the hosts of the addons with the network permission; the rest is cancelled (and said once per host)
	class RequestFilter : public CefRequestContextHandler, public CefResourceRequestHandler
	{
	public:
		CefRefPtr<CefResourceRequestHandler> GetResourceRequestHandler(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>,
			CefRefPtr<CefRequest>, bool, bool, const CefString&, bool&) override
		{
			return this;
		}

		static bool allowed(const std::string& url, const std::string& addon)
		{
			if (is_webui_url(url) || !_strnicmp(url.c_str(), "data:", 5) || !_strnicmp(url.c_str(), "blob:", 5))
				return true;
			if (g_devtools && (!_strnicmp(url.c_str(), "devtools:", 9) || !_strnicmp(url.c_str(), "chrome-devtools:", 16)))
				return true;
			const std::string host = host_of_url(url);
			return !_strnicmp(url.c_str(), "https://", 8) && !host.empty() && host_allowed(host, addon);
		}

		// a redirect of an allowed request to a place that is not: to a page of nothing
		void OnResourceRedirect(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame>, CefRefPtr<CefRequest>,
								CefRefPtr<CefResponse>, CefString& new_url) override
		{
			if (!allowed(new_url.ToString(), addon_of_browser(browser)))
			{
				push_event("", ev_console, "webui: redirect blocked: " + new_url.ToString());
				new_url = "https://webui.local/__blocked";
			}
		}

		ReturnValue OnBeforeResourceLoad(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame>,
										 CefRefPtr<CefRequest> request, CefRefPtr<CefCallback>) override
		{
			const std::string url = request->GetURL().ToString();
			if (allowed(url, addon_of_browser(browser)))
				return RV_CONTINUE;
			const std::string host = host_of_url(url);
			bool first;
			{
				std::lock_guard<std::mutex> lock(m_mx);
				first = m_said.insert(host.empty() ? url.substr(0, 32) : host).second;
			}
			if (first)
				push_event("", ev_console, "webui: request blocked (not webui.local, not an allowed host): " + url.substr(0, 160));
			return RV_CANCEL;
		}

	private:
		std::mutex				m_mx;
		std::set<std::string>	m_said;
		IMPLEMENT_REFCOUNTING(RequestFilter);
	};
	CefRefPtr<CefRequestContext> g_context;

	// --- the same for the site views (a context of their own: https://webui.local/ is not served there at all)
	class SiteFilter : public CefRequestContextHandler, public CefResourceRequestHandler
	{
	public:
		CefRefPtr<CefResourceRequestHandler> GetResourceRequestHandler(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>,
			CefRefPtr<CefRequest>, bool, bool, const CefString&, bool&) override
		{
			return this;
		}

		// a page of another site is stopped here too: "redirected" to nothing, the window hears where it wanted to go
		void OnResourceRedirect(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame>, CefRefPtr<CefRequest> request,
								CefRefPtr<CefResponse>, CefString& new_url) override
		{
			const std::string url = new_url.ToString();
			const bool page = request->GetResourceType() == RT_MAIN_FRAME;
			if (allowed(url, addon_of_site(browser), page))
				return;
			if (page && browser)
				if (CefRefPtr<CefClient> c = browser->GetHost()->GetClient())
					static_cast<View*>(c.get())->push_site(url);
			new_url = "https://webui.local/__blocked";
		}

		ReturnValue OnBeforeResourceLoad(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame>, CefRefPtr<CefRequest> request,
										 CefRefPtr<CefCallback>) override
		{
			return allowed(request->GetURL().ToString(), addon_of_site(browser),
						   request->GetResourceType() == RT_MAIN_FRAME) ? RV_CONTINUE : RV_CANCEL;
		}

	private:
		static bool allowed(const std::string& url, const std::string& addon, bool page)
		{
			if (!page && (!_strnicmp(url.c_str(), "data:", 5) || !_strnicmp(url.c_str(), "blob:", 5)))
				return true;
			return site_allowed(url, addon, page);
		}
		IMPLEMENT_REFCOUNTING(SiteFilter);
	};
	CefRefPtr<CefRequestContext>	g_site_context;	// made for the first site
	std::wstring					g_cache_dir;

	// no preconnect / prefetch of hosts the pages name (a preference: set on the UI thread of CEF)
	class prefs_task : public CefTask
	{
	public:
		explicit prefs_task(CefRefPtr<CefRequestContext> c) : m_c(c) {}
		void Execute() override
		{
			CefString err;
			CefRefPtr<CefValue> v = CefValue::Create();
			v->SetInt(2);
			if (m_c->CanSetPreference("net.network_prediction_options"))
				m_c->SetPreference("net.network_prediction_options", v, err);
		}

	private:
		CefRefPtr<CefRequestContext> m_c;
		IMPLEMENT_REFCOUNTING(prefs_task);
	};

	CefRefPtr<CefRequestContext> site_context()
	{
		if (g_site_context)
			return g_site_context;
		CefRequestContextSettings s;
		CefString(&s.cache_path).FromWString(g_cache_dir + L"\\sites");
		// the sites speak the language of Windows
		wchar_t loc[LOCALE_NAME_MAX_LENGTH] = L"";
		std::wstring lang = GetUserDefaultLocaleName(loc, LOCALE_NAME_MAX_LENGTH) > 1 ? loc : L"en-US";
		const std::wstring base = lang.substr(0, lang.find(L'-'));
		if (base != lang)
			lang += L"," + base;
		if (base != L"en")
			lang += L",en-US,en";
		CefString(&s.accept_language_list).FromWString(lang);
		g_site_context = CefRequestContext::CreateContext(s, new SiteFilter());
		if (g_site_context)
			CefPostTask(TID_UI, new prefs_task(g_site_context));
		return g_site_context;
	}

	// --- files the engine makes on the main thread (the textures of the game): the request waits in a queue for
	// poll_request(), complete_request() answers it
	class DeferredHandler : public CefResourceHandler
	{
	public:
		explicit DeferredHandler(std::string path) : m_path(std::move(path)) {}
		const std::string& path() const { return m_path; }

		bool Open(CefRefPtr<CefRequest>, bool& handle_request, CefRefPtr<CefCallback> callback) override;

		void complete(int status, std::string mime, std::string data)
		{
			CefRefPtr<CefCallback> cb;
			{
				std::lock_guard<std::mutex> lock(m_mx);
				m_status = status;
				m_mime = std::move(mime);
				m_data = std::move(data);
				cb = m_callback;
				m_callback = nullptr;
			}
			if (cb)
				cb->Continue();
		}

		void GetResponseHeaders(CefRefPtr<CefResponse> response, int64_t& length, CefString&) override
		{
			std::lock_guard<std::mutex> lock(m_mx);
			response->SetStatus(m_status);
			response->SetStatusText(m_status == 200 ? "OK" : m_status == 404 ? "Not Found" : "Error");
			response->SetMimeType(m_mime.empty() ? "text/plain" : m_mime);
			CefResponse::HeaderMap h;
			h.insert(std::make_pair("Cache-Control", "no-cache"));
			h.insert(std::make_pair("X-Content-Type-Options", "nosniff"));
			response->SetHeaderMap(h);
			length = int64_t(m_data.size());
		}

		bool Read(void* out, int n, int& read, CefRefPtr<CefResourceReadCallback>) override
		{
			std::lock_guard<std::mutex> lock(m_mx);
			const size_t left = m_data.size() - m_at;
			read = int(std::min(size_t(std::max(n, 0)), left));
			if (read <= 0)
			{
				read = 0;
				return false;
			}
			memcpy(out, m_data.data() + m_at, size_t(read));
			m_at += size_t(read);
			return true;
		}

		void Cancel() override
		{
			std::lock_guard<std::mutex> lock(m_mx);
			m_callback = nullptr;
		}

	private:
		const std::string		m_path;
		std::mutex				m_mx;
		CefRefPtr<CefCallback>	m_callback;
		int						m_status = 500;
		std::string				m_mime, m_data;
		size_t					m_at = 0;
		IMPLEMENT_REFCOUNTING(DeferredHandler);
	};

	std::mutex											g_def_mx;
	std::vector<std::string>							g_def_prefixes;	// lower case, '/'
	std::deque<std::pair<unsigned, CefRefPtr<DeferredHandler>>>	g_def_queue;
	std::map<unsigned, CefRefPtr<DeferredHandler>>		g_def_pending;
	unsigned											g_def_id = 0;

	bool DeferredHandler::Open(CefRefPtr<CefRequest>, bool& handle_request, CefRefPtr<CefCallback> callback)
	{
		handle_request = false; // later: complete() calls callback->Continue()
		{
			std::lock_guard<std::mutex> lock(m_mx);
			m_callback = callback;
		}
		std::lock_guard<std::mutex> lock(g_def_mx);
		if (g_def_queue.size() > 512)
		{
			complete(503, "text/plain", "webui: too many requests");
			return true;
		}
		g_def_queue.emplace_back(++g_def_id, this);
		return true;
	}

	bool is_deferred(const std::string& key)
	{
		std::lock_guard<std::mutex> lock(g_def_mx);
		for (const std::string& p : g_def_prefixes)
			if (key.compare(0, p.size(), p) == 0)
				return true;
		return false;
	}

	// the Content-Security-Policy of the pages: scripts of webui.local only (and WebAssembly), workers from there or
	// blob:, no plugins, no forms, connections to webui.local and the hosts the addon of the page declares (RequestFilter
	// lets them through only while the player allows it)
	std::string csp_for(const std::string& key)
	{
		std::string connect, frames;
		if (key.compare(0, 7, "addons/") == 0)
		{
			const std::string folder = key.substr(7, key.find('/', 7) - 7);
			std::lock_guard<std::mutex> lock(g_hosts_mx);
			auto it = g_addon_net.find(folder);
			if (it != g_addon_net.end())
			{
				for (const std::string& h : it->second.hosts)
					connect += " https://" + h;
				if (it->second.youtube)
					frames = std::string(" ") + kYoutubeFrame;
			}
		}
		return "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; "
			   "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; "
			   "media-src 'self' data: blob:; connect-src 'self'" + connect + "; object-src 'none'; base-uri 'self'; "
			   "form-action 'none'; frame-src 'self'" + frames + "; frame-ancestors 'self'";
	}

	// https://webui.local/<path>: the files of <content_dir>
	class ContentFactory : public CefSchemeHandlerFactory
	{
	public:
		CefRefPtr<CefResourceHandler> Create(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>, const CefString&,
											 CefRefPtr<CefRequest> request) override
		{
			CefURLParts parts;
			if (!CefParseURL(request->GetURL(), parts))
				return not_found();
			std::wstring path = CefURIDecode(CefString(&parts.path), true,
				cef_uri_unescape_rule_t(UU_SPACES | UU_URL_SPECIAL_CHARS_EXCEPT_PATH_SEPARATORS)).ToWString();
			if (path.empty() || path.back() == L'/')
				path += L"index.html";
			// relative, no way up and no drives
			std::wstring rel;
			size_t start = 0;
			while (start <= path.size())
			{
				size_t end = path.find(L'/', start);
				if (end == std::wstring::npos)
					end = path.size();
				const std::wstring part = path.substr(start, end - start);
				if (part == L".." || part.find(L':') != std::wstring::npos || part.find(L'\\') != std::wstring::npos)
					return not_found();
				if (!part.empty() && part != L".")
				{
					if (!rel.empty())
						rel += L'\\';
					rel += part;
				}
				start = end + 1;
			}
			if (rel.empty())
				return not_found();
			// the path as the engine names it: '/', lower case (UTF-8)
			const std::string key = norm_path(CefString(rel).ToString());
			if (is_deferred(key))
			{
				std::string raw = CefString(rel).ToString(); // the case kept: region ids and sections have capitals
				for (char& c : raw)
					if (c == '\\')
						c = '/';
				return new DeferredHandler(raw);
			}
			CefResponse::HeaderMap headers;
			headers.insert(std::make_pair("Cache-Control", "no-cache")); // edit the page, reload it
			headers.insert(std::make_pair("Content-Security-Policy", csp_for(key)));
			headers.insert(std::make_pair("X-Content-Type-Options", "nosniff"));
			{
				std::lock_guard<std::mutex> lock(g_files_mx);
				auto it = g_files.find(key);
				if (it != g_files.end())
				{
					const size_t dot = key.rfind('.');
					std::string mime = (dot == std::string::npos) ? std::string()
																  : CefGetMimeType(key.substr(dot + 1)).ToString();
					return new CefStreamResourceHandler(200, "OK", mime.empty() ? "text/plain" : mime, headers,
						CefStreamReader::CreateForHandler(new string_reader(it->second)));
				}
			}
			const std::wstring file = g_content_dir + L"\\" + rel;
			const DWORD attr = GetFileAttributesW(file.c_str());
			if (attr == INVALID_FILE_ATTRIBUTES || (attr & FILE_ATTRIBUTE_DIRECTORY))
				return not_found();
			const size_t dot = rel.rfind(L'.');
			std::string mime = (dot == std::wstring::npos) ? std::string()
														   : CefGetMimeType(rel.substr(dot + 1)).ToString();
			if (mime.empty())
				mime = "application/octet-stream";

			// the pages get the themes of the addons after their own styles (webui.cpp writes webui\__themes.css);
			// <meta name="webui-themes" content="off"> keeps a page out of them
			if (mime == "text/html")
			{
				std::string html;
				if (read_file(file, html))
				{
					std::string head;
					if (html.find("webui-themes\" content=\"off") == std::string::npos)
						head = "<link rel=\"stylesheet\" href=\"https://webui.local/__themes.css\" data-webui-themes>";
					{
						std::lock_guard<std::mutex> lock(g_files_mx);
						auto it = g_extras.find(key);
						if (it != g_extras.end())
							head += it->second;
					}
					if (!head.empty())
					{
						size_t at = find_nocase(html, "</head>");
						if (at == std::string::npos)
							at = find_nocase(html, "<body");
						if (at != std::string::npos)
							html.insert(at, head);
					}
					// a reader that owns the string (CreateForData would not copy it)
					return new CefStreamResourceHandler(200, "OK", mime, headers,
						CefStreamReader::CreateForHandler(new string_reader(std::move(html))));
				}
			}
			CefRefPtr<CefStreamReader> stream = CefStreamReader::CreateForFile(file);
			if (!stream)
				return not_found();
			return new CefStreamResourceHandler(200, "OK", mime, headers, stream);
		}

	private:
		// a stream over a string it owns
		class string_reader : public CefReadHandler
		{
		public:
			explicit string_reader(std::string s) : m_s(std::move(s)) {}
			size_t Read(void* ptr, size_t size, size_t n) override
			{
				const size_t want = size * n, left = m_s.size() - m_at, got = std::min(want, left);
				memcpy(ptr, m_s.data() + m_at, got);
				m_at += got;
				return size ? got / size : 0;
			}
			int Seek(int64_t offset, int whence) override
			{
				int64_t to = (whence == SEEK_SET) ? offset : (whence == SEEK_CUR) ? int64_t(m_at) + offset
																					: int64_t(m_s.size()) + offset;
				if (to < 0 || to > int64_t(m_s.size()))
					return -1;
				m_at = size_t(to);
				return 0;
			}
			int64_t Tell() override { return int64_t(m_at); }
			int Eof() override { return m_at >= m_s.size() ? 1 : 0; }
			bool MayBlock() override { return false; }

		private:
			std::string m_s;
			size_t m_at = 0;
			IMPLEMENT_REFCOUNTING(string_reader);
		};

		static bool read_file(const std::wstring& file, std::string& out)
		{
			HANDLE f = CreateFileW(file.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
								   OPEN_EXISTING, 0, nullptr);
			if (f == INVALID_HANDLE_VALUE)
				return false;
			LARGE_INTEGER size;
			bool ok = GetFileSizeEx(f, &size) && size.QuadPart < (64ll << 20);
			if (ok)
			{
				out.resize(size_t(size.QuadPart));
				DWORD got = 0;
				ok = out.empty() || (ReadFile(f, out.data(), DWORD(out.size()), &got, nullptr) && got == out.size());
			}
			CloseHandle(f);
			return ok;
		}

		static size_t find_nocase(const std::string& s, const char* what)
		{
			const size_t n = strlen(what);
			for (size_t i = 0; i + n <= s.size(); ++i)
				if (_strnicmp(s.c_str() + i, what, n) == 0)
					return i;
			return std::string::npos;
		}

		static CefRefPtr<CefResourceHandler> not_found()
		{
			static const char text[] = "webui: no such file";
			CefRefPtr<CefStreamReader> stream = CefStreamReader::CreateForData((void*)text, sizeof(text) - 1);
			return new CefStreamResourceHandler(404, "Not Found", "text/plain", CefResponse::HeaderMap(), stream);
		}

		IMPLEMENT_REFCOUNTING(ContentFactory);
	};

	std::atomic<int>	g_gpu_launches{0};		// of the GPU process: the second one - the first ended
	std::atomic<double>	g_gpu_launched_at{0.0};
	std::atomic<int>	g_gpu_loop{0};			// its starts in a row, each soon after the one before
	const int			kGpuLoop = 10;			// so many starts, each less than kGpuLoopGap after the one before
	const double		kGpuLoopGap = 3000;
	const double		kGpuRestart = 300;		// ms: the new one is up (its start takes 220-260)

	class BrowserApp : public CefApp, public CefBrowserProcessHandler
	{
	public:
		CefRefPtr<CefBrowserProcessHandler> GetBrowserProcessHandler() override { return this; }
		void OnContextInitialized() override { timeline("context"); }
		// the processes of Chromium as they start (a slow start shows which one it waited for)
		void OnBeforeChildProcessLaunch(CefRefPtr<CefCommandLine> cl) override
		{
			std::string t = cl->GetSwitchValue("type").ToString();
#ifdef WEBUI_BENCH
			if (getenv("WEBUI_KEEP_SWITCH")) // the bench makes a page that gets no frames
				g_foreign = false;
#endif
			// two video cards: CEF must paint on the one of the game, else its textures do not open there (no picture)
			if (t == "gpu-process")
			{
				const double t0 = now_ms();
				g_gpu_loop = t0 - g_gpu_launched_at < kGpuLoopGap ? g_gpu_loop + 1 : 1;
				g_gpu_launched_at = t0, ++g_gpu_launches;
			}
			if (t == "gpu-process" && !g_adapter_luid.empty())
				cl->AppendSwitchWithValue("use-adapter-luid", g_adapter_luid);
			if (t == "renderer" && g_foreign)
				cl->AppendSwitch("webui-foreign"); // webui_helper drops disable-frame-rate-limit in it
			const std::string u = cl->GetSwitchValue("utility-sub-type").ToString();
			if (!u.empty())
				t = u.substr(0, u.find('.'));
			const size_t dot = t.rfind('.');
			timeline("launch " + (dot == std::string::npos ? t : t.substr(dot + 1)));
		}

		void OnBeforeCommandLineProcessing(const CefString& process_type, CefRefPtr<CefCommandLine> cl) override
		{
			if (!process_type.empty())
				return;
			cl->AppendSwitchWithValue("autoplay-policy", "no-user-gesture-required");
			// a UI, not a browser: none of the services of Chrome that start with it (they cost seconds at the start)
			// frames made for the game: without this the compositor keeps to the deadlines of a 60 Hz screen, and after each
			// pause of the page the picture comes 15-25 ms after the data, not 6. (run-all-compositor-stages-before-draw
			// does the same but halves the rate of the pages under GPU load: latency_bench sw=)
			if (g_game_frames)
				cl->AppendSwitch("disable-frame-rate-limit");
			// Chromium ends its whole process, the game with it, when the GPU process was lost some times in a row
			cl->AppendSwitch("disable-gpu-process-crash-limit");
			cl->AppendSwitch("disable-extensions");
			cl->AppendSwitch("disable-component-update");
			cl->AppendSwitch("disable-background-networking");
			cl->AppendSwitch("disable-default-apps");
			cl->AppendSwitch("disable-sync");
			cl->AppendSwitch("no-first-run");
			cl->AppendSwitchWithValue("disable-features",
									  "MediaRouter,DialMediaRouteProvider,OptimizationHints,SpareRendererForSitePerProcess,"
									  // "back" of a site: a page out of this cache is shown without a load, and in
									  // the game the picture of the page left stayed on the screen
									  "BackForwardCache");
			// at most 3 page processes for all the views (by default one for each view and a spare one): 6 helpers and
			// 235 MB instead of 12 and 356 MB with 8 pages (tools\tests\webui_cef). Not 1: a crash would take every page
			// with it, and one busy page would hold up all the others
			cl->AppendSwitchWithValue("renderer-process-limit", "3");
			// the frame tags are exact colors
			cl->AppendSwitchWithValue("force-color-profile", "srgb");
			// scrolling on the main thread of the page: a scrolled frame is the frame its requestAnimationFrame saw,
			// so the rects a page sends with sendFrame are where its frame shows them
			cl->AppendSwitch("disable-threaded-scrolling");
			// nothing leaves past the request filter: no WebRTC UDP (ICE/STUN), no DNS prefetch / preconnect
			cl->AppendSwitchWithValue("force-webrtc-ip-handling-policy", "disable_non_proxied_udp");
			cl->AppendSwitchWithValue("webrtc-ip-handling-policy", "disable_non_proxied_udp");
			cl->AppendSwitch("dns-prefetch-disable");
			// no proxy auto-detection (WPAD): on Windows it can hold the start of the network service for tens of
			// seconds; the pages are local, an addon with the network permission goes direct
			cl->AppendSwitch("no-proxy-server");
#ifdef WEBUI_BENCH // the switches of the bench: WEBUI_SW="-name;name=value"
			if (const char* e = getenv("WEBUI_SW"))
			{
				std::string all = e, one;
				for (size_t i = 0; i <= all.size(); ++i)
					if (i == all.size() || all[i] == ';')
					{
						const size_t eq = one.find('=');
						if (one.size() > 1 && one[0] == '-')
							cl->RemoveSwitch(one.substr(1));
						else if (eq != std::string::npos)
							cl->RemoveSwitch(one.substr(0, eq)), cl->AppendSwitchWithValue(one.substr(0, eq), one.substr(eq + 1));
						else if (!one.empty())
							cl->AppendSwitch(one);
						one.clear();
					}
					else
						one += all[i];
			}
#endif
			// CEF reads the command line of the game: a --remote-debugging-port there would open the pages (and the
			// bridge to the game) to anything on the machine. Never
			if (cl->HasSwitch("remote-debugging-port") || cl->HasSwitch("remote-debugging-pipe") ||
				cl->HasSwitch("remote-debugging-address"))
			{
				CefCommandLine::SwitchMap sw;
				CefCommandLine::ArgumentList args;
				cl->GetSwitches(sw);
				cl->GetArguments(args);
				const CefString program = cl->GetProgram();
				cl->Reset();
				cl->SetProgram(program);
				for (const auto& it : sw)
					if (it.first.ToString().rfind("remote-debugging", 0) != 0)
						cl->AppendSwitchWithValue(it.first, it.second);
				for (const CefString& a : args)
					cl->AppendArgument(a);
			}
		}

	private:
		IMPLEMENT_REFCOUNTING(BrowserApp);
	};

	bool file_exists(const std::wstring& f)
	{
		const DWORD a = GetFileAttributesW(f.c_str());
		return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
	}
} // namespace

namespace
{
bool init_on_thread(const config& cfg, std::string& error)
{
	const std::wstring helper = cfg.cef_dir + L"\\webui_helper.exe";
	// libcef.dll here, not on the game's thread: on a cold machine the scanner reads all of it first
	const double tl = now_ms();
	if (!LoadLibraryExW((cfg.cef_dir + L"\\libcef.dll").c_str(), nullptr, LOAD_WITH_ALTERED_SEARCH_PATH))
	{
		error = "bin\\cef\\libcef.dll does not load (error " + std::to_string(GetLastError()) + ")";
		return false;
	}
	const double load_ms = now_ms() - tl;
	timeline("libcef");
	g_content_dir = cfg.content_dir;
	// one way to write it ("F:\\dir\\..."): the folder of a second profile must be a child of it as a string
	{
		wchar_t full[MAX_PATH * 2] = L"";
		const DWORD n = GetFullPathNameW(cfg.cache_dir.c_str(), DWORD(std::size(full)), full, nullptr);
		g_cache_dir = n && n < std::size(full) ? full : cfg.cache_dir;
	}
	g_frame_rate = std::clamp(cfg.frame_rate, 1, 240);

	CefMainArgs args(GetModuleHandleW(nullptr));
	CefSettings s;
	s.no_sandbox = 1;
	s.multi_threaded_message_loop = 1;
	s.windowless_rendering_enabled = 1;
	CefString(&s.browser_subprocess_path).FromWString(helper);
	CefString(&s.resources_dir_path).FromWString(cfg.cef_dir);
	CefString(&s.locales_dir_path).FromWString(cfg.cef_dir + L"\\locales");
	CefString(&s.root_cache_path).FromWString(g_cache_dir);
	CefString(&s.cache_path).FromWString(g_cache_dir);
	CefString(&s.log_file).FromWString(cfg.log_file);
	if (!cfg.languages.empty())
		CefString(&s.accept_language_list).FromWString(cfg.languages);
	s.log_severity = LOGSEVERITY_WARNING;
	// the last start was slow (over 5 s): this one logs what CEF does (webui_cef.log), to see where it waits
	const std::wstring slow_mark = cfg.cache_dir + L"\\webui_slow_start";
	const bool verbose = file_exists(slow_mark);
	if (verbose)
	{
		s.log_severity = LOGSEVERITY_INFO;
		DeleteFileW(slow_mark.c_str());
	}
	s.remote_debugging_port = 0; // never a debugging port
	s.background_color = CefColorSetARGB(0, 0, 0, 0);

	if (cfg.has_adapter)
		g_adapter_luid = std::to_string(long(cfg.adapter_high)) + "," + std::to_string((unsigned long)(cfg.adapter_low));

	const double t0 = now_ms();
	timeline("CefInitialize from");
	if (!CefInitialize(args, s, new BrowserApp(), nullptr))
	{
		error = "CefInitialize failed, see the log of CEF";
		return false;
	}
	CefRefPtr<ContentFactory> content = new ContentFactory();
	CefRegisterSchemeHandlerFactory("https", kHost, content);
	// every view in a context of our own: its handler filters every request (also of workers, which have no browser)
	g_context = CefRequestContext::CreateContext(CefRequestContext::GetGlobalContext(), new RequestFilter());
	if (g_context)
	{
		g_context->RegisterSchemeHandlerFactory("https", kHost, content);
		CefPostTask(TID_UI, new prefs_task(g_context));
	}
	g_devtools = cfg.devtools;
	g_ready = true;

	const double t1 = now_ms();
	g_has_device = false;
	if (cfg.has_adapter)
		g_has_device = create_device(cfg);
	else
		g_gpu_error = "the renderer has no shared textures (DX8, DX9)";
	if (t1 - t0 > 5000.0)
	{
		HANDLE m = CreateFileW(slow_mark.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, 0, nullptr);
		if (m != INVALID_HANDLE_VALUE)
			CloseHandle(m);
	}
	g_init_report = std::string(verbose ? "a verbose start (the last one was slow; see webui_cef.log), " : "") +
					std::string(t1 - t0 > 5000.0 ? "SLOW: the next start logs CEF verbosely, " : "") +
					"libcef.dll loaded in " + std::to_string(int(load_ms)) + " ms, CefInitialize " +
					std::to_string(int(t1 - t0)) + " ms, the D3D11 device " + std::to_string(int(now_ms() - t1)) +
					" ms, on a thread of its own";
	return true;
}

void cef_thread_main(config cfg)
{
	std::string error;
	if (!init_on_thread(cfg, error))
	{
		g_start_error = error;
		g_start_state = 3;
		return;
	}
	g_start_state = 2;
	{
		// until the end; meanwhile, when the game makes no frames (a load, a long step), the pages paint from here
		std::unique_lock<std::mutex> lock(g_quit_mx);
		int step = 10;
		while (!g_quit)
		{
			g_quit_cv.wait_for(lock, std::chrono::milliseconds(step), [&] { return g_quit || (step == 10 && g_chase); });
			if (g_quit)
				break;
			lock.unlock();
			const double t = now_ms();
			const bool stands = t - g_game_tick.load() > kGameStands;
			if (stands)
				begin_due(t, true);
			g_chase = false;
			if (chase_all(t))
				g_chase = true;
			step = g_chase ? 1 : stands ? 2 : 10;
			lock.lock();
		}
	}
	CefShutdown(); // the thread of CefInitialize
}
} // namespace

bool start(const config& cfg, std::string& error)
{
	if (g_start_state != 0)
		return g_start_state != 3;
	if (!file_exists(cfg.cef_dir + L"\\webui_helper.exe"))
	{
		error = "no webui_helper.exe in the cef folder";
		return false;
	}
	g_start_state = 1;
	{
		std::lock_guard<std::mutex> lock(g_tl_mx);
		g_tl_base = now_ms();
	}
	g_cef_thread = std::thread(cef_thread_main, cfg);
	return true;
}

int start_state() { return g_start_state; }
const char* start_error() { return g_start_error.c_str(); }

paint_mode supported_mode(paint_mode wanted)
{
	if (wanted == paint_gpu && (g_gpu_lost || !(g_has_device && g_gpu.compose)))
		wanted = paint_shared;
	if (wanted == paint_shared && !g_has_device)
		wanted = paint_cpu;
	return wanted;
}

bool take_gpu_lost()
{
	static bool told = false;
	if (!g_gpu_lost || told)
		return false;
	return told = true;
}

bool gpu_loops() { return g_gpu_loop >= kGpuLoop; }

bool take_gpu_restart()
{
	static int seen = 1;
	const int n = g_gpu_launches;
	if (n <= seen || now_ms() - g_gpu_launched_at < kGpuRestart)
		return false;
	seen = n;
	return true;
}

bool shutdown()
{
	while (g_start_state == 1) // quitting while CEF starts: its start ends first
		Sleep(10);
	if (!g_ready)
	{
		if (g_cef_thread.joinable())
			g_cef_thread.join(); // it failed and ended
		return true;
	}
	screen_close();
	if (g_screen_clock.joinable())
		g_screen_clock.join();
	{
		std::lock_guard<std::mutex> lock(g_gpu.mx);
		g_screen = screen_layer();
	}
	for (auto& it : g_views)
		it.second->close();
	g_views.clear();
	{
		std::lock_guard<std::mutex> lock(g_ext_mx);
		g_ext.clear();
	}
	{
		std::unique_lock<std::mutex> lock(g_open_mx);
		if (!g_open_cv.wait_for(lock, std::chrono::seconds(5), [] { return g_open <= 0; }))
			return false; // browsers did not close: CefShutdown would assert; the process ends without it
	}
	{
		std::vector<CefRefPtr<DeferredHandler>> waiting;
		{
			std::lock_guard<std::mutex> lock(g_def_mx);
			for (auto& q : g_def_queue)
				waiting.push_back(q.second);
			for (auto& p : g_def_pending)
				waiting.push_back(p.second);
			g_def_queue.clear();
			g_def_pending.clear();
		}
		for (auto& h : waiting)
			h->complete(503, "text/plain", "webui: the game is quitting");
	}
	g_context = nullptr;
	g_site_context = nullptr;
	{
		std::lock_guard<std::mutex> lock(g_quit_mx);
		g_quit = true;
	}
	g_quit_cv.notify_all();
	if (g_cef_thread.joinable())
		g_cef_thread.join(); // CefShutdown on the thread of CefInitialize
	g_ready = false;
	g_gpu.cb.Reset();
	g_gpu.ps.Reset();
	g_gpu.vs.Reset();
	g_gpu.staging.Reset();
	g_gpu.ctx.Reset();
	g_gpu.dev1.Reset();
	g_gpu.dev.Reset();
	g_has_device = false;
	return true;
}

// the page may show the player of YouTube in a frame ([addon] embeds)
static bool has_player(const std::string& url)
{
	std::lock_guard<std::mutex> lock(g_hosts_mx);
	auto it = g_addon_net.find(addon_of_url(url));
	return it != g_addon_net.end() && it->second.youtube;
}

// g_foreign: more - one such page opens now
static void note_foreign(bool more)
{
	for (auto it = g_views.begin(); it != g_views.end() && !more; ++it)
		more = it->second->is_site() || has_player(url(it->first));
	g_foreign = more;
}

static bool create_view(const std::string& view, const std::string& url, int w, int h, float scale, paint_mode mode,
						int fps, const std::string& site_addon)
{
	if (!g_ready)
		return false;
	destroy(view);

	mode = supported_mode(mode);
	CefRefPtr<View> v = new View(view, w, h, scale, mode);
	v->m_site_addon = site_addon;
	note_foreign(!site_addon.empty() || has_player(url));
	CefWindowInfo wi;
	wi.SetAsWindowless(nullptr); // no parent: CEF makes no windows over the game (menus, dialogs are off anyway)
	wi.shared_texture_enabled = (mode == paint_gpu) ? 1 : 0;
	v->m_ext = g_game_frames.load();
	wi.external_begin_frame_enabled = v->m_ext ? 1 : 0;
	CefBrowserSettings bs;
	fps = fps > 0 ? std::clamp(fps, 1, 240) : 0;
	v->m_fps = fps;
	bs.windowless_frame_rate = v->m_ext ? kExtRate : fps ? fps : g_frame_rate;
	bs.background_color = site_addon.empty() ? CefColorSetARGB(0, 0, 0, 0) : CefColorSetARGB(255, 255, 255, 255);
	CefRefPtr<CefRequestContext> context = site_addon.empty() ? g_context : site_context();
	if (!context && !site_addon.empty())
		return false; // never in the context of the game

	{
		std::lock_guard<std::mutex> lock(g_open_mx);
		++g_open;
	}
	if (!CefBrowserHost::CreateBrowser(wi, v, url, bs, nullptr, context))
	{
		browser_gone();
		return false;
	}
	g_views[view] = v;
	if (v->m_ext)
	{
		std::lock_guard<std::mutex> lock(g_ext_mx);
		g_ext.push_back(v);
	}
	return true;
}

bool create(const std::string& view, const std::string& url, int w, int h, float scale, paint_mode mode, int fps)
{
	return create_view(view, url, w, h, scale, mode, fps, std::string());
}

bool site_known(const std::string& kind) { return find_site(kind) != nullptr; }

bool create_site(const std::string& view, const std::string& kind, const std::string& query, const std::string& addon,
				 int w, int h, float scale, paint_mode mode, int fps)
{
	const site_def* s = find_site(kind);
	if (!s || addon.empty())
		return false;
	return create_view(view, site_url(*s, query), w, h, scale, mode, fps, addon);
}

bool site_go(const std::string& view, const std::string& what, const std::string& kind, const std::string& query)
{
	CefRefPtr<View> v = find(view);
	CefRefPtr<CefBrowser> b = v && v->is_site() ? v->browser() : nullptr;
	if (!b)
		return false;
	const site_def* s = find_site(kind);
	if (what == "back")
		b->GoBack();
	else if (what == "forward")
		b->GoForward();
	else if (what == "reload")
		b->Reload();
	else if (what == "stop")
		b->StopLoad();
	else if (what == "home" && s)
		b->GetMainFrame()->LoadURL(site_url(*s, query));
	else
		return false;
	v->dirty();
	return true;
}

void site_sleep(const std::string& view, bool sleep)
{
	CefRefPtr<View> v = find(view);
	CefRefPtr<CefBrowser> b = v && v->is_site() ? v->browser() : nullptr;
	if (!b)
		return;
	b->GetHost()->SetAudioMuted(sleep);
	if (sleep) // the player starts it again itself
		b->GetMainFrame()->ExecuteJavaScript("document.querySelectorAll('video,audio').forEach(m=>m.pause())", CefString(), 0);
}

#ifdef WEBUI_BENCH // tools\tests\webui_cef only: a look inside a site
void bench_js(const std::string& view, const std::string& code)
{
	CefRefPtr<View> v = find(view);
	if (CefRefPtr<CefBrowser> b = v ? v->browser() : nullptr)
		b->GetMainFrame()->ExecuteJavaScript(code, CefString(), 0);
}
// what may give a page its frames back: 1 - hidden and shown to Chromium, 2 - a picture asked; 3 - takes them away
void bench_host(const std::string& view, int what)
{
	CefRefPtr<CefBrowserHost> h = host_of(view);
	if (!h)
		return;
	if (what == 1)
		h->WasHidden(true), h->WasHidden(false);
	else if (what == 3)
		h->WasHidden(true);
	else
		h->Invalidate(PET_VIEW);
}
#endif

bool site_fullscreen(const std::string& view)
{
	CefRefPtr<View> v = find(view);
	return v && v->m_fullscreen.load();
}

void site_exit_fullscreen(const std::string& view)
{
	CefRefPtr<View> v = find(view);
	if (CefRefPtr<CefBrowser> b = v && v->is_site() ? v->browser() : nullptr)
	{
		b->GetHost()->ExitFullscreen(false);
		v->dirty();
	}
}

void set_game_frames(bool on) { g_game_frames = on; }

bool game_frames(const std::string& view)
{
	CefRefPtr<View> v = find(view);
	return v && v->m_ext;
}

void begin_frames()
{
	const double t = now_ms();
	g_game_tick = t;
	begin_due(t, false);
	for (auto& it : g_views)
		if (it.second->m_ext && !it.second->is_site())
			it.second->watch(t);
	if (g_chase)
		g_quit_cv.notify_all();
}

static void screen_clock_main(CefRefPtr<View> v)
{
	SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_ABOVE_NORMAL); // it only asks; the load takes all the cores
	double last = 0;
	while (g_screen_on)
	{
		const double t = now_ms();
		if (FAILED(DwmFlush()) || now_ms() - t < 1.0)
			Sleep(4); // no compositor to wait for (a remote session, the display is off)
		const double t1 = now_ms();
		if (t1 - last < 12.0)
			continue; // a fast display: each second or third of its frames
		last = t1;
		v->begin(t1);
	}
}

bool screen_open(const std::string& view, void* hwnd, bool now)
{
	screen_close();
	CefRefPtr<View> v = find(view);
	if (!v || !v->m_ext || v->mode() != paint_gpu || !hwnd)
		return false;
	if (g_screen_clock.joinable())
		g_screen_clock.join(); // of the last time: it is over
	{
		std::lock_guard<std::mutex> lock(g_gpu.mx);
		if (!g_screen.open(HWND(hwnd), v.get()))
			return false;
	}
	if (now)
		v->show_last();
	v->m_screen = true;
	g_screen_on = true;
	g_screen_clock = std::thread(screen_clock_main, v);
	return true;
}

void screen_close()
{
	g_screen_on = false;
	for (auto& it : g_views)
		it.second->m_screen = false;
	std::lock_guard<std::mutex> lock(g_gpu.mx);
	if (g_screen.owner)
		g_screen.close();
}

screen_info screen()
{
	std::lock_guard<std::mutex> lock(g_gpu.mx);
	return g_screen.info;
}

void invalidate(const std::string& view)
{
	if (CefRefPtr<View> v = find(view))
		v->dirty();
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
		host->Invalidate(PET_VIEW);
}

bool text_input(const std::string& view)
{
	CefRefPtr<View> v = find(view);
	return v && v->m_text_input.load();
}

void set_frame_rate(const std::string& view, int fps)
{
	CefRefPtr<View> v = find(view);
	if (!v)
		return;
	fps = fps > 0 ? std::clamp(fps, 1, 240) : 0;
	v->m_fps = fps;
	if (v->m_ext)
		return; // due() keeps the rate
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
		host->SetWindowlessFrameRate(fps ? fps : g_frame_rate);
}

void destroy(const std::string& view)
{
	auto it = g_views.find(view);
	if (it == g_views.end())
		return;
	if (it->second->m_screen.load())
		screen_close();
	it->second->close();
	{
		std::lock_guard<std::mutex> lock(g_ext_mx);
		g_ext.erase(std::remove(g_ext.begin(), g_ext.end(), it->second), g_ext.end());
	}
	g_views.erase(it);
}

bool exists(const std::string& view) { return g_views.count(view) != 0; }

paint_mode mode(const std::string& view)
{
	CefRefPtr<View> v = find(view);
	return v ? v->mode() : paint_cpu;
}

void resize(const std::string& view, int w, int h, float scale)
{
	CefRefPtr<View> v = find(view);
	if (!v)
		return;
	const bool scale_changed = v->set_size(w, h, scale);
	if (CefRefPtr<CefBrowserHost> host = v->host())
	{
		if (scale_changed)
			host->NotifyScreenInfoChanged();
		host->WasResized();
		v->dirty();
	}
}

void navigate(const std::string& view, const std::string& url)
{
	CefRefPtr<View> v = find(view);
	CefRefPtr<CefBrowser> b = v ? v->browser() : nullptr;
	if (b)
	{
		v->m_engine_nav = true;
		note_foreign(has_player(url));
		if (CefRefPtr<CefFrame> f = b->GetMainFrame())
			f->LoadURL(url);
	}
}

void reload(const std::string& view)
{
	CefRefPtr<View> v = find(view);
	CefRefPtr<CefBrowser> b = v ? v->browser() : nullptr;
	if (b)
	{
		v->m_engine_nav = true;
		b->ReloadIgnoreCache();
	}
}

std::string url(const std::string& view)
{
	CefRefPtr<View> v = find(view);
	CefRefPtr<CefBrowser> b = v ? v->browser() : nullptr;
	CefRefPtr<CefFrame> f = b ? b->GetMainFrame() : nullptr;
	return f ? f->GetURL().ToString() : std::string();
}

void execute(const std::string& view, const std::string& js)
{
	CefRefPtr<View> v = find(view);
	CefRefPtr<CefBrowser> b = v ? v->browser() : nullptr;
	CefRefPtr<CefFrame> f = b ? b->GetMainFrame() : nullptr;
	if (f && is_webui_url(f->GetURL().ToString())) // only into a page of the game
	{
		f->ExecuteJavaScript(js, "", 0);
		v->dirty();
	}
}

void send(const std::string& view, const std::string& json)
{
	CefRefPtr<View> v = find(view);
	CefRefPtr<CefBrowser> b = v ? v->browser() : nullptr;
	CefRefPtr<CefFrame> f = b ? b->GetMainFrame() : nullptr;
	if (!f)
		return;
	// the helper delivers it to window.webui of the main frame, only if that frame is a page of https://webui.local/
	CefRefPtr<CefProcessMessage> msg = CefProcessMessage::Create("webui.recv");
	msg->GetArgumentList()->SetString(0, json);
	f->SendProcessMessage(PID_RENDERER, msg);
	v->dirty();
}

void devtools(const std::string& view)
{
	CefRefPtr<CefBrowserHost> host = host_of(view);
	if (!host)
		return;
	CefWindowInfo wi;
	wi.SetAsPopup(nullptr, "webui devtools: " + view);
	host->ShowDevTools(wi, nullptr, CefBrowserSettings(), CefPoint());
}

void mouse_move(const std::string& view, int x, int y, int mods, bool leave)
{
	if (CefRefPtr<View> v = find(view))
		v->dirty(2); // hover
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
	{
		CefMouseEvent e;
		e.x = x;
		e.y = y;
		e.modifiers = cef_modifiers(mods);
		host->SendMouseMoveEvent(e, leave);
	}
}

void mouse_click(const std::string& view, int x, int y, mouse_button b, bool up, int clicks, int mods)
{
	if (CefRefPtr<View> v = find(view))
		v->input_sent();
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
	{
		CefMouseEvent e;
		e.x = x;
		e.y = y;
		e.modifiers = cef_modifiers(mods);
		const cef_mouse_button_type_t t = (b == mb_left) ? MBT_LEFT : (b == mb_right) ? MBT_RIGHT : MBT_MIDDLE;
		host->SendMouseClickEvent(e, t, up, std::max(1, clicks));
	}
}

void mouse_wheel(const std::string& view, int x, int y, int dx, int dy, int mods)
{
	if (CefRefPtr<View> v = find(view))
		v->input_sent();
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
	{
		CefMouseEvent e;
		e.x = x;
		e.y = y;
		e.modifiers = cef_modifiers(mods);
		host->SendMouseWheelEvent(e, dx, dy);
	}
}

void key(const std::string& view, int vk, int scan, bool up, int mods)
{
	if (CefRefPtr<View> v = find(view))
		v->input_sent();
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
	{
		CefKeyEvent e;
		e.type = up ? KEYEVENT_KEYUP : KEYEVENT_RAWKEYDOWN;
		e.windows_key_code = vk;
		// as the lParam of WM_KEYDOWN / WM_KEYUP
		e.native_key_code = 1 | ((scan & 0xFF) << 16) | ((scan & 0x100) ? (1 << 24) : 0) |
							(up ? int(0xC0000000) : 0);
		e.modifiers = cef_modifiers(mods);
		e.is_system_key = 0;
		host->SendKeyEvent(e);
	}
}

void key_char(const std::string& view, wchar_t c, int mods)
{
	if (CefRefPtr<View> v = find(view))
		v->input_sent();
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
	{
		CefKeyEvent e;
		e.type = KEYEVENT_CHAR;
		e.windows_key_code = c;
		e.character = c;
		e.unmodified_character = c;
		e.modifiers = cef_modifiers(mods);
		host->SendKeyEvent(e);
	}
}

void focus(const std::string& view, bool on)
{
	if (CefRefPtr<View> v = find(view))
		v->dirty();
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
		host->SetFocus(on);
}

bool latch(const std::string& view, unsigned delivered_seq, bool hold)
{
	CefRefPtr<View> v = find(view);
	return v ? v->latch(delivered_seq, hold) : false;
}

void set_hidden(const std::string& view, bool hidden)
{
	if (CefRefPtr<View> v = find(view))
	{
		const bool was = v->m_hidden.exchange(hidden);
		v->m_input_at = 0.0; // an input before the hide or the show is not timed
		if (v->m_ext)
		{
			if (was != hidden)
				v->tell_hidden(hidden);
			if (!hidden)
				v->dirty();
			return; // no frames, no requestAnimationFrame; what it painted stays, so it is shown at once
		}
	}
	if (CefRefPtr<CefBrowserHost> host = host_of(view))
		host->WasHidden(hidden); // no frames, no requestAnimationFrame, timers throttled
}

bool frame(const std::string& view, frame_info& f)
{
	CefRefPtr<View> v = find(view);
	return v ? v->frame(f) : false;
}

void taken(const std::string& view, unsigned version, unsigned us)
{
	if (CefRefPtr<View> v = find(view))
		v->taken(version, us);
}

void main_stats(const std::string& view, unsigned& frames, double& ms, double& ms_max, bool reset)
{
	frames = 0;
	ms = ms_max = 0;
	if (CefRefPtr<View> v = find(view))
		v->main_stats(frames, ms, ms_max, reset);
}

void stats(const std::string& view, view_stats& s, bool reset)
{
	s = view_stats();
	if (CefRefPtr<View> v = find(view))
		v->stats(s, reset);
}

bool poll(event& e)
{
	std::lock_guard<std::mutex> lock(g_events_mx);
	if (g_events.empty())
		return false;
	e = std::move(g_events.front());
	g_events.pop_front();
	g_events_bytes -= std::min(g_events_bytes, e.data.size() + e.url.size());
	return true;
}

const char* gpu_error() { return g_has_device && g_gpu.compose ? "" : g_gpu_error.c_str(); }

void set_file(const std::string& path, const std::string& data)
{
	std::lock_guard<std::mutex> lock(g_files_mx);
	if (data.empty())
		g_files.erase(norm_path(path));
	else
		g_files[norm_path(path)] = data;
}

void set_page_extra(const std::string& path, const std::string& html)
{
	std::lock_guard<std::mutex> lock(g_files_mx);
	if (html.empty())
		g_extras.erase(norm_path(path));
	else
		g_extras[norm_path(path)] = html;
}

void clear_page_extras()
{
	std::lock_guard<std::mutex> lock(g_files_mx);
	g_extras.clear();
}

std::string addon_of_url(const std::string& url) { return addon_of(url); }

const char* init_report() { return g_init_report.c_str(); }

bool start_painted() { return g_tl_painted.load(); }

std::string start_timeline()
{
	std::lock_guard<std::mutex> lock(g_tl_mx);
	return g_tl;
}

void set_allowed_hosts(const std::map<std::string, net_rule>& addon_rules)
{
	std::lock_guard<std::mutex> lock(g_hosts_mx);
	g_addon_net = addon_rules;
}

void add_deferred(const std::string& prefix)
{
	std::lock_guard<std::mutex> lock(g_def_mx);
	g_def_prefixes.push_back(norm_path(prefix));
}

bool poll_request(unsigned& id, std::string& path)
{
	std::lock_guard<std::mutex> lock(g_def_mx);
	if (g_def_queue.empty())
		return false;
	auto q = g_def_queue.front();
	g_def_queue.pop_front();
	id = q.first;
	path = q.second->path();
	g_def_pending[id] = q.second;
	return true;
}

void complete_request(unsigned id, int status, const std::string& mime, std::string data)
{
	CefRefPtr<DeferredHandler> h;
	{
		std::lock_guard<std::mutex> lock(g_def_mx);
		auto it = g_def_pending.find(id);
		if (it == g_def_pending.end())
			return;
		h = it->second;
		g_def_pending.erase(it);
	}
	h->complete(status, mime, std::move(data));
}
} // namespace webui_backend
