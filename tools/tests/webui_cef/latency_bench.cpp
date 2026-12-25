// From the data of the game to the pixels of a page, without the game (README.md): a loop of game frames sends a number
// each frame, the page puts it into the color of a corner pixel, OnAcceleratedPaint reads that pixel.
//   latency_bench <cef_dir> [game=<fps>] [cpu=<ms>] [gpu=<ms>] [n=<frames>] [w=<px> h=<px>] [pad=<KB>] [wake=<n>] [cases=<name,name...>]
// game - the frame rate of the loop; cpu - from the start of a game frame to its UI (where a late latch looks);
// gpu - the load of the game on the GPU each frame. Cases: see kCases.
#include <windows.h>
#include <mmsystem.h>
#include <d3d11_4.h>
#include <d3dcompiler.h>
#include <wrl/client.h>
#include <algorithm>
#include <atomic>
#include <cstdio>
#include <mutex>
#include <string>
#include <vector>
#include "include/cef_app.h"
#include "include/cef_browser.h"
#include "include/cef_client.h"
#include "include/cef_command_line.h"
#include "include/cef_request_context.h"
#include "include/cef_scheme.h"
#include "include/cef_stream.h"
#include "include/wrapper/cef_stream_resource_handler.h"
#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "d3dcompiler.lib")
#pragma comment(lib, "winmm.lib")
using Microsoft::WRL::ComPtr;

static double now() { static const double f = [] { LARGE_INTEGER x; QueryPerformanceFrequency(&x); return 1000.0 / double(x.QuadPart); }(); LARGE_INTEGER t; QueryPerformanceCounter(&t); return t.QuadPart * f; }
static void until(double t) { while (t - now() > 2.0) Sleep(1); while (now() < t) YieldProcessor(); }
static double pct(std::vector<double> v, double p) { if (v.empty()) return -1; std::sort(v.begin(), v.end()); return v[size_t(p * (v.size() - 1))]; }

#include "gpu_load.h"

struct test_case { const char* name; int fps; bool external; bool late; bool raf; bool heavy; };
static const test_case kCases[] = {
	{"now60",       60,  false, false, false, false},	// as the engine now: CEF's own clock, the latch at the start of a frame
	{"timer120",    120, false, false, false, false},
	{"timer240",    240, false, false, false, false},
	{"timer240late",240, false, true,  false, false},
	{"ext",         240, true,  false, false, false},	// a BeginFrame from the game right after the data
	{"extlate",     240, true,  true,  false, false},	// ... and the latch just before the UI is drawn
	{"extlateraf",  240, true,  true,  true,  false},	// the page applies the data in requestAnimationFrame
	{"now60heavy",  60,  false, false, false, true},	// a page of 600 cells, 30 of them change with each message
	{"extlateheavy",240, true,  true,  false, true},
};

static const char* kPage =
	"<!doctype html><html><body style='margin:0;background:transparent;overflow:hidden'>"
	"<div id=t style='position:fixed;left:0;top:0;width:4px;height:4px;background:rgb(0,0,0);z-index:9'></div>"
	"<div id=v style='position:fixed;left:40px;top:40px;font:40px sans-serif;color:#fff'>0</div><div id=g style='display:grid;"
	"grid-template-columns:repeat(30,40px);gap:2px;padding:100px 20px'></div><script>"
	"const q=new URLSearchParams(location.search),raf=q.get('raf')==1,heavy=q.get('heavy')==1;const c=[];"
	"if(heavy)for(let i=0;i<600;i++){const e=document.createElement('div');e.style.cssText='height:40px;border-radius:6px;"
	"background:linear-gradient(#345,#123);box-shadow:0 2px 6px #000;color:#cde;font:12px sans-serif';e.textContent=i;g.append(e);c.push(e)}"
	"let want=0;function put(n){t.style.background='rgb('+(n>>16&255)+','+(n>>8&255)+','+(n&255)+')';v.textContent=n;"
	"if(heavy)for(let i=0;i<30;i++)c[(n*30+i)%600].textContent=n+i}"
	"webui.on(m=>{webui.send({n:m.n});if(raf){if(!want)requestAnimationFrame(()=>{put(want);want=0});want=m.n}else put(m.n)});"
	"webui.send({n:-1});</script></body></html>";

static ComPtr<ID3D11Device1> g_dev;
static ComPtr<ID3D11DeviceContext> g_ctx;
static ComPtr<ID3D11Texture2D> g_staging;
static HANDLE g_ctx_up;

static std::string g_sw; // sw=<switch>,<switch>: more switches of Chromium

class App : public CefApp, public CefBrowserProcessHandler
{
public:
	CefRefPtr<CefBrowserProcessHandler> GetBrowserProcessHandler() override { return this; }
	void OnBeforeCommandLineProcessing(const CefString& type, CefRefPtr<CefCommandLine> cl) override
	{
		if (!type.empty()) return;
		for (const char* s : {"disable-extensions", "disable-component-update", "disable-background-networking", "disable-default-apps", "disable-sync", "no-first-run", "disable-threaded-scrolling", "dns-prefetch-disable", "no-proxy-server"})
			cl->AppendSwitch(s);
		for (size_t p = 0; p < g_sw.size();) { const size_t e = std::min(g_sw.find(',', p), g_sw.size()); cl->AppendSwitch(g_sw.substr(p, e - p)); p = e + 1; }
		cl->AppendSwitchWithValue("disable-features", "MediaRouter,DialMediaRouteProvider,OptimizationHints");
		cl->AppendSwitchWithValue("force-color-profile", "srgb");
	}
	void OnContextInitialized() override { SetEvent(g_ctx_up); }
	IMPLEMENT_REFCOUNTING(App);
};

class PageFactory : public CefSchemeHandlerFactory
{
public:
	CefRefPtr<CefResourceHandler> Create(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>, const CefString&, CefRefPtr<CefRequest>) override
	{
		return new CefStreamResourceHandler("text/html", CefStreamReader::CreateForData((void*)kPage, strlen(kPage)));
	}
	IMPLEMENT_REFCOUNTING(PageFactory);
};

static int g_w = 1920, g_h = 1080, g_pad = 0; // pad: KB more in each message
static int g_wake = 0; // wake=<n>: a hidden page shown n times, instead of the numbers

class Client : public CefClient, public CefLifeSpanHandler, public CefRenderHandler
{
public:
	HANDLE ready = CreateEventW(0, 1, 0, 0), closed = CreateEventW(0, 1, 0, 0);
	CefRefPtr<CefBrowser> b;
	std::mutex mx;
	std::vector<double> painted, replied; // by the number
	std::atomic<int> last{-1}, paints{0};

	CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override { return this; }
	CefRefPtr<CefRenderHandler> GetRenderHandler() override { return this; }
	void OnAfterCreated(CefRefPtr<CefBrowser> x) override { b = x; }
	void OnBeforeClose(CefRefPtr<CefBrowser>) override { b = nullptr; SetEvent(closed); }
	void GetViewRect(CefRefPtr<CefBrowser>, CefRect& r) override { r = CefRect(0, 0, g_w, g_h); }
	void OnPaint(CefRefPtr<CefBrowser>, PaintElementType, const RectList&, const void*, int, int) override {}
	bool OnProcessMessageReceived(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>, CefProcessId, CefRefPtr<CefProcessMessage> m) override
	{
		const double t = now();
		const std::string s = m->GetArgumentList()->GetString(0).ToString();
		const int n = atoi(s.c_str() + s.find(':') + 1);
		if (n < 0) { SetEvent(ready); return true; }
		std::lock_guard<std::mutex> l(mx);
		if (n < int(replied.size()) && !replied[n]) replied[n] = t;
		return true;
	}
	void OnAcceleratedPaint(CefRefPtr<CefBrowser>, PaintElementType type, const RectList&, const CefAcceleratedPaintInfo& info) override
	{
		if (type != PET_VIEW) return;
		ComPtr<ID3D11Texture2D> t;
		if (FAILED(g_dev->OpenSharedResource1(info.shared_texture_handle, IID_PPV_ARGS(&t)))) return;
		D3D11_BOX one = {1, 1, 0, 2, 2, 1};
		g_ctx->CopySubresourceRegion(g_staging.Get(), 0, 0, 0, 0, t.Get(), 0, &one);
		D3D11_MAPPED_SUBRESOURCE m;
		if (FAILED(g_ctx->Map(g_staging.Get(), 0, D3D11_MAP_READ, 0, &m))) return; // waits: the pixels are really there
		const uint32_t p = *(const uint32_t*)m.pData;
		g_ctx->Unmap(g_staging.Get(), 0);
		const int n = int(p & 0xFFFFFF);
		const double at = now();
		++paints;
		std::lock_guard<std::mutex> l(mx);
		for (int i = last + 1; i <= n && i < int(painted.size()); ++i) painted[i] = at;
		if (n < int(painted.size()) && n > last) last = n;
	}
	IMPLEMENT_REFCOUNTING(Client);
};


static void run(const test_case& k, CefRefPtr<CefRequestContext> ctx, int game, double cpu, int frames, gpu_load& gpu)
{
	CefRefPtr<Client> c = new Client();
	c->painted.assign(frames, 0); c->replied.assign(frames, 0);
	CefWindowInfo wi; wi.SetAsWindowless(0); wi.shared_texture_enabled = 1; wi.external_begin_frame_enabled = k.external;
	CefBrowserSettings bs; bs.windowless_frame_rate = k.fps; bs.background_color = CefColorSetARGB(0, 0, 0, 0);
	CefBrowserHost::CreateBrowser(wi, c, std::string("https://webui.local/p.html?raf=") + (k.raf ? "1" : "0") + "&heavy=" + (k.heavy ? "1" : "0"), bs, nullptr, ctx);
	auto begin = [&] { if (k.external && c->b) c->b->GetHost()->SendExternalBeginFrame(); };
	for (int i = 0; i < 1000 && WaitForSingleObject(c->ready, 10) != WAIT_OBJECT_0; ++i) begin();
	for (int i = 0; i < 40; ++i) { begin(); Sleep(16); } // the first frames
	if (!c->b) { printf("%-13s no browser\n", k.name); return; }
	if (g_wake)
	{
		// hidden as the engine hides a window of the menu (WasHidden: no compositor frames), or only left without BeginFrames
		for (const bool soft : {false, true})
		{
			if (soft && !k.external) continue;
			std::vector<double> v;
			for (int i = 0; i < g_wake; ++i)
			{
				if (!soft) c->b->GetHost()->WasHidden(true);
				Sleep(i & 1 ? 700 : 150);
				const int n = c->last + 1;
				const double w0 = now();
				if (!soft) c->b->GetHost()->WasHidden(false);
				CefRefPtr<CefProcessMessage> m = CefProcessMessage::Create("webui.recv");
				m->GetArgumentList()->SetString(0, "{\"n\":" + std::to_string(n) + "}");
				c->b->GetMainFrame()->SendProcessMessage(PID_RENDERER, m);
				double next = w0;
				while (c->last < n && now() - w0 < 2000)
				{
					if (now() >= next) { begin(); next += 1000.0 / game; }
					Sleep(1);
				}
				v.push_back(c->last < n ? 2000 : c->painted[n] - w0);
			}
			printf("%-13s %s: shown -> its new pixels %5.1f/%5.1f/%5.1f ms\n", k.name, soft ? "kept warm (no BeginFrames)" : "WasHidden", pct(v, .5), pct(v, .95), pct(v, 1));
			fflush(stdout);
		}
		c->b->GetHost()->CloseBrowser(true);
		for (int i = 0; i < 500 && WaitForSingleObject(c->closed, 10) != WAIT_OBJECT_0; ++i) begin();
		return;
	}
	const double P = 1000.0 / game;
	std::vector<double> sent(frames), shown(frames, 0), behind;
	std::vector<int> count(6, 0);
	int seen = -1; const int paints0 = c->paints;
	double t = now() + 5, call = 0;
	const double t0 = t;
	for (int i = 0; i < frames + 30; ++i, t = std::max(t + P, now()))
	{
		until(t);
		auto latch = [&] {
			const int n = c->last;
			const double at = now();
			for (int j = seen + 1; j <= n; ++j) { shown[j] = at - sent[j]; behind.push_back(i - j); ++count[std::min(i - j, 5)]; }
			seen = std::max(seen, n);
		};
		if (!k.late) latch();
		const double w = now();
		if (i < frames)
		{
			CefRefPtr<CefProcessMessage> m = CefProcessMessage::Create("webui.recv");
			char s[200]; sprintf_s(s, "{\"n\":%d,\"hp\":0.73,\"ammo\":[30,90],\"pos\":[1.5,2.5,3.5],\"weapon\":\"wpn_ak74\"}", i);
			std::string js = s;
			if (g_pad) // items of an inventory
			{
				js.back() = ',';
				js += "\"items\":[";
				for (int k = 0; js.size() < size_t(g_pad) * 1024; ++k) js += (k ? "," : "") + std::string("{\"id\":") + std::to_string(20000 + k) + ",\"section\":\"ammo_5.45x39_fmj\",\"condition\":0.87,\"x\":3,\"y\":7,\"weight\":0.33}";
				js += "]}";
			}
			m->GetArgumentList()->SetString(0, js);
			sent[i] = now();
			c->b->GetMainFrame()->SendProcessMessage(PID_RENDERER, m);
		}
		begin();
		call += now() - w;
		gpu.frame();
		until(t + cpu);
		if (k.late) latch();
	}
	const double secs = (now() - t0) / 1000;
	std::vector<double> lat, rtt, sh; int lost = 0;
	{
		std::lock_guard<std::mutex> l(c->mx);
		for (int i = 0; i < frames; ++i) { if (c->painted[i]) lat.push_back(c->painted[i] - sent[i]); if (c->replied[i]) rtt.push_back(c->replied[i] - sent[i]); if (i <= seen) sh.push_back(shown[i]); else ++lost; }
	}
	double avg = 0; for (double x : behind) avg += x; if (!behind.empty()) avg /= behind.size();
	printf("%-13s to js and back %4.1f/%4.1f | to pixels %5.1f/%5.1f/%5.1f | in the UI after %5.1f/%5.1f ms, frames behind %.2f (0:%d 1:%d 2:%d 3:%d 4:%d 5+:%d) | %3.0f paints/s, calls %.3f ms%s\n",
		k.name, pct(rtt, .5), pct(rtt, .95), pct(lat, .5), pct(lat, .95), pct(lat, 1), pct(sh, .5), pct(sh, .95), avg, count[0], count[1], count[2], count[3], count[4], count[5],
		(c->paints - paints0) / secs, call / (frames + 30), lost ? (" LOST " + std::to_string(lost)).c_str() : "");
	fflush(stdout);
	c->b->GetHost()->CloseBrowser(true);
	for (int i = 0; i < 500 && WaitForSingleObject(c->closed, 10) != WAIT_OBJECT_0; ++i) begin();
}

int wmain(int argc, wchar_t** argv)
{
	if (argc < 2) { printf("latency_bench <cef_dir> [game=] [cpu=] [gpu=] [n=] [w= h=] [cases=]\n"); return 2; }
	const std::wstring cef = argv[1];
	int game = 60, n = 240; double cpu = 8, gpu_ms = 0; std::string cases;
	for (int i = 2; i < argc; ++i)
	{
		std::string a; for (const wchar_t* p = argv[i]; *p; ++p) a += char(*p);
		const std::string v = a.substr(a.find('=') + 1);
		if (a.rfind("game=", 0) == 0) game = atoi(v.c_str());
		else if (a.rfind("cpu=", 0) == 0) cpu = atof(v.c_str());
		else if (a.rfind("gpu=", 0) == 0) gpu_ms = atof(v.c_str());
		else if (a.rfind("n=", 0) == 0) n = atoi(v.c_str());
		else if (a.rfind("w=", 0) == 0) g_w = atoi(v.c_str());
		else if (a.rfind("h=", 0) == 0) g_h = atoi(v.c_str());
		else if (a.rfind("pad=", 0) == 0) g_pad = atoi(v.c_str());
		else if (a.rfind("sw=", 0) == 0) g_sw = v;
		else if (a.rfind("wake=", 0) == 0) g_wake = atoi(v.c_str());
		else if (a.rfind("cases=", 0) == 0) cases = "," + v + ",";
	}
	timeBeginPeriod(1);
	g_ctx_up = CreateEventW(0, 1, 0, 0);
	if (!LoadLibraryExW((cef + L"\\libcef.dll").c_str(), 0, LOAD_WITH_ALTERED_SEARCH_PATH)) { printf("no libcef %lu\n", GetLastError()); return 1; }
	ComPtr<ID3D11Device> d;
	if (FAILED(D3D11CreateDevice(0, D3D_DRIVER_TYPE_HARDWARE, 0, D3D11_CREATE_DEVICE_BGRA_SUPPORT, 0, 0, D3D11_SDK_VERSION, &d, 0, &g_ctx)) || FAILED(d.As(&g_dev))) { printf("no D3D11\n"); return 1; }
	D3D11_TEXTURE2D_DESC sd = {1, 1, 1, 1, DXGI_FORMAT_B8G8R8A8_UNORM, {1, 0}, D3D11_USAGE_STAGING, 0, D3D11_CPU_ACCESS_READ, 0};
	d->CreateTexture2D(&sd, 0, &g_staging);
	gpu_load gpu; if (gpu_ms > 0 && !gpu.init(gpu_ms)) { printf("no gpu load\n"); return 1; }

	CefMainArgs args(GetModuleHandleW(0)); CefSettings s;
	s.no_sandbox = 1; s.multi_threaded_message_loop = 1; s.windowless_rendering_enabled = 1;
	CefString(&s.browser_subprocess_path).FromWString(cef + L"\\webui_helper.exe");
	CefString(&s.resources_dir_path).FromWString(cef); CefString(&s.locales_dir_path).FromWString(cef + L"\\locales");
	wchar_t tmp[MAX_PATH]; GetModuleFileNameW(0, tmp, MAX_PATH);
	CefString(&s.root_cache_path).FromWString(std::wstring(tmp) + L"_profile");
	CefString(&s.log_file).FromWString(std::wstring(tmp) + L"_cef.log"); s.log_severity = LOGSEVERITY_WARNING;
	if (!CefInitialize(args, s, new App(), nullptr)) { printf("CefInitialize failed\n"); return 1; }
	WaitForSingleObject(g_ctx_up, 60000);
	{
		CefRefPtr<CefRequestContext> ctx = CefRequestContext::CreateContext(CefRequestContext::GetGlobalContext(), nullptr);
		ctx->RegisterSchemeHandlerFactory("https", "webui.local", new PageFactory());
		printf("game %d fps, UI drawn %.1f ms after the start of a frame, %dx%d, %d numbers; ms p50/p95(/max)\n", game, cpu, g_w, g_h, n);
		for (const test_case& k : kCases)
			if (cases.empty() || cases.find("," + std::string(k.name) + ",") != std::string::npos) run(k, ctx, game, cpu, n, gpu);
	}
	CefShutdown();
	return 0;
}
