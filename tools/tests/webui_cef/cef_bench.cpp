// The start of CEF outside the game, with the settings and the switches of webui_backend_cef.cpp (init_on_thread).
//   cef_bench <cef_dir> <cache_dir|-> [prep=none|read|image|keep|few] [sw=<switch[=v]>]... [nopage] [kill=renderer|gpu] [eat=<MB>] [wait=<s>]
//              [pages=<N>] [busy=<ms>]
//   cef_bench busy <kb per read> <threads>    random unbuffered reads of the game's archives (a busy disk), until killed
// One line: the ms of each step from the start of the process; the counters of the disk (ours and Defender's).
// pages=<N>: N pages of https://webui.local/ in one request context (as the game's views), each animating every frame;
//   page 0 is busy for <busy> ms once a second (a heavy inventory). Prints the processes by type with their private
//   memory, the first frame of each page, the gaps between the frames of the others while page 0 is busy; with
//   kill=renderer then: how many pages lost their process and came back
// wait=<s>: a pause after the prep (the game loads its menu meanwhile)
// eat=<MB>: after the prep that much memory is taken and touched (the game loading its menu), kept during the start:
//   what of the prep survives it
// kill=renderer|gpu: after the first frame the page or the GPU process is killed, and the line says what came back:
//   terminated (OnRenderProcessTerminated), reload, a frame after it (repaint) or none in 5 s (NO_REPAINT), then an
//   Invalidate of the view and a frame after that (invalidated_paint) or none (NO_PAINT_AFTER_INVALIDATE)
#include <windows.h>
#include <psapi.h>
#include <cstdio>
#include <string>
#include <vector>
#include <map>
#include <atomic>
#include <mutex>
#include "include/cef_app.h"
#include "include/cef_browser.h"
#include "include/cef_client.h"
#include "include/cef_command_line.h"
#include "include/cef_request_handler.h"
#include "include/cef_request_context.h"
#include "include/cef_scheme.h"
#include "include/cef_stream.h"
#include "include/wrapper/cef_stream_resource_handler.h"
#include <algorithm>
#include <tlhelp32.h>
#include <winternl.h>

static double now() { static LARGE_INTEGER f = [] { LARGE_INTEGER x; QueryPerformanceFrequency(&x); return x; }(); LARGE_INTEGER t; QueryPerformanceCounter(&t); return t.QuadPart * 1000.0 / f.QuadPart; }
static double T0;
static std::mutex mx;
static std::string steps;
static void mark(const std::string& n) { const double t = now() - T0; std::lock_guard<std::mutex> l(mx); char b[160]; sprintf_s(b, " %s=%.0f", n.c_str(), t); steps += b; }
static HANDLE painted, ctx_up;
static std::vector<std::pair<std::string, std::string>> extra;

class App : public CefApp, public CefBrowserProcessHandler
{
public:
	CefRefPtr<CefBrowserProcessHandler> GetBrowserProcessHandler() override { return this; }
	void OnBeforeCommandLineProcessing(const CefString& type, CefRefPtr<CefCommandLine> cl) override
	{
		if (!type.empty()) return;
		mark("cmdline");
		cl->AppendSwitchWithValue("autoplay-policy", "no-user-gesture-required");
		for (const char* s : {"disable-extensions", "disable-component-update", "disable-background-networking", "disable-default-apps", "disable-sync", "no-first-run", "disable-threaded-scrolling", "dns-prefetch-disable", "no-proxy-server"})
			cl->AppendSwitch(s);
		std::string df = "MediaRouter,DialMediaRouteProvider,OptimizationHints";
		for (auto& e : extra) if (e.first == "disable-features") df += "," + e.second;
		cl->AppendSwitchWithValue("disable-features", df);
		cl->AppendSwitchWithValue("force-color-profile", "srgb");
		cl->AppendSwitchWithValue("force-webrtc-ip-handling-policy", "disable_non_proxied_udp");
		cl->AppendSwitchWithValue("webrtc-ip-handling-policy", "disable_non_proxied_udp");
		for (auto& e : extra) if (e.first != "disable-features") { if (e.second.empty()) cl->AppendSwitch(e.first); else cl->AppendSwitchWithValue(e.first, e.second); }
	}
	void OnContextInitialized() override { mark("ctx"); SetEvent(ctx_up); }
	void OnBeforeChildProcessLaunch(CefRefPtr<CefCommandLine> cl) override
	{
		std::string t = cl->GetSwitchValue("type").ToString();
		const std::string u = cl->GetSwitchValue("utility-sub-type").ToString();
		if (!u.empty()) t = u.substr(0, u.find('.'));
		mark("launch:" + t);
	}
	IMPLEMENT_REFCOUNTING(App);
};
class Client : public CefClient, public CefLifeSpanHandler, public CefRenderHandler, public CefLoadHandler, public CefRequestHandler
{
public:
	std::atomic<int> paints{0}; HANDLE reloaded = CreateEventW(0, 1, 0, 0);
	double created = 0; std::atomic<double> first_at{0}; std::atomic<bool> timing{false}; std::mutex pm; std::vector<double> at;
	std::atomic<int> terminated{0}; std::string name;
	CefRefPtr<CefRequestHandler> GetRequestHandler() override { return this; }
	void OnRenderProcessTerminated(CefRefPtr<CefBrowser> x, TerminationStatus st, int code, const CefString&) override
	{
		++terminated;
		if (name.empty()) mark("terminated:" + std::to_string(int(st)) + "/" + std::to_string(code));
		x->Reload(); // as the engine does (webui_health::crash)
		if (name.empty()) mark("reload");
		SetEvent(reloaded);
	}
	std::atomic<bool> first{true}; HANDLE closed = CreateEventW(0, 1, 0, 0); CefRefPtr<CefBrowser> b;
	CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override { return this; }
	CefRefPtr<CefRenderHandler> GetRenderHandler() override { return this; }
	CefRefPtr<CefLoadHandler> GetLoadHandler() override { return this; }
	void OnAfterCreated(CefRefPtr<CefBrowser> x) override { b = x; mark("browser"); }
	void OnBeforeClose(CefRefPtr<CefBrowser>) override { b = nullptr; SetEvent(closed); }
	void GetViewRect(CefRefPtr<CefBrowser>, CefRect& r) override { r = CefRect(0, 0, 800, 600); }
	void OnLoadEnd(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>, int) override { mark("loaded"); }
	void paint()
	{
		++paints;
		const double t = now();
		double z = 0; first_at.compare_exchange_strong(z, t);
		if (timing) { std::lock_guard<std::mutex> l(pm); at.push_back(t); }
		if (first.exchange(false)) { if (name.empty()) mark("paint"); SetEvent(painted); }
	}
	void OnPaint(CefRefPtr<CefBrowser>, PaintElementType, const RectList&, const void*, int, int) override { paint(); }
	void OnAcceleratedPaint(CefRefPtr<CefBrowser>, PaintElementType, const RectList&, const CefAcceleratedPaintInfo&) override { paint(); }
	IMPLEMENT_REFCOUNTING(Client);
};

static void read_all(const std::wstring& d)
{
	std::vector<char> buf(1 << 20); WIN32_FIND_DATAW fd; HANDLE h = FindFirstFileW((d + L"\\*").c_str(), &fd);
	if (h == INVALID_HANDLE_VALUE) return;
	do {
		if (fd.cFileName[0] == L'.') continue;
		const std::wstring p = d + L"\\" + fd.cFileName;
		if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) { read_all(p); continue; }
		HANDLE f = CreateFileW(p.c_str(), GENERIC_READ, FILE_SHARE_READ, 0, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, 0);
		if (f == INVALID_HANDLE_VALUE) continue;
		DWORD got; while (ReadFile(f, buf.data(), DWORD(buf.size()), &got, 0) && got) {}
		CloseHandle(f);
	} while (FindNextFileW(h, &fd));
	FindClose(h);
}
static void image_prefetch(const std::wstring& p)
{
	HANDLE f = CreateFileW(p.c_str(), GENERIC_READ | GENERIC_EXECUTE, FILE_SHARE_READ, 0, OPEN_EXISTING, 0, 0);
	if (f == INVALID_HANDLE_VALUE) return;
	if (HANDLE m = CreateFileMappingW(f, 0, PAGE_EXECUTE_READ | SEC_IMAGE, 0, 0, 0)) {
		if (void* v = MapViewOfFile(m, FILE_MAP_READ | FILE_MAP_EXECUTE, 0, 0, 0)) {
			const auto* nt = (IMAGE_NT_HEADERS64*)((char*)v + ((IMAGE_DOS_HEADER*)v)->e_lfanew);
			WIN32_MEMORY_RANGE_ENTRY r{v, nt->OptionalHeader.SizeOfImage};
			PrefetchVirtualMemory(GetCurrentProcess(), 1, &r, 0);
			// the prefetch is asked in the background: touch every page to wait for it
			volatile char s = 0; for (size_t i = 0; i < r.NumberOfBytes; i += 4096) s += ((char*)v)[i];
			UnmapViewOfFile(v);
		}
		CloseHandle(m);
	}
	CloseHandle(f);
}

// every file mapped (the DLLs as images), its pages touched and kept mapped: they stay in memory until the end
static unsigned long long g_kept = 0;
static void keep_file(const std::wstring& p, bool image)
{
	HANDLE f = CreateFileW(p.c_str(), GENERIC_READ | (image ? GENERIC_EXECUTE : 0), FILE_SHARE_READ | FILE_SHARE_DELETE, 0, OPEN_EXISTING, 0, 0);
	if (f == INVALID_HANDLE_VALUE) return;
	LARGE_INTEGER sz{}; GetFileSizeEx(f, &sz);
	HANDLE m = CreateFileMappingW(f, 0, image ? (PAGE_READONLY | SEC_IMAGE) : PAGE_READONLY, 0, 0, 0);
	CloseHandle(f);
	if (!m) return;
	void* v = MapViewOfFile(m, FILE_MAP_READ, 0, 0, 0);
	CloseHandle(m);
	if (!v) return;
	SIZE_T n = SIZE_T(sz.QuadPart);
	if (image) n = ((IMAGE_NT_HEADERS64*)((char*)v + ((IMAGE_DOS_HEADER*)v)->e_lfanew))->OptionalHeader.SizeOfImage;
	// 8 MB at a time: one sequential read after another, waited for
	for (SIZE_T at = 0; at < n; at += 8 << 20) {
		WIN32_MEMORY_RANGE_ENTRY r{(char*)v + at, n - at < (8 << 20) ? n - at : (8 << 20)};
		PrefetchVirtualMemory(GetCurrentProcess(), 1, &r, 0);
		volatile char c = 0; for (SIZE_T i = 0; i < r.NumberOfBytes; i += 4096) c += ((char*)r.VirtualAddress)[i];
	}
	g_kept += n;
}
static void keep(const std::wstring& cef, bool few)
{
	for (const wchar_t* d : {L"libcef.dll", L"chrome_elf.dll", L"d3dcompiler_47.dll", L"dxcompiler.dll", L"webui_helper.exe"}) keep_file(cef + L"\\" + d, true);
	if (!few) for (const wchar_t* d : {L"vk_swiftshader.dll", L"vulkan-1.dll"}) keep_file(cef + L"\\" + d, true);
	for (const wchar_t* d : {L"resources.pak", L"icudtl.dat", L"v8_context_snapshot.bin", L"chrome_100_percent.pak", L"chrome_200_percent.pak", L"locales\\en-US.pak"}) keep_file(cef + L"\\" + d, false);
}

// what the processes did (no admin): hard faults, CPU, bytes read; Defender's and the sum of ours
#include <winternl.h>
struct SPI { ULONG Next, Threads; LARGE_INTEGER WsPrivate; ULONG HardFaults, ThreadsPeak; ULONGLONG Cycles; LARGE_INTEGER Create, User, Kernel; UNICODE_STRING Name; LONG Prio; HANDLE Pid, Parent; ULONG Handles, Session; ULONG_PTR UniqueKey; SIZE_T a[11]; SIZE_T Priv; LARGE_INTEGER RO, WO, OO, RB, WB, OB; };
struct Use { double cpu = 0; unsigned long long hard = 0, rb = 0; };
static void usage(Use& av, Use& me)
{
	static auto q = (NTSTATUS(NTAPI*)(int, void*, ULONG, ULONG*))GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQuerySystemInformation");
	std::vector<char> b(4 << 20); ULONG n = 0;
	while (q(5, b.data(), ULONG(b.size()), &n) == (NTSTATUS)0xC0000004L) b.resize(b.size() * 2);
	const DWORD self = GetCurrentProcessId();
	for (char* p = b.data();;) {
		SPI* i = (SPI*)p; const std::wstring nm = i->Name.Buffer ? std::wstring(i->Name.Buffer, i->Name.Length / 2) : L"";
		Use* u = nm == L"MsMpEng.exe" ? &av : (DWORD(ULONG_PTR(i->Pid)) == self || DWORD(ULONG_PTR(i->Parent)) == self) ? &me : nullptr;
		if (u) { u->cpu += (i->User.QuadPart + i->Kernel.QuadPart) / 1e7; u->hard += i->HardFaults; u->rb += i->RB.QuadPart; }
		if (!i->Next) break; p += i->Next;
	}
}
static void use_line(const char* what, const Use& a0, const Use& m0)
{
	Use a, m; usage(a, m); char b[200];
	sprintf_s(b, " [%s: ours hard=%llu read=%lluMB; AV cpu=%.1fs read=%lluMB]", what, m.hard - m0.hard, (m.rb - m0.rb) >> 20, a.cpu - a0.cpu, (a.rb - a0.rb) >> 20);
	std::lock_guard<std::mutex> l(mx); steps += b;
}

// the child processes of ours: pid -> "renderer", "gpu-process", "utility:network"...
static std::vector<std::pair<DWORD, std::string>> child_types()
{
	typedef NTSTATUS(NTAPI * qip_t)(HANDLE, ULONG, PVOID, ULONG, PULONG);
	static qip_t qip = (qip_t)GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryInformationProcess");
	std::vector<std::pair<DWORD, std::string>> r;
	HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
	PROCESSENTRY32W pe{sizeof(pe)};
	for (BOOL ok = Process32FirstW(snap, &pe); ok; ok = Process32NextW(snap, &pe))
	{
		if (pe.th32ParentProcessID != GetCurrentProcessId()) continue;
		HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pe.th32ProcessID);
		if (!h) continue;
		std::vector<char> b(65536); ULONG n = 0;
		std::string t = "?";
		if (qip(h, 60, b.data(), ULONG(b.size()), &n) == 0)
		{
			const UNICODE_STRING* u = (const UNICODE_STRING*)b.data();
			std::wstring c(u->Buffer, u->Length / 2);
			auto val = [&](const wchar_t* k) { size_t i = c.find(k); if (i == std::wstring::npos) return std::string(); i += wcslen(k); size_t e = c.find_first_of(L" \"", i); std::string o; for (wchar_t ch : c.substr(i, e - i)) o += char(ch); return o; };
			t = val(L"--type=");
			const std::string sub = val(L"--utility-sub-type=");
			if (!sub.empty()) { std::string x = sub.substr(0, sub.find('.')); const size_t d = sub.rfind('.'); t += ":" + (d == std::string::npos ? x : sub.substr(d + 1)); }
		}
		CloseHandle(h);
		r.push_back({pe.th32ProcessID, t});
	}
	CloseHandle(snap);
	return r;
}

static double private_mb(DWORD pid)
{
	HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
	if (!h) return 0;
	PROCESS_MEMORY_COUNTERS_EX m{}; m.cb = sizeof(m);
	const BOOL ok = GetProcessMemoryInfo(h, (PROCESS_MEMORY_COUNTERS*)&m, sizeof(m));
	CloseHandle(h);
	return ok ? m.PrivateUsage / 1048576.0 : 0;
}

// "renderer x3 150MB, gpu-process x1 60MB, ...; all 9 helpers 320MB"
static std::string census()
{
	std::map<std::string, std::pair<int, double>> by;
	double all = 0; int n = 0;
	for (auto& c : child_types()) { const double mb = private_mb(c.first); by[c.second].first++; by[c.second].second += mb; all += mb; ++n; }
	std::string o; char b[160];
	for (auto& it : by) { sprintf_s(b, "%s%s x%d %.0fMB", o.empty() ? "" : ", ", it.first.c_str(), it.second.first, it.second.second); o += b; }
	sprintf_s(b, "; all %d helpers %.0fMB private", n, all); o += b;
	return o;
}

// the page of pages=N: animated every frame; ?busy=<ms>: blocks its main thread that long once a second
static const char* kPage =
	"<!doctype html><html><body style='margin:0;background:#123'><div id=d style='font:40px sans-serif;color:#fff'>0</div>"
	"<script>const q=new URLSearchParams(location.search);const busy=+q.get('busy')||0;let n=0;"
	"function f(){d.textContent=++n;requestAnimationFrame(f)}requestAnimationFrame(f);"
	"if(busy)setInterval(()=>{const t=performance.now();while(performance.now()-t<busy);},1000);</script></body></html>";

class PageFactory : public CefSchemeHandlerFactory
{
public:
	CefRefPtr<CefResourceHandler> Create(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>, const CefString&, CefRefPtr<CefRequest>) override
	{
		return new CefStreamResourceHandler("text/html", CefStreamReader::CreateForData((void*)kPage, strlen(kPage)));
	}
	IMPLEMENT_REFCOUNTING(PageFactory);
};

static double pct(std::vector<double> v, double p) { if (v.empty()) return 0; std::sort(v.begin(), v.end()); return v[size_t(p * (v.size() - 1))]; }

static void run_pages(int n, int busy, const std::wstring& kill)
{
	CefRefPtr<CefRequestContext> ctx = CefRequestContext::CreateContext(CefRequestContext::GetGlobalContext(), nullptr);
	CefRefPtr<PageFactory> f = new PageFactory();
	CefRegisterSchemeHandlerFactory("https", "webui.local", f);
	ctx->RegisterSchemeHandlerFactory("https", "webui.local", f);
	const char* names[] = {"inventory", "menu", "saves", "options", "loading", "pda", "hud", "showcase", "talk", "warm"};
	std::vector<CefRefPtr<Client>> cs;
	const double t0 = now();
	for (int i = 0; i < n; ++i)
	{
		CefRefPtr<Client> c = new Client(); c->name = names[i % 10]; c->created = now();
		CefWindowInfo wi; wi.SetAsWindowless(0); wi.shared_texture_enabled = 1; CefBrowserSettings bs; bs.windowless_frame_rate = 60;
		std::string url = "https://webui.local/" + c->name + ".html";
		if (i == 0 && busy) url += "?busy=" + std::to_string(busy);
		CefBrowserHost::CreateBrowser(wi, c, url, bs, nullptr, ctx);
		cs.push_back(c);
	}
	for (int k = 0; k < 300; ++k) { bool all = true; for (auto& c : cs) if (!c->first_at) all = false; if (all) break; Sleep(50); }
	std::string firsts; char b[200];
	double last = 0;
	for (auto& c : cs) { const double fa = c->first_at; last = std::max(last, fa); sprintf_s(b, " %s=%.0f", c->name.c_str(), fa ? fa - t0 : -1.0); firsts += b; }
	Sleep(1500); // the spare and the late processes up
	printf("  first frames, ms after the first CreateBrowser:%s (the last %.0f)\n", firsts.c_str(), last - t0);
	printf("  processes: %s\n", census().c_str());
	// 4 s of frames: the gaps of the pages other than 0 while page 0 is busy
	for (auto& c : cs) { std::lock_guard<std::mutex> l(c->pm); c->at.clear(); c->timing = true; }
	Sleep(4000);
	std::vector<double> gaps; double worst = 0;
	for (size_t i = 1; i < cs.size(); ++i)
	{
		cs[i]->timing = false; std::lock_guard<std::mutex> l(cs[i]->pm);
		for (size_t k = 1; k < cs[i]->at.size(); ++k) { const double g = cs[i]->at[k] - cs[i]->at[k - 1]; gaps.push_back(g); worst = std::max(worst, g); }
	}
	printf("  the other pages while page 0 is busy %d ms a second: frame gap p50 %.1f, p99 %.1f, max %.0f ms (%zu frames)\n", busy, pct(gaps, .5), pct(gaps, .99), worst, gaps.size());
	if (kill == L"renderer")
	{
		// the process of page 1 (menu): find a renderer and kill one; who lost it, who came back
		auto ch = child_types(); DWORD victim = 0;
		for (auto& c : ch) if (c.second == "renderer") { victim = c.first; break; }
		std::vector<int> before; for (auto& c : cs) before.push_back(c->paints);
		if (HANDLE h = OpenProcess(PROCESS_TERMINATE, 0, victim)) { TerminateProcess(h, 9); CloseHandle(h); }
		Sleep(3000);
		std::string lost; int nlost = 0, back = 0;
		for (auto& c : cs) if (c->terminated) { ++nlost; lost += " " + c->name; if (c->paints > 0) ++back; }
		printf("  killed one renderer: %d pages lost their process (%s); reloaded by each own OnRenderProcessTerminated\n", nlost, lost.c_str());
		std::vector<int> after; for (auto& c : cs) after.push_back(c->paints);
		int painting = 0; for (size_t i = 0; i < cs.size(); ++i) if (cs[i]->paints > before[i]) ++painting;
		printf("  3 s later %d of %d pages paint again\n", painting, int(cs.size()));
	}
	for (auto& c : cs) if (c->b) c->b->GetHost()->CloseBrowser(true);
	for (auto& c : cs) WaitForSingleObject(c->closed, 5000);
}

// the child processes of ours with --type=<type> in the command line
static std::vector<DWORD> children(const wchar_t* type)
{
	typedef NTSTATUS(NTAPI * qip_t)(HANDLE, ULONG, PVOID, ULONG, PULONG);
	static qip_t qip = (qip_t)GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryInformationProcess");
	std::vector<DWORD> r;
	HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
	PROCESSENTRY32W pe{sizeof(pe)};
	for (BOOL ok = Process32FirstW(snap, &pe); ok; ok = Process32NextW(snap, &pe))
	{
		if (pe.th32ParentProcessID != GetCurrentProcessId()) continue;
		HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pe.th32ProcessID);
		if (!h) continue;
		std::vector<char> b(65536); ULONG n = 0;
		if (qip(h, 60 /* ProcessCommandLineInformation */, b.data(), ULONG(b.size()), &n) == 0)
		{
			const UNICODE_STRING* u = (const UNICODE_STRING*)b.data();
			if (std::wstring(u->Buffer, u->Length / 2).find(std::wstring(L"--type=") + type) != std::wstring::npos) r.push_back(pe.th32ProcessID);
		}
		CloseHandle(h);
	}
	CloseHandle(snap);
	return r;
}

static void kill_and_watch(Client* c, const std::wstring& what)
{
	Sleep(500);
	const wchar_t* type = what == L"gpu" ? L"gpu-process" : L"renderer";
	std::vector<DWORD> ps = children(type);
	if (ps.empty()) { mark("NO_CHILD"); return; }
	for (DWORD id : ps) if (HANDLE h = OpenProcess(PROCESS_TERMINATE, 0, id)) { TerminateProcess(h, 9); CloseHandle(h); }
	mark("killed:" + std::to_string(ps.size()));
	if (what != L"gpu") WaitForSingleObject(c->reloaded, 10000);
	const int before = c->paints;
	for (int i = 0; i < 500 && c->paints == before; ++i) Sleep(10);
	if (c->paints != before) { mark("repaint"); return; }
	mark("NO_REPAINT");
	if (c->b) c->b->GetHost()->Invalidate(PET_VIEW);
	const int was = c->paints;
	for (int i = 0; i < 500 && c->paints == was; ++i) Sleep(10);
	mark(c->paints != was ? "invalidated_paint" : "NO_PAINT_AFTER_INVALIDATE");
}

int wmain(int argc, wchar_t** argv)
{
	if (argc > 2 && std::wstring(argv[1]) == L"busy") {
		// busy <kb per read> <threads>: random reads of the archives of the game past the cache, until killed
		const DWORD kb = _wtoi(argv[2]); const int th = argc > 3 ? _wtoi(argv[3]) : 1;
		std::vector<std::wstring> fs; std::vector<std::wstring> ds{L"F:\\Anomaly-1.5.3-Full.2\\db"};
		while (!ds.empty()) { std::wstring d = ds.back(); ds.pop_back(); WIN32_FIND_DATAW fd; HANDLE h = FindFirstFileW((d + L"\\*").c_str(), &fd); if (h == INVALID_HANDLE_VALUE) continue; do { if (fd.cFileName[0] == L'.') continue; if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) ds.push_back(d + L"\\" + fd.cFileName); else if (fd.nFileSizeHigh || fd.nFileSizeLow > (50u << 20)) fs.push_back(d + L"\\" + fd.cFileName); } while (FindNextFileW(h, &fd)); FindClose(h); }
		std::vector<HANDLE> hs; for (auto& f : fs) { HANDLE h = CreateFileW(f.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, 0, OPEN_EXISTING, FILE_FLAG_NO_BUFFERING, 0); if (h != INVALID_HANDLE_VALUE) hs.push_back(h); }
		static std::atomic<long long> got{0}; static std::vector<HANDLE>* H = &hs; static DWORD KB = kb;
		for (int t = 0; t < th; ++t) CreateThread(0, 0, [](void* a) -> DWORD { unsigned long long x = 88172645463325252ull + (ULONG_PTR)a * 977; char* b = (char*)VirtualAlloc(0, KB << 10, MEM_COMMIT, PAGE_READWRITE); for (;;) { x ^= x << 13; x ^= x >> 7; x ^= x << 17; HANDLE h = (*H)[x % H->size()]; LARGE_INTEGER z; GetFileSizeEx(h, &z); OVERLAPPED o{}; const unsigned long long at = (x >> 8) % (z.QuadPart / (KB << 10) - 1) * (KB << 10); o.Offset = DWORD(at); o.OffsetHigh = DWORD(at >> 32); DWORD n = 0; if (ReadFile(h, b, KB << 10, &n, &o)) got += n; } }, (void*)(ULONG_PTR)(t + 1), 0, 0);
		for (int i = 0;; ++i) { Sleep(2000); static long long was = 0; const long long g = got; if (i < 1 || i % 10 == 0) { printf("busy: %zu files, %.1f MB/s\n", hs.size(), (g - was) / 2e6); fflush(stdout); } was = g; }
	}
	T0 = now();
	const std::wstring cef = argv[1], cache = argv[2]; std::wstring prep = L"none", kill; bool page = true; size_t eat = 0; int wait_s = 0, pages = 0, busy = 0;
	for (int i = 3; i < argc; ++i) {
		std::wstring a = argv[i];
		if (a.rfind(L"prep=", 0) == 0) prep = a.substr(5);
		else if (a == L"nopage") page = false;
		else if (a.rfind(L"kill=", 0) == 0) kill = a.substr(5);
		else if (a.rfind(L"wait=", 0) == 0) wait_s = _wtoi(a.c_str() + 5);
		else if (a.rfind(L"pages=", 0) == 0) pages = _wtoi(a.c_str() + 6);
		else if (a.rfind(L"busy=", 0) == 0) busy = _wtoi(a.c_str() + 5);
		else if (a.rfind(L"eat=", 0) == 0) eat = size_t(_wtoi(a.c_str() + 4)) << 20;
		else if (a.rfind(L"sw=", 0) == 0) { std::string s; for (wchar_t c : a.substr(3)) s += char(c); size_t e = s.find('='); extra.push_back({s.substr(0, e), e == std::string::npos ? "" : s.substr(e + 1)}); }
	}
	Use a0, m0; usage(a0, m0);
	painted = CreateEventW(0, 1, 0, 0); ctx_up = CreateEventW(0, 1, 0, 0);
	if (prep == L"read") { read_all(cef); mark("prep"); }
	if (prep == L"image") { image_prefetch(cef + L"\\libcef.dll"); mark("prep"); }
	if (prep == L"keep" || prep == L"few") { keep(cef, prep == L"few"); mark("prep"); }
	if (eat) { char* m = (char*)VirtualAlloc(0, eat, MEM_COMMIT, PAGE_READWRITE); if (m) for (size_t i = 0; i < eat; i += 4096) m[i] = 1; mark("ate"); }
	if (wait_s) { Sleep(wait_s * 1000); mark("waited"); }
	use_line("prep", a0, m0); Use a1, m1; usage(a1, m1);
	if (!LoadLibraryExW((cef + L"\\libcef.dll").c_str(), 0, LOAD_WITH_ALTERED_SEARCH_PATH)) { printf("no libcef %lu\n", GetLastError()); return 1; }
	mark("dll");
	CefMainArgs args(GetModuleHandleW(0)); CefSettings s;
	s.no_sandbox = 1; s.multi_threaded_message_loop = 1; s.windowless_rendering_enabled = 1;
	CefString(&s.browser_subprocess_path).FromWString(cef + L"\\webui_helper.exe");
	CefString(&s.resources_dir_path).FromWString(cef); CefString(&s.locales_dir_path).FromWString(cef + L"\\locales");
	if (cache != L"-") { CefString(&s.root_cache_path).FromWString(cache); CefString(&s.cache_path).FromWString(cache); }
	CefString(&s.log_file).FromWString(cef + L"\\..\\bench_cef.log"); s.log_severity = LOGSEVERITY_WARNING;
	CefRefPtr<App> app = new App();
	if (!CefInitialize(args, s, app, nullptr)) { printf("CefInitialize failed\n"); return 1; }
	mark("init");
	WaitForSingleObject(ctx_up, 120000);
	CefRefPtr<Client> c = new Client();
	if (pages > 0) { run_pages(pages, busy, kill); page = false; }
	if (page) {
		CefWindowInfo wi; wi.SetAsWindowless(0); wi.shared_texture_enabled = 1; CefBrowserSettings bs; bs.windowless_frame_rate = 60;
		CefBrowserHost::CreateBrowser(wi, c, "data:text/html,<body style='background:red'>x<script>setInterval(()=>document.body.append('x'),50)</script>", bs, nullptr, nullptr);
		if (WaitForSingleObject(painted, 120000) != WAIT_OBJECT_0) mark("NO_PAINT");
		use_line("start", a1, m1);
		if (!kill.empty()) kill_and_watch(c.get(), kill);
		if (getenv("MODS")) {
			DWORD ids[4096], n = 0; EnumProcesses(ids, sizeof(ids), &n);
			std::map<std::wstring, int> mods;
			for (DWORD i = 0; i < n / 4; ++i) if (HANDLE h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, 0, ids[i])) {
				HMODULE hm[512]; DWORD need = 0;
				if (EnumProcessModules(h, hm, sizeof(hm), &need)) for (DWORD k = 0; k < need / sizeof(HMODULE) && k < 512; ++k) {
					wchar_t nm[1024]; if (GetModuleFileNameExW(h, hm[k], nm, 1024) && _wcsnicmp(nm, cef.c_str(), cef.size()) == 0) ++mods[nm + cef.size()];
				}
				CloseHandle(h);
			}
			for (auto& m : mods) printf("  module %ls x%d\n", m.first.c_str(), m.second);
		}
		if (c->b) c->b->GetHost()->CloseBrowser(true);
		WaitForSingleObject(c->closed, 10000);
	}
	c = nullptr;
	CefShutdown();
	printf("%s\n", steps.c_str() + 1);
	return 0;
}

