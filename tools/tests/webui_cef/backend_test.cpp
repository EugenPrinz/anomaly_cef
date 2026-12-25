// The real backend of webui (src/xrGame/ext/webui/webui_backend_cef.cpp) without the engine: the frames of the pages made
// for the frames of the game, hidden pages, a game that stands, the rates, both modes.
//   backend_test <cef_dir> <empty folder for the page and the profile>
#include <windows.h>
#include <d3d11.h>
#include <dxgi.h>
#pragma comment(lib, "d3d11.lib")
#include <windows.h>
#include <mmsystem.h>
#include <dxgi.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <map>
#include <set>
#include <string>
#include "../../../src/xrGame/ext/webui/webui_backend.h"
#include <winhttp.h>
#pragma comment(lib, "winhttp.lib")
#pragma comment(lib, "winmm.lib")
#pragma comment(lib, "dxgi.lib")
#include <d3d11_4.h>
#include <d3dcompiler.h>
#include <wrl/client.h>
#include <tlhelp32.h>
#include <vector>
#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "d3dcompiler.lib")
using Microsoft::WRL::ComPtr;
namespace B = webui_backend;
namespace webui_backend { void bench_js(const std::string& view, const std::string& code); void bench_host(const std::string& view, int what); }

static double now() { static const double f = [] { LARGE_INTEGER x; QueryPerformanceFrequency(&x); return 1000.0 / double(x.QuadPart); }(); LARGE_INTEGER t; QueryPerformanceCounter(&t); return t.QuadPart * f; }
static void until(double t) { while (t - now() > 2.0) Sleep(1); while (now() < t) YieldProcessor(); }
#include "gpu_load.h"
static gpu_load* g_gpu = nullptr;	// GPU_MS=<ms>: the game draws this long each frame
static B::paint_mode g_mode = B::paint_gpu;	// PAINT=cpu|shared: the other ways (DX8/DX9 have only cpu)
static int g_bad = 0;
static void check(bool ok, const char* what, double v = 0) { printf("%s %s (%.1f)\n", ok ? "ok  " : "FAIL", what, v); fflush(stdout); if (!ok) ++g_bad; }

static std::string g_last;		// the last message of the page
static int g_loaded = 0;
static std::map<std::string, std::string> g_said;	// the last message of each page
static std::map<std::string, double> g_loaded_at;
static int g_stood = 0;	// the backend told of a page without frames
static void pump() { B::event e; while (B::poll(e)) { if (e.kind == B::ev_stood) { ++g_stood; printf("  %s stood: %s\n", e.view.c_str(), e.data.c_str()); fflush(stdout); } if (e.kind == B::ev_loaded) g_loaded_at[e.view] = now(); if (e.kind == B::ev_message) g_said[e.view] = g_last = e.data; else if (e.kind == B::ev_loaded) ++g_loaded; else if (e.kind == B::ev_console || e.kind == B::ev_load_error || e.kind == B::ev_crashed) printf("  page %s: %d %s\n", e.view.c_str(), int(e.kind), e.data.c_str()); } }
static double g_period = 16;	// a frame of the game, ms
static unsigned version(const char* v) { B::frame_info f; return B::frame(v, f) ? f.version : 0; }
// a game frame: the messages, [work], the BeginFrames, 8 ms of drawing, the picture
template <class F> static void frame(const char* v, F work)
{
	const double t = now();
	pump();
	work();
	B::begin_frames();
	if (g_gpu) g_gpu->frame();
	while (now() - t < g_period / 2) Sleep(1);
	B::latch(v, 0, false);
	while (now() - t < g_period) Sleep(1);
}
static void frames(const char* v, double ms) { const double t = now(); while (now() - t < ms) frame(v, [] {}); }
static double paints(const char* v, double ms, bool game = true)
{
	B::view_stats s; B::stats(v, s, true);
	if (game) frames(v, ms); else { const double t = now(); while (now() - t < ms) Sleep(5); }
	B::stats(v, s, true);
	return s.paints * 1000.0 / ms;
}
// data sent -> a picture painted after it is latched: ms, 1000 - never
static double answer(const char* v, int n)
{
	const double t = now();
	double got = 1000;
	bool sent = false;
	while (now() - t < 1000 && got == 1000)
		frame(v, [&] {
			if (!sent) B::send(v, "{\"type\":\"n\",\"n\":" + std::to_string(n) + "}");
			else { B::frame_info f; if (B::frame(v, f) && f.painted_ms > t && version(v)) got = f.painted_ms - t; }
			sent = true;
		});
	return got;
}

// reload in several states: which of them the browser does not survive
static void reload_probe(const char* v, int what)
{
	B::set_game_frames(true);
	g_loaded = 0;
	B::create(v, "https://webui.local/p.html", 1280, 720, 1.f, g_mode);
	for (int i = 0; i < 600 && (!g_loaded || !version(v)); ++i) frame(v, [] {});
	if (what & 1) { B::send(v, "{\"type\":\"anim\",\"on\":true}"); frames(v, 300); }
	if (what & 2) { B::resize(v, 1000, 600, 1.f); frames(v, 300); }
	const unsigned was = version(v);
	const double t = now();
	B::reload(v);
	while (g_loaded < 2 && now() - t < 4000) frame(v, [] {});
	const double l = now() - t;
	while (version(v) == was && now() - t < 5000) frame(v, [] {});
	printf("reload: anim %d, resized %d: loaded %.0f ms, painted %s %.0f ms\n", what & 1, what >> 1, l, version(v) == was ? "NEVER" : "after", now() - t);
	fflush(stdout);
	B::destroy(v);
	for (int i = 0; i < 20; ++i) frame(v, [] {});
}

// the page stands still, then data comes: ms to its picture
static void idle_probe()
{
	B::set_game_frames(true);
	const char* v = "i";
	B::create(v, "https://webui.local/p.html", 1280, 720, 1.f, g_mode);
	for (int i = 0; i < 600 && (!g_loaded || !version(v)); ++i) frame(v, [] {});
	for (const double period : {16.0, 10.0, 5.0})
		for (const int still : {0, 150})
		{
			g_period = period;
			std::string s;
			double sum = 0;
			for (int i = 0; i < 24; ++i)
			{
				if (still) frames(v, still + i * 3);
				const double a = answer(v, 2000 + i);
				sum += a;
				s += std::to_string(int(a + .5)) + " ";
			}
			printf("period %2.0f, still %3d: avg %5.1f  %s\n", period, still, sum / 24, s.c_str());
			fflush(stdout);
		}
	B::destroy(v);
	for (int i = 0; i < 20; ++i) frame(v, [] {});
}

// the steps after which the browser once stopped for good, again and again; says after which step nothing came for 2 s
static void stress(int rounds)
{
	B::set_game_frames(true);
	const char* v = "s";
	B::create(v, "https://webui.local/p.html", 1280, 720, 1.f, g_mode);
	g_loaded = 0;
	for (int i = 0; i < 600 && (!g_loaded || !version(v)); ++i) frame(v, [] {});
	double worst = 0;
	auto alive = [&](int r, const char* step) {
		const double a = answer(v, 1000 + r * 10 + rand() % 9);
		worst = a > worst ? a : worst;
		if (a >= 1000) { check(false, step, r); return false; }
		return true;
	};
	for (int r = 0; r < rounds; ++r)
	{
		B::send(v, "{\"type\":\"anim\",\"on\":true}"); frames(v, 60);
		if (!alive(r, "after an animation")) return;
		{ const double t = now(); while (now() - t < 150) Sleep(5); } // the game stands
		if (!alive(r, "after the game stood")) return;
		B::set_frame_rate(v, 10); frames(v, 150); B::set_frame_rate(v, 0);
		if (!alive(r, "after a rate")) return;
		B::set_hidden(v, true); frames(v, 40 + r * 7 % 90); B::set_hidden(v, false);
		if (!alive(r, "after a hide")) return;
		B::resize(v, r & 1 ? 1000 : 1280, r & 1 ? 600 : 720, 1.f); frames(v, r * 13 % 60);
		if (r % 3 == 0) frames(v, 300);
		const int was = g_loaded;
		B::reload(v);
		const double t = now();
		while (g_loaded == was && now() - t < 3000) frame(v, [] {});
		if (g_loaded == was)
		{
			check(false, "after a reload: no page, round", r);
			B::create("n", "https://webui.local/p.html", 640, 360, 1.f, g_mode);
			const int l = g_loaded; const double t1 = now();
			while (g_loaded == l && now() - t1 < 6000) frame("n", [] {});
			printf("     a new view: %s after %.0f ms\n", g_loaded == l ? "nothing" : "something loaded", now() - t1);
			return;
		}
	}
	check(worst < 200, "stress: the longest answer", worst);
	B::destroy(v);
	for (int i = 0; i < 20; ++i) frame(v, [] {});
}

// a long list of pictures over a clear page (an inventory) scrolled by the wheel, the mouse moving: the pictures a second
// that reach the game in each paint mode, the time of the browser thread, the time of a copy as the renderer makes it
static void scroll_probe(int sec)
{
	std::vector<uint8_t> tex(1920 * 1080 * 4);
	for (const auto m : {B::paint_cpu, B::paint_shared, B::paint_gpu})
	{
		B::set_game_frames(true);
		const std::string name = m == B::paint_cpu ? "cpu" : m == B::paint_shared ? "shared" : "gpu"; const char* v = name.c_str();
		g_loaded = 0;
		B::create(v, "https://webui.local/scroll.html", 1920, 1080, 1.f, m);
		for (int i = 0; i < 600 && (!g_loaded || !version(v)); ++i) frame(v, [] {});
		frames(v, 700);
		B::view_stats s; B::stats(v, s, true);
		const double t = now(); int n = 0; double copy = 0, most = 0, was = 0; std::vector<double> gaps; unsigned seen = version(v);
		while (now() - t < sec * 1000)
		{
			frame(v, [&] {
				B::mouse_move(v, 1500 + n % 60, 500 + n % 40, 0, false);
				if (n % 3 == 0) B::mouse_wheel(v, 1500, 500, 0, (n / 90) % 2 ? 120 : -120, 0);
				++n;
			});
			B::frame_info f;
			if (B::frame(v, f) && f.version != seen)
			{
				seen = f.version;
				const double c = now();
				if (was) gaps.push_back(c - was);
				was = c;
				if (f.bits)
					for (unsigned y = f.dirty_y; y < f.dirty_y + f.dirty_h; ++y)
						memcpy(&tex[(size_t(y) * f.w + f.dirty_x) * 4], (const uint8_t*)f.bits + (size_t(y) * f.w + f.dirty_x) * 4, size_t(f.dirty_w) * 4);
				const double d = now() - c; copy += d; most = d > most ? d : most;
				B::taken(v, f.version, unsigned(d * 1000));
			}
		}
		B::stats(v, s, true); std::sort(gaps.begin(), gaps.end());
		printf("%-6s painted %5.1f/s, shown %5.1f/s, gap p50 %4.0f p95 %4.0f max %4.0f ms; browser thread %5.2f ms avg %5.2f max; the game %.2f ms avg %.2f max; input %.0f ms\n",
			   v, s.paints * 1000.0 / (now() - t), gaps.size() * 1000.0 / (now() - t), gaps.empty() ? 0 : gaps[gaps.size() / 2], gaps.empty() ? 0 : gaps[gaps.size() * 95 / 100],
			   gaps.empty() ? 0 : gaps.back(), s.paints ? s.paint_ms / s.paints : 0, s.paint_ms_max, gaps.empty() ? 0 : copy / gaps.size(), most, s.input_frames ? s.input_ms / s.input_frames : 0);
		fflush(stdout);
		B::destroy(v);
		for (int i = 0; i < 20; ++i) frame(v, [] {});
	}
}

// single notches of the wheel over a still page, the mouse not moving: how long until the picture answers and how many
// pictures a notch gives (1: the list jumps, more: it slides)
static void serve(const std::string& fixture);
static void wheel_probe(const char* url, bool real)
{
	B::set_game_frames(true);
	const char* v = "wheel";
	g_loaded = 0;
	if (real) // a page of the kit with its demo data (the preview server on port 8093 gives the textures); CSS: more styles
	{
		B::add_deferred("tex"); B::add_deferred("icon/"); B::add_deferred("fx/");
		B::set_page_extra(url, "<script src=/bench.js></script>");
		const char* css = getenv("CSS");
		B::set_file("bench.js", std::string("{const w=window.webui;delete window.webui;const s=document.createElement('style');s.textContent=`") + (css ? css : "") + "`;document.documentElement.append(s);"
			"let t=0,n=0,m=0;const f=(a)=>{const d=a-t;t=a;if(d<400){++n;m+=d>25;}requestAnimationFrame(f)};requestAnimationFrame(f);"
			"setTimeout(()=>{const e=[...document.querySelectorAll('*')].filter((x)=>x.scrollHeight>x.clientHeight+20&&/auto|scroll/.test(getComputedStyle(x).overflowY));w.send({scrollers:e.map((x)=>`${x.className} ${x.scrollHeight}/${x.clientHeight}`)});},3500);}");
	}
	auto frame = [&](const char* view, auto work) { ::frame(view, [&] { if (real) serve(""); work(); }); };
	auto frames = [&](const char* view, double ms) { for (const double t = now(); now() - t < ms;) frame(view, [] {}); };
	B::create(v, std::string("https://webui.local/") + url, 1920, 1080, 1.f, g_mode);
	for (int i = 0; i < 600 && (!g_loaded || !version(v)); ++i) frame(v, [] {});
	frames(v, real ? 4000 : 700);
	if (real) printf("%s\n", g_last.c_str());
	B::mouse_move(v, 1450, 700, 0, false);
	frames(v, 300);
	for (const int kind : {0, 1, 2}) // 0: down and down with pauses, 1: down, down... every 90 ms, 2: down, up...
	{
		const int pause = kind ? 90 : 900, n = kind ? 24 : 5;
		double sum = 0, most = 0; int none = 0, pictures = 0;
		for (int i = 0; i < n; ++i)
		{
			unsigned seen = version(v); const double t = now(); double first = 0;
			B::mouse_wheel(v, 1450, 700, 0, kind == 2 && (i & 1) ? 120 : -120, 0);
			while (now() - t < pause)
			{
				frame(v, [] {});
				const unsigned c = version(v);
				if (c != seen) { seen = c; ++pictures; if (!first) first = now() - t; }
			}
			if (first) sum += first, most = std::max(most, first); else ++none;
		}
		printf("%-18s first picture %5.0f ms avg %5.0f max, no picture %d of %d, pictures a notch %.1f\n", kind == 0 ? "with pauses" : kind == 1 ? "down, every 90 ms" : "down and up", n > none ? sum / (n - none) : 0, most, none, n, double(pictures) / n);
		frames(v, 900);
	}
	B::destroy(v);
	for (int i = 0; i < 20; ++i) frame(v, [] {});
}

static void mode_test(const char* v, bool game_frames)
{
	printf("--- %s\n", game_frames ? "the frames of the game" : "the clock of CEF");
	B::set_game_frames(game_frames);
	g_loaded = 0;
	check(B::create(v, "https://webui.local/p.html", 1280, 720, 1.f, g_mode), "create");
	for (int i = 0; i < 600 && (!g_loaded || !version(v)); ++i) frame(v, [] {});
	check(g_loaded == 1 && version(v), "loaded and painted");
	check(B::mode(v) == g_mode, "the paint mode");
	check(B::game_frames(v) == game_frames, "the mode of the view");
	frames(v, 500);
	double sum = 0, most = 0;
	for (int i = 1; i <= 60; ++i) { const double a = answer(v, i); if (getenv("BT_VERBOSE")) printf("%.0f ", a); sum += a; most = a > most ? a : most; }
	check(sum / 60 < 25, "data -> painted, avg ms", sum / 60);
	check(most < 100, "data -> painted, the longest", most);
	check(g_last.find("\"n\":60") != std::string::npos, "the page answers");
	const double still = paints(v, 1000);
	check(still <= 3, "a still page does not paint, a second", still);

	B::set_hidden(v, true);
	frames(v, 300);
	check(paints(v, 1000) <= 3, "hidden: no paints");
	B::send(v, "{\"type\":\"anim\",\"on\":true}");
	const double h = paints(v, 2000);
	check(h <= 5, "hidden and animated: at most 4 a second", h);
	sum = most = 0;
	for (int i = 1; i <= 12; ++i)
	{
		B::set_hidden(v, true);
		frames(v, i & 1 ? 700 : 120);
		const unsigned was = version(v);
		const double t = now();
		B::set_hidden(v, false);
		B::send(v, "{\"type\":\"n\",\"n\":" + std::to_string(100 + i) + "}");
		while (version(v) == was && now() - t < 1000) frame(v, [] {});
		B::frame_info f; B::frame(v, f);
		const double a = f.painted_ms - t; sum += a; most = a > most ? a : most;
	}
	check(sum / 12 < (game_frames ? 25 : 60), "shown again -> painted, avg ms", sum / 12);
	check(most < 150, "shown again, the longest", most);

	double a = paints(v, 1000);
	check(a > 45 && a < 70, "an animation: about 60 a second", a);
	a = paints(v, 1500, false);
	check(a > 35 && a < 70, "the game stands: the animation goes on", a);
	frames(v, 200);
	B::set_frame_rate(v, 10);
	frames(v, 300);
	a = paints(v, 2000);
	check(a > 6 && a < 13, "10 asked", a);
	for (int i = 0; i < 30; ++i) frame(v, [&] { B::send(v, "{\"type\":\"n\",\"n\":7}"); });
	B::set_frame_rate(v, 0);
	frames(v, 200);
	B::resize(v, 1000, 600, 1.f);
	frames(v, 500);
	B::frame_info f; B::frame(v, f);
	check(f.w == 1000 && f.h == 600, "resized");
	B::reload(v);
	frames(v, 1200);
	check(g_loaded == 2, "reloaded");
	check(answer(v, 500) < 100, "answers after the reload");
	// hidden before its page is there (a preload): it hears of it, and it has a picture at once
	const char* p = "pre";
	B::create(p, "https://webui.local/p.html", 1280, 720, 1.f, g_mode);
	B::set_hidden(p, true);
	g_last.clear();
	frames(p, 1500);
	if (game_frames)
	{
		check(g_last.find("\"hidden\":true") != std::string::npos, "a preloaded page knows it is hidden");
		check(version(p) != 0, "a preloaded page has a picture");
	}
	B::set_hidden(p, false);
	check(answer(p, 1) < 100, "the preloaded page shown");
	B::destroy(p);
	B::destroy(v);
	for (int i = 0; i < 20; ++i) frame(v, [] {});
}

// a site in a view of its own (create_site): site <youtube|google> [query] [seconds]; the last picture goes to site.bmp
static int site_probe(const std::wstring& dir, const std::string& kind, const std::string& query, int seconds)
{
	std::map<std::string, B::net_rule> rules;
	rules["t"].sites = {"youtube", "google"};
	rules["t"].on = true;
	B::set_allowed_hosts(rules);
	// as in the game: pages of it are open already (their processes are at the limit), the GPU paints
	const bool gpu = GetEnvironmentVariableW(L"SITE_GPU", nullptr, 0) != 0;
	for (int i = 0; i < 6; ++i)
		B::create("page" + std::to_string(i), "https://webui.local/p.html", 640, 360, 1.f, gpu ? B::paint_gpu : B::paint_cpu);
	for (const double t0 = now(); now() - t0 < 1500; Sleep(16)) { pump(); B::begin_frames(); }
	check(B::create_site("s~site", kind, query, "t", 1280, 720, 1.f, gpu ? B::paint_gpu : B::paint_cpu), "create_site");
	bool crashed = false;
	const double t = now();
	std::vector<int> per_s; // the pictures of each second: a video must not stand still while it plays
	int full = query.rfind("v=", 0) == 0 ? 0 : 9; // a video: F - the full screen, then out of it as Esc does
	double full_at = 0;
	// SITE_KICK=<what>: once the main thread of the page has got no frame for 2.5 s, this is done and the page watched
	const std::string kick = getenv("SITE_KICK") ? getenv("SITE_KICK") : "";
	int raf = -1, kicks = 0;
	double raf_at = now(), kicked_at = 0, pause_until = 0;
	if (!kick.empty()) full = 9;
	while (now() - t < seconds * 1000.0 && !crashed)
	{
		B::event e;
		while (B::poll(e))
		{
			if (e.view != "s~site") continue;
			if (kick.empty()) printf("  %.0f kind %d %s\n", now() - t, int(e.kind), e.data.substr(0, 300).c_str());
			const size_t rp = e.data.find(" raf=");
			if (!kick.empty() && rp != std::string::npos)
			{
				const int r = atoi(e.data.c_str() + rp + 5);
				if (r != raf)
				{
					if (now() - raf_at > 1500) printf("  %.1f s: frames again after %.1f s (%.0f ms after the kick)\n", (now() - t) / 1000, (now() - raf_at) / 1000, kicked_at ? now() - kicked_at : -1);
					raf = r, raf_at = now();
				}
			}
			crashed = crashed || e.kind == B::ev_crashed;
		}
		if (now() > pause_until) B::begin_frames();
		if (!kick.empty() && raf > 0 && now() - raf_at > 2500 && now() - kicked_at > 5000)
		{
			++kicks, kicked_at = now();
			printf("  %.1f s: no frame for %.1f s (raf %d): %s\n", (now() - t) / 1000, (now() - raf_at) / 1000, raf, kick.c_str());
			fflush(stdout);
			const char* v = "s~site";
			if (kick == "hidden") { B::set_hidden(v, true); B::set_hidden(v, false); }
			else if (kick == "washidden") B::bench_host(v, 1);
			else if (kick == "invalidate") B::bench_host(v, 2);
			else if (kick == "pause") pause_until = now() + 400;
			else if (kick == "focus") { B::focus(v, true); B::focus(v, false); }
			else if (kick == "resize") { B::resize(v, 1280, 718, 1.f); }
		}
		if (full == 0 && now() - t > (seconds - 6) * 1000.0)
		{
			B::focus("s~site", true);
			B::key("s~site", 'F', 0x21, false, 0);
			B::key_char("s~site", L'f', 0);
			B::key("s~site", 'F', 0x21, true, 0);
			full = 1, full_at = now();
		}
		else if (full == 1 && (B::site_fullscreen("s~site") || now() - full_at > 3000))
		{
			if (now() - full_at > 1000) // it is painted so for a while
			{
				check(B::site_fullscreen("s~site"), "the video is full screen");
				B::site_exit_fullscreen("s~site");
				full = 2, full_at = now();
			}
		}
		else if (full == 2 && (!B::site_fullscreen("s~site") || now() - full_at > 2000))
		{
			check(!B::site_fullscreen("s~site"), "Esc leaves the full screen");
			full = 3;
		}
		if (per_s.size() < size_t((now() - t) / 1000.0) + 1 && per_s.size() > 2) // the video and the frames of the page, told by the title
			B::bench_js("s~site", "(()=>{const w=window,v=[...document.querySelectorAll('video')].find(x=>x.src)||{};if(!w.__b){w.__b=1;w.__r=0;const f=()=>{w.__r++;requestAnimationFrame(f)};f();}"
				"const q=v.getVideoPlaybackQuality?v.getVideoPlaybackQuality():{};document.title='@ t='+(v.currentTime||0).toFixed(1)+' paused='+v.paused+' ready='+v.readyState+' shown='+q.totalVideoFrames+' dropped='+q.droppedVideoFrames+' raf='+w.__r+' vis='+document.visibilityState+' ad='+!!document.querySelector('.ad-showing')+' src='+(v.videoWidth||0)+' dlg='+!!document.querySelector('tp-yt-paper-dialog:not([style*=none]),.ytp-error,yt-confirm-dialog-renderer');})()");
		per_s.resize(size_t((now() - t) / 1000.0) + 1);
		per_s.back() += B::latch("s~site", 0, false);
		Sleep(8);
	}
	printf("  pictures a second:");
	for (int n : per_s) printf(" %d", n);
	printf("\n");
	check(!crashed, "the page process lives");
	check(full == 9 || full == 3, "the full screen was tried");
	B::frame_info f;
	if (check(B::frame("s~site", f), "a picture"), f.bits)
	{
		BITMAPFILEHEADER h = {0x4D42, DWORD(54 + f.w * f.h * 4), 0, 0, 54};
		BITMAPINFOHEADER i = {40, LONG(f.w), -LONG(f.h), 1, 32};
		std::ofstream o(dir + L"\\site.bmp", std::ios::binary);
		o.write((char*)&h, 14).write((char*)&i, 40).write((char*)f.bits, f.w * f.h * 4);
	}
	return crashed ? 1 : 0;
}

// the pixels of a frame, also of one on the GPU (the game opens it the same way); empty - none
static std::vector<unsigned char> pixels(const B::frame_info& f)
{
	std::vector<unsigned char> o;
	if (f.bits)
		o.assign((const unsigned char*)f.bits, (const unsigned char*)f.bits + size_t(f.w) * f.h * 4);
	if (!f.shared)
		return o;
	static ID3D11Device* dev = nullptr;
	static ID3D11DeviceContext* ctx = nullptr;
	if (!dev && FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0, nullptr, 0, D3D11_SDK_VERSION, &dev, nullptr, &ctx)))
		return o;
	ID3D11Texture2D *from = nullptr, *to = nullptr;
	IDXGIKeyedMutex* km = nullptr;
	if (SUCCEEDED(dev->OpenSharedResource((HANDLE)f.shared, __uuidof(ID3D11Texture2D), (void**)&from)) &&
		SUCCEEDED(from->QueryInterface(__uuidof(IDXGIKeyedMutex), (void**)&km)) && km->AcquireSync(0, 200) == S_OK)
	{
		D3D11_TEXTURE2D_DESC d;
		from->GetDesc(&d);
		d.Usage = D3D11_USAGE_STAGING, d.BindFlags = 0, d.MiscFlags = 0, d.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
		D3D11_MAPPED_SUBRESOURCE m;
		if (SUCCEEDED(dev->CreateTexture2D(&d, nullptr, &to)))
		{
			ctx->CopyResource(to, from);
			if (SUCCEEDED(ctx->Map(to, 0, D3D11_MAP_READ, 0, &m)))
			{
				o.resize(size_t(f.w) * f.h * 4);
				for (unsigned y = 0; y < unsigned(f.h); ++y)
					memcpy(&o[size_t(y) * f.w * 4], (const char*)m.pData + size_t(y) * m.RowPitch, size_t(f.w) * 4);
				ctx->Unmap(to, 0);
			}
		}
		km->ReleaseSync(0);
	}
	if (to) to->Release();
	if (km) km->Release();
	if (from) from->Release();
	return o;
}

// "back" and "forward" of a site must show the page they went to (the title changed, the picture stayed: the page came
// back from the back/forward cache of Chromium and nobody painted it)
static int back_probe()
{
	std::map<std::string, B::net_rule> rules;
	rules["t"].sites = {"google"};
	rules["t"].on = true;
	B::set_allowed_hosts(rules);
	B::set_game_frames(true);
	const bool gpu = GetEnvironmentVariableW(L"SITE_GPU", nullptr, 0) != 0;
	const char* v = "s~site";
	// until the page is loaded and 2 s more (a new profile on a slow disk takes 10 s), or for ms
	const auto run = [&](double ms, bool load = false) {
		int pictures = 0;
		double end = now() + ms;
		for (; now() < end; Sleep(8))
		{
			B::event e;
			while (B::poll(e))
				if (e.view == v && e.data.find("\"title\"") != std::string::npos)
				{
					printf("    %s\n", e.data.substr(0, 160).c_str());
					if (load && e.data.find("\"loading\":false") != std::string::npos && e.data.find("\"url\":\"h") != std::string::npos)
						load = false, end = now() + 2000;
				}
			B::begin_frames();
			pictures += B::latch(v, 0, false);
		}
		return pictures;
	};
	// a coarse picture of the page: the brightness of 32x18 points
	const auto look = [&] {
		std::vector<int> o;
		B::frame_info f;
		const std::vector<unsigned char> px = B::frame(v, f) ? pixels(f) : std::vector<unsigned char>();
		if (!px.empty())
			for (int y = 0; y < 18; ++y)
				for (int x = 0; x < 32; ++x)
					o.push_back(px[((y * 40 + 20) * f.w + x * 40 + 20) * 4 + 1]);
		return o;
	};
	const auto differ = [](const std::vector<int>& a, const std::vector<int>& b) {
		int n = 0;
		for (size_t i = 0; i < a.size() && i < b.size(); ++i) n += abs(a[i] - b[i]) > 12;
		return n;
	};
	check(B::create_site(v, "google", "", "t", 1280, 720, 1.f, gpu ? B::paint_gpu : B::paint_cpu), "create_site");
	run(25000, true);
	const auto first = look();
	if (getenv("BACK_TYPE")) // the search typed in the page, as a player does it (the field has the caret)
	{
		B::focus(v, true);
		for (const char* c = "zebra"; *c; ++c)
		{
			const int vk = toupper(*c), scan = MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
			B::key(v, vk, scan, false, 0), B::key_char(v, wchar_t(*c), 0), B::key(v, vk, scan, true, 0);
			run(60);
		}
		B::key(v, VK_RETURN, 0x1C, false, 0), B::key_char(v, 13, 0), B::key(v, VK_RETURN, 0x1C, true, 0);
	}
	else
		B::site_go(v, "home", "google", "zebra");
	run(20000, true);
	const auto second = look();
	const int pages = differ(first, second);
	B::site_go(v, "back", "google", "");
	const int n1 = run(3000);
	const auto back = look();
	B::site_go(v, "forward", "google", "");
	const int n2 = run(3000);
	const auto forward = look();
	printf("  points that differ: the two pages %d; back - the first page %d (%d pictures); forward - the second page %d (%d pictures)\n",
		   pages, differ(back, first), n1, differ(forward, second), n2);
	check(pages > 20, "two different pages");
	check(differ(back, first) < pages / 2, "back shows the first page");
	check(differ(forward, second) < pages / 2, "forward shows the second page");
	check(n1 > 0 && n2 > 0, "pictures after back and forward");
	return 0;
}

// the layer over a window: the main thread stands (Sleep, as a step of a load), the page goes on
static void screen_probe()
{
	WNDCLASSW wc = {};
	wc.lpfnWndProc = DefWindowProcW;
	wc.hInstance = GetModuleHandleW(nullptr);
	wc.lpszClassName = L"webui_screen_probe";
	wc.hbrBackground = HBRUSH(GetStockObject(BLACK_BRUSH));
	RegisterClassW(&wc);
	const HWND wnd = CreateWindowExW(WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW, wc.lpszClassName, L"probe", WS_POPUP,
									 40, 40, 640, 360, nullptr, nullptr, wc.hInstance, nullptr);
	ShowWindow(wnd, SW_SHOWNOACTIVATE);
	UpdateWindow(wnd);
	const auto pixel = [&](int x, int y) { HDC dc = GetDC(nullptr); const COLORREF c = GetPixel(dc, 40 + x, 40 + y); ReleaseDC(nullptr, dc); return c; };
	B::set_game_frames(true);
	B::create("load", "https://webui.local/p.html", 1280, 720, 1.f, g_mode); // twice the window: the layer fits it
	for (const double t = now(); now() - t < 1500; Sleep(16)) { pump(); B::begin_frames(); }
	for (int run = 0; run < 2; ++run) // a second load opens it again
	{
		check(B::screen_open("load", wnd, true), "screen_open");
		B::send("load", "{\"type\":\"anim\",\"on\":true}");
		std::set<COLORREF> seen; // the box of the page (#345) moves over this point
		const double t = now();
		for (int i = 0; i < 5; ++i)
		{
			Sleep(700);
			seen.insert(pixel(300, 40));
			for (int k = 0; k < 12; ++k) { Sleep(20); seen.insert(pixel(300, 40)); }
		}
		const double ms = now() - t;
		const B::screen_info s = B::screen();
		printf("  the layer: %u frames in %.0f ms (%.1f a second), the longest gap %.1f ms, late %u, colours seen %zu\n",
			   s.frames, ms, s.frames * 1000.0 / ms, s.gap_max, s.late, seen.size());
		check(s.shown && s.frames * 1000.0 / ms > 45, "the page goes on while the main thread stands");
		check(s.gap_max < 60, "no gaps");
		check(seen.count(RGB(0x33, 0x44, 0x55)) && seen.count(RGB(0, 0, 0)), "it is on the screen, the window shows through");
		B::screen_close();
		Sleep(60);
		const COLORREF c = pixel(10, 10);
		check(!B::screen().shown && c == RGB(0, 0, 0), "closed");
	}
	B::screen_open("load", wnd, true);
	B::destroy("load"); // with the layer open
	check(!B::screen().shown, "the view is gone, the layer too");
	DestroyWindow(wnd);
}

// a page like the PDA (a big scaled map, tabs, small changes all the time) with the mouse moving over it: every click must
// be answered. The page once stood for 5 s after a tab was opened: no frames, the clicks waited, then all came at once
static void tabs_probe(int seconds)
{
	B::set_game_frames(true);
	const char* v = "pda";
	const int others = 5; // as in the game: more pages, some in the same process
	for (int i = 0; i < others; ++i)
	{
		const std::string n = "o" + std::to_string(i);
		B::create(n, "https://webui.local/p.html", 1920, 1080, 1.f, g_mode);
		if (i) B::set_hidden(n, true);
	}
	B::create(v, "https://webui.local/tabs.html", 1920, 1080, 1.f, g_mode);
	const double made = now();
	while (g_said[v].find("\"ready\"") == std::string::npos && now() - made < 9000) frame(v, [] {});
	printf("  the page is ready after %.0f ms, painted: %s\n", now() - made, version(v) ? "yes" : "no");
	frames(v, getenv("TABS_WAIT") ? atof(getenv("TABS_WAIT")) : 300); // the page stands before the first click
	B::send("o0", "{\"type\":\"anim\",\"on\":true}"); // the HUD
	int clicks = 0, late = 0, lost = 0, n = 0;
	double sum = 0, most = 0, sent = 0, next = 0, spots = 0;
	const double t0 = now();
	while (now() - t0 < seconds * 1000.0)
	{
		const double t = now() - t0;
		const int x = 960 + int(700 * sin(t / 310)), y = 540 + int(400 * cos(t / 470));
		frame(v, [&] {
			for (int k = 0; k < 3; ++k) B::mouse_move(v, x + k, y, 0, false); // a mouse tells several moves a frame
			B::latch("o0", 0, false);
			if (t > spots) { spots = t + 200; B::send(v, "{\"type\":\"spots\",\"n\":" + std::to_string(int(t)) + "}"); }
			if (!sent && t > next)
			{
				if (clicks % 10 == 9) { B::set_hidden(v, true); B::set_hidden(v, false); } // closed and opened
				g_said[v].clear();
				sent = now(); ++clicks; ++n;
				B::mouse_click(v, x, y, B::mb_left, false, 1, 0);
				B::mouse_click(v, x, y, B::mb_left, true, 1, 0);
			}
		});
		if (sent && g_said[v].find("\"tab\"") != std::string::npos)
		{
			const double a = now() - sent;
			sum += a, most = a > most ? a : most, late += a > 200;
			if (a > 200) printf("  %.1f s: click %d answered after %.0f ms\n", t / 1000, n, a);
			sent = 0, next = t + 150 + n * 37 % 400;
		}
		else if (sent && now() - sent > 4000)
		{
			B::view_stats st; B::stats(v, st, true);
			printf("  %.1f s: click %d NOT answered in 4 s; the last word of the page: %s\n", t / 1000, n, g_said[v].c_str());
			fflush(stdout);
			++lost, sent = 0;
			B::set_hidden(v, true); frames(v, 300); B::set_hidden(v, false);
			next = now() - t0 + 1500;
		}
	}
	printf("  clicks %d, avg %.0f ms, longest %.0f ms, later than 200 ms: %d, lost %d\n", clicks, sum / (clicks ? clicks : 1), most, late, lost);
	check(!lost && late <= clicks / 50, "every click is answered", lost + late);
}

// a page opened again and again next to others: loaded, its script done, painted - each within a second
static void open_probe(int rounds)
{
	B::set_game_frames(true);
	int bad = 0;
	for (int i = 0; i < 5; ++i)
	{
		const std::string n = "o" + std::to_string(i);
		B::create(n, "https://webui.local/p.html", 1920, 1080, 1.f, g_mode);
		if (i) B::set_hidden(n, true);
	}
	for (int r = 0; r < rounds; ++r)
	{
		const std::string v = "v" + std::to_string(r);
		const double t = now();
		double ready = 0, painted = 0;
		B::create(v, "https://webui.local/tabs.html", 1920, 1080, 1.f, g_mode);
		while (now() - t < 4000 && !(ready && painted))
		{
			frame(v.c_str(), [&] { B::latch("o0", 0, false); });
			if (!ready && g_said[v].find("\"ready\"") != std::string::npos) ready = now() - t;
			if (!painted && version(v.c_str())) painted = now() - t;
		}
		const double loaded = g_loaded_at.count(v) ? g_loaded_at[v] - t : 0;
		const bool ok = ready && painted && ready < 1500 && painted < 1500;
		bad += !ok;
		printf("  %2d: loaded %.0f, script done %.0f, painted %.0f%s\n", r, loaded, ready, painted, ok ? "" : "   <-- STANDS");
		fflush(stdout);
		B::destroy(v);
		for (int i = 0; i < 6; ++i) frame("o0", [] {});
	}
	check(!bad, "every page comes", bad);
}

// the files the engine makes (textures, icons): from the preview server of the kit
static std::string http_get(const std::string& path)
{
	static const HINTERNET s = WinHttpOpen(L"backend_test", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0);
	static const HINTERNET c = WinHttpConnect(s, L"127.0.0.1", 8093, 0);
	std::string out;
	const HINTERNET r = WinHttpOpenRequest(c, L"GET", std::wstring(path.begin(), path.end()).c_str(), nullptr, nullptr, nullptr, 0);
	if (WinHttpSendRequest(r, nullptr, 0, nullptr, 0, 0, 0) && WinHttpReceiveResponse(r, nullptr))
	{
		DWORD code = 0, n = sizeof(code);
		WinHttpQueryHeaders(r, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &code, &n, nullptr);
		char buf[65536];
		while (code == 200 && WinHttpReadData(r, buf, sizeof(buf), &n) && n) out.append(buf, n);
	}
	WinHttpCloseHandle(r);
	return out;
}
static void serve(const std::string& fixture)
{
	unsigned id; std::string path;
	while (B::poll_request(id, path))
	{
		std::string d;
		if (path.rfind("fx/", 0) == 0) { std::ifstream f(fixture, std::ios::binary); d.assign(std::istreambuf_iterator<char>(f), {}); }
		else d = http_get("/" + path);
		if (d.empty() && path.rfind("tex/map/", 0) == 0) d = http_get("/tex/ui/ui_global_map.png"); // of another archive: as big
		if (d.empty()) printf("  no file %s\n", path.c_str());
		B::complete_request(id, d.empty() ? 404 : 200, path.find("json") != std::string::npos ? "application/json" : "image/png", d);
	}
}

// the real page of the PDA with the answers of webui_pda.script (tools/tests/webui_pda/out/fixture_eng.json) and the textures
// of the game (the preview server of the kit on port 8093): tabs, the map dragged and zoomed, closed and opened
static void pda_probe(const std::string& fixture, int seconds)
{
	B::set_game_frames(true);
	B::add_deferred("tex"); B::add_deferred("icon/"); B::add_deferred("fx/");
	B::set_file("p.html", "<!doctype html><body style='margin:0'><div id=b style='width:200px;height:200px;background:#345'></div><script src=p.js></script>");
	B::set_file("p.js", "let x=0;const f=()=>{b.style.transform=`translateX(${x=(x+3)%800}px)`;requestAnimationFrame(f)};f()");
	B::set_page_extra("addons/pda/index.html",
		"<script src=/bench.js></script>");
	B::set_file("bench.js", "new PerformanceObserver((l)=>{for(const e of l.getEntries())if(e.duration>120)console.info(`long task ${Math.round(e.duration)} ms`)}).observe({entryTypes:['longtask']});"
		"{const w=window.webui;delete window.webui;history.replaceState(null,'','?fixture=/fx/fixture.json&addons=/addons/youtube/pda_tab.js');"
		"let n=0;for(const k of ['click','wheel'])document.addEventListener(k,(e)=>w.send({n:++n,kind:k,tab:e.target.closest?.('[data-tab]')?.dataset.tab||''}),{capture:true,passive:true});}");
	for (int i = 0; i < 5; ++i)
	{
		const std::string n = "o" + std::to_string(i);
		B::create(n, "https://webui.local/p.html", 1920, 1080, 1.f, g_mode);
		if (i) B::set_hidden(n, true);
	}
	const char* v = "pda";
	B::create(v, "https://webui.local/addons/pda/index.html", 1920, 1080, 1.f, g_mode);
	auto step = [&](auto work) { frame(v, [&] { serve(fixture); B::latch("o0", 0, false); work(); }); };
	for (const double t = now(); now() - t < 4000;) step([] {});
	B::focus(v, true);
	const int tabs[][2] = {{550, 100}, {650, 100}, {780, 100}, {950, 100}, {1060, 100}, {1180, 100}, {1290, 100}, {1400, 100}};
	int clicks = 0, late = 0, lost = 0;
	double sum = 0, most = 0, sent = 0, next = 0;
	std::string seen;
	const double t0 = now();
	while (now() - t0 < seconds * 1000.0)
	{
		const double t = now() - t0;
		int x = 960 + int(500 * sin(t / 310)), y = 600 + int(300 * cos(t / 470));
		step([&] {
			for (int k = 0; k < 3; ++k) B::mouse_move(v, x + k, y, 0, false);
			if (!sent && t > next)
			{
				if (clicks % 12 == 11) { B::set_hidden(v, true); for (int k = 0; k < 20; ++k) frame("o0", [] {}); B::set_hidden(v, false); }
				g_said[v].clear();
				const int k = clicks % 3 == 0 ? 0 : clicks % 3 == 1 ? 7 : rand() % 8;
				x = tabs[k][0], y = tabs[k][1];
				B::mouse_move(v, x, y, 0, false);
				sent = now(); ++clicks;
				B::mouse_click(v, x, y, B::mb_left, false, 1, 0);
				B::mouse_click(v, x, y, B::mb_left, true, 1, 0);
			}
			else if (!sent && int(t / 16) % 9 == 0) B::mouse_wheel(v, x, y, 0, rand() % 2 ? 120 : -120, 0);
		});
		if (sent && g_said[v].find("\"click\"") != std::string::npos)
		{
			const double a = now() - sent;
			const size_t p = g_said[v].find("\"tab\":");
			const std::string tab = p != std::string::npos ? g_said[v].substr(p + 6, 14) : "?";
			seen += tab + " ";
			sum += a, most = a > most ? a : most, late += a > 200;
			if (a > 200) printf("  %.1f s: click %d on %s answered after %.0f ms\n", t / 1000, clicks, tab.c_str(), a);
			sent = 0, next = t + 100 + rand() % 900;
		}
		else if (sent && now() - sent > 4000)
		{
			printf("  %.1f s: click %d NOT answered in 4 s\n", t / 1000, clicks);
			fflush(stdout);
			++lost, sent = 0;
			B::set_hidden(v, true); frames(v, 300); B::set_hidden(v, false);
			next = now() - t0 + 1500;
		}
	}
	if (getenv("BT_VERBOSE")) printf("  tabs: %s\n", seen.c_str());
	printf("  clicks %d, avg %.0f ms, longest %.0f ms, later than 200 ms: %d, lost %d\n", clicks, sum / (clicks ? clicks : 1), most, late, lost);
	check(!lost && late <= clicks / 50, "every click is answered", lost + late);
}

// a page of ours with a video on it; every third click its frames are taken away (bench_host 3): the backend must see that
// after the click and give them back
static void stand_probe(int seconds)
{
	B::set_game_frames(true);
	B::set_file("v.html", "<!doctype html><body style='margin:0;background:#111;color:#ccc'><video id=v width=1280 height=720 muted loop></video><script type=module src=v.js></script>");
	B::set_file("v.js", R"(const c=document.createElement('canvas');c.width=1280;c.height=720;const g=c.getContext('2d');let i=0;
const paint=()=>{g.fillStyle=`hsl(${i*3%360} 60% 40%)`;g.fillRect(0,0,1280,720);g.fillStyle='#fff';g.fillRect(i*9%1200,300,80,80);i++;};paint();
const r=new MediaRecorder(c.captureStream(30),{mimeType:'video/webm;codecs=vp9'}),parts=[];r.ondataavailable=(e)=>parts.push(e.data);
r.start();const t=setInterval(paint,33);setTimeout(()=>{clearInterval(t);r.stop();},2000);
await new Promise((d)=>{r.onstop=d;});v.src=URL.createObjectURL(new Blob(parts,{type:'video/webm'}));await v.play();
let raf=0,clicks=0;const f=()=>{raf++;requestAnimationFrame(f);};f();document.addEventListener('mousemove',()=>{});
document.addEventListener('click',()=>webui.send({click:++clicks,raf}));setInterval(()=>webui.send({raf,time:v.currentTime}),500);)");
	const char* v = "v";
	B::create(v, "https://webui.local/v.html", 1280, 720, 1.f, g_mode);
	int raf = -1, clicks = 0, answers = 0, taken = 0;
	double raf_at = now(), stood = 0, most = 0, sum = 0, sent = 0, next = 6000;
	const double t0 = now();
	while (now() - t0 < seconds * 1000.0)
	{
		const double t = now() - t0;
		frame(v, [&] {
			B::mouse_move(v, 600 + int(t) % 300, 300, 0, false);
			if (!sent && t > next)
			{
				if (++clicks % 3 == 2) B::bench_host(v, 3), ++taken, raf_at = now();
				g_said[v].clear(), sent = now();
				B::mouse_click(v, 640, 300, B::mb_left, false, 1, 0);
				B::mouse_click(v, 640, 300, B::mb_left, true, 1, 0);
			}
		});
		const std::string& s = g_said[v];
		const size_t p = s.find("\"raf\":");
		if (p != std::string::npos && atoi(s.c_str() + p + 6) != raf) raf = atoi(s.c_str() + p + 6), raf_at = now();
		stood = std::max(stood, raf > 0 ? now() - raf_at : 0);
		if (sent && now() - sent > 1500) sent = 0, next = t + 800; // Chromium drops a click on a hidden page
		if (sent && s.find("\"click\"") != std::string::npos) { const double a = now() - sent; ++answers; sum += a; most = std::max(most, a); sent = 0; next = t + 2300; if (a > 200) printf("  %.1f s: answered after %.0f ms\n", t / 1000, a); }
	}
	printf("  clicks %d, answered %d, avg %.0f ms, longest %.0f ms; frames stood at most %.0f ms, taken away %d times, told of %d\n", clicks, answers, sum / std::max(1, answers), most, stood, taken, g_stood);
	check(taken > 1 && g_stood == 2 * taken && stood < 1300, "a page without frames is woken", stood);
	check(answers >= clicks - taken - 1 && most < 200, "the other clicks are answered", most);
}

// the GPU process of the browser dies under two standing pages: what gives them their frames back, and how fast.
// first: plain frames of the game, then an Invalidate, then hidden and shown, then a reload
static DWORD kill_gpu()
{
	typedef LONG(NTAPI * qip_t)(HANDLE, ULONG, PVOID, ULONG, PULONG);
	static qip_t qip = (qip_t)GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryInformationProcess");
	DWORD killed = 0;
	HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
	PROCESSENTRY32W pe{sizeof(pe)};
	for (BOOL ok = Process32FirstW(snap, &pe); ok; ok = Process32NextW(snap, &pe))
	{
		if (pe.th32ParentProcessID != GetCurrentProcessId()) continue; // only a child of this test
		HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE, 0, pe.th32ProcessID);
		if (!h) continue;
		static char b[65536]; ULONG n = 0;
		if (qip(h, 60, b, sizeof b, &n) == 0)
		{
			struct us { USHORT len, max; wchar_t* p; }; const us* u = (const us*)b;
			if (std::wstring(u->p, u->len / 2).find(L"--type=gpu-process") != std::wstring::npos) TerminateProcess(h, 9), killed = pe.th32ProcessID;
		}
		CloseHandle(h);
	}
	CloseHandle(snap);
	return killed;
}
static void gpukill_probe(int only)
{
	if (only == 4) // as the game does it: the backend tells of the restart, all pages are reloaded; many times in a row
	{
		B::set_game_frames(true);
		for (const char* v : {"shown", "hid"}) B::create(v, "https://webui.local/p.html", 1280, 720, 1.f, g_mode);
		for (int i = 0; i < 600 && (g_loaded < 2 || !version("shown") || !version("hid")); ++i) frame("shown", [] {}), B::latch("hid", 0, false);
		B::set_hidden("hid", true);
		for (int round = 0; round < 8; ++round)
		{
			const DWORD id = kill_gpu();
			const double t = now();
			const unsigned was = version("shown");
			double told = 0;
			while (now() - t < 4000 && (!told || version("shown") == was))
				frame("shown", [&] { if (B::take_gpu_restart()) { told = now() - t; B::reload("shown"); B::reload("hid"); } });
			const double back = now() - t;
			frames("shown", 400);
			const double a = answer("shown", 10 + round);
			B::set_hidden("hid", false);
			frames("hid", 100);
			const double h = answer("hid", 100 + round);
			B::set_hidden("hid", true);
			printf("  kill %d (%u): told after %.0f ms, a picture after %.0f ms, data %.0f ms, the hidden page %.0f ms\n", round + 1, unsigned(id), told, back, a, h);
			check(told > 0 && back < 3000 && a < 1000 && h < 1000, "the pages are back", back);
		}
		return;
	}
	B::set_game_frames(true);
	const char* kicks[] = {"frames of the game", "invalidate", "hidden and shown", "reload"};
	for (int first = std::max(0, only); first < (only < 0 ? 4 : only + 1); ++first)
	{
		const std::string v = "k" + std::to_string(first);
		g_loaded = 0;
		B::create(v, "https://webui.local/p.html", 1280, 720, 1.f, g_mode);
		for (int i = 0; i < 600 && (!g_loaded || !version(v.c_str())); ++i) frame(v.c_str(), [] {});
		check(answer(v.c_str(), 1) < 1000, "answers before", 0);
		frames(v.c_str(), 1000);
		const DWORD id = kill_gpu();
		check(id != 0, "the GPU process killed", id);
		frames(v.c_str(), 1500);
		const unsigned was = version(v.c_str());
		const double t = now();
		if (first == 1) B::invalidate(v);
		if (first == 2) B::bench_host(v, 1);
		if (first == 3) B::reload(v);
		while (now() - t < 4000 && version(v.c_str()) == was) frame(v.c_str(), [] {});
		printf("  %-20s a new picture %s %.0f ms; ", kicks[first], version(v.c_str()) == was ? "NEVER" : "after", now() - t);
		frames(v.c_str(), 500);
		printf("then data -> picture %.0f ms\n", answer(v.c_str(), 2));
		fflush(stdout);
		B::destroy(v);
		for (int i = 0; i < 20; ++i) frame(v.c_str(), [] {});
	}
}

int wmain(int argc, wchar_t** argv)
{
	if (argc < 3) return 2;
	timeBeginPeriod(1);
	// Windows 11 gives a program without a window in sight the coarse timer all the same: Sleep(1) was 15 ms, a frame 31
	PROCESS_POWER_THROTTLING_STATE pt = {PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, 0};
	SetProcessInformation(GetCurrentProcess(), ProcessPowerThrottling, &pt, sizeof pt);
	const std::wstring dir = argv[2];
	CreateDirectoryW(dir.c_str(), nullptr);
	CreateDirectoryW((dir + L"\\web").c_str(), nullptr);
	std::ofstream(dir + L"\\web\\p.html", std::ios::binary) << R"(<!doctype html><html><body style="margin:0;background:transparent">
<div id=b style="width:200px;height:200px;background:#345;font:40px sans-serif">0</div><script type=module src=p.js></script></body></html>)";
	std::ofstream(dir + L"\\web\\p.js", std::ios::binary) << R"(const b = document.getElementById('b');
let anim=false,x=0,hidden=false;
const step=()=>{ if(anim){ b.style.transform=`translateX(${x=(x+3)%800}px)`; requestAnimationFrame(step); } };
webui.on((m)=>{ if(typeof m==='string') m=JSON.parse(m);
 if(m.type==='n'){ b.textContent=m.n; webui.send({n:m.n}); }
 if(m.type==='anim'){ anim=m.on; step(); }
 if(m.type==='webui.hidden'){ hidden=m.on; webui.send({hidden}); } });
)";
	std::ofstream(dir + L"\\web\\scroll.html", std::ios::binary) << R"(<!doctype html><html><style>
body{margin:0;overflow:hidden;font:13px sans-serif;color:#ccc}#w{position:absolute;inset:20px 290px;background:rgba(16,18,16,.93);border:1px solid #444}
.p{position:absolute;top:60px;bottom:20px;width:400px;background:rgba(30,34,30,.9);overflow:auto}.c{position:relative;height:96px;margin:4px;border:1px solid #555;background:linear-gradient(#1c1f1c,#262a26)}
.c:hover{border-color:#da4}.c img{width:300px;height:80px}.c b{position:absolute;right:4px;bottom:2px}</style><body><div id=w><div class=p id=a style="left:10px"></div><div class=p id=b style="left:900px"></div></div>
<script src=scroll.js></script></body></html>)";
	std::ofstream(dir + L"\\web\\scroll.js", std::ios::binary) << R"(const im=[...Array(12)].map((_,k)=>{const c=document.createElement('canvas');c.width=300;c.height=80;const g=c.getContext('2d');for(let i=0;i<200;i++){g.fillStyle=`hsla(${i*37+k*30} 30% 50% / .7)`;g.fillRect(i*131%300,i*47%80,30,9);}return c.toDataURL();});
const $=(i)=>document.getElementById(i);for(const p of [$('a'),$('b')])for(let i=0;i<60;i++)p.insertAdjacentHTML('beforeend',`<div class=c><img src="${im[i%12]}"><br>item ${i}<b>${i*7}</b></div>`);)";
	std::ofstream(dir + L"\\web\\tabs.html", std::ios::binary) << R"(<!doctype html><html><style>
body{margin:0;overflow:hidden;font:16px sans-serif;color:#ccc}#map{position:absolute;inset:80px 100px;overflow:hidden;contain:strict;background:#111}
#lay{position:absolute;transform-origin:0 0}#lay img,#lay canvas{position:absolute}#sp{position:absolute;left:0;top:0}#sp i{position:absolute;width:14px;height:14px;background:#da4}
#sp i:hover{background:#fff}#two{position:absolute;inset:80px 100px;background:#222}#two div:hover{background:#456}[hidden]{display:none!important}
</style><body><div id=map><div id=lay></div><div id=sp></div></div><div id=two hidden></div><div id=t>0</div><script type=module src=tabs.js></script></body></html>)";
	std::ofstream(dir + L"\\web\\tabs.js", std::ios::binary) << std::string("const CANVAS=") + (getenv("TABS_CANVAS") ? "1" : "0") + R"(;const $=(i)=>document.getElementById(i);
for(let k=0;k<25;k++){const c=document.createElement('canvas');c.width=1024;c.height=k?1024:2634;const g=c.getContext('2d');
 for(let i=0;i<900;i++){g.fillStyle=`hsl(${(i*37+k*50)%360} 30% ${20+i%30}%)`;g.fillRect((i*131)%1024,(i*197)%c.height,60,60);}
 const im=CANVAS?c:new Image();if(!CANVAS){im.src=c.toDataURL('image/jpeg',.9);await im.decode();}
 im.style.cssText=k?`left:${(k%5)*200}px;top:${(k/5|0)*400}px;width:200px;height:200px`:'left:0;top:0';$('lay').append(im);}
for(let i=0;i<150;i++){const e=document.createElement('i');e.style.left=(i*97%1700)+'px';e.style.top=(i*61%900)+'px';$('sp').append(e);}
for(let i=0;i<300;i++){const e=document.createElement('div');e.textContent='line '+i;e.style.cssText='display:inline-block;width:120px';$('two').append(e);}
let s=7,tab=0;const draw=()=>{$('lay').style.transform=`translate(${-s*300}px,${-s*700}px) scale(${s})`;};draw();
document.addEventListener('click',()=>{tab++;$('map').hidden=tab%2;$('two').hidden=!(tab%2);s=3+tab%5*2.5;requestAnimationFrame(draw);$('t').textContent=tab;webui.send({tab});});
webui.on((m)=>{if(typeof m==='string')m=JSON.parse(m);if(m.type==='spots'){$('t').textContent=m.n;$('sp').children[m.n%150].style.top=(m.n%900)+'px';}});
webui.send({ready:1});
)";
	B::config c;
	c.cef_dir = argv[1]; c.content_dir = dir + L"\\web"; c.cache_dir = dir + L"\\profile"; c.log_file = dir + L"\\cef.log";
	if (argc > 5 && (!wcscmp(argv[3], L"pda") || !wcscmp(argv[3], L"wheel"))) c.content_dir = argv[4]; // gamedata\\webui
	IDXGIFactory1* fac = nullptr; IDXGIAdapter1* ad = nullptr;
	if (SUCCEEDED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), (void**)&fac)) && SUCCEEDED(fac->EnumAdapters1(0, &ad)))
	{ DXGI_ADAPTER_DESC1 d; ad->GetDesc1(&d); c.has_adapter = true; c.adapter_low = d.AdapterLuid.LowPart; c.adapter_high = d.AdapterLuid.HighPart; }
	c.plain_shared = getenv("PLAIN") != nullptr; // the textures of DX10 (the bench only waits for them)
	if (getenv("CANT_OPEN")) c.can_open = [](void*) { return false; }; // a renderer that can't open them: cpu
	std::string err;
	if (!B::start(c, err)) { printf("start: %s\n", err.c_str()); return 1; }
	while (B::start_state() == 1) Sleep(5);
	if (B::start_state() != 2) { printf("start: %s\n", B::start_error()); return 1; }
	if (const char* m = getenv("PAINT")) g_mode = *m == 'c' ? B::paint_cpu : *m == 's' ? B::paint_shared : B::paint_gpu;
	if (const char* ms = getenv("GPU_MS")) { static gpu_load load; if (load.init(atof(ms))) g_gpu = &load; else printf("no gpu load\n"); }
	const std::wstring only = argc > 3 ? argv[3] : L"";
	if (only == L"site")
	{
		auto arg = [&](int i) { std::string s; if (argc > i) for (const wchar_t* p = argv[i]; *p; ++p) s += char(*p); return s; };
		site_probe(dir, argc > 4 ? arg(4) : "youtube", arg(5), argc > 6 ? _wtoi(argv[6]) : 12);
		check(B::shutdown(), "shutdown");
		return g_bad ? 1 : 0;
	}
	if (only == L"screen") { screen_probe(); check(B::shutdown(), "shutdown"); return g_bad ? 1 : 0; }
	if (only == L"pda" && argc > 5)
	{
		std::string fx; for (const wchar_t* p = argv[5]; *p; ++p) fx += char(*p);
		srand(argc > 7 ? _wtoi(argv[7]) : 1);
		pda_probe(fx, argc > 6 ? _wtoi(argv[6]) : 40);
		check(B::shutdown(), "shutdown");
		return g_bad ? 1 : 0;
	}
	if (only == L"back") { back_probe(); check(B::shutdown(), "shutdown"); return g_bad ? 1 : 0; }
	if (only == L"stand") { stand_probe(argc > 4 ? _wtoi(argv[4]) : 25); check(B::shutdown(), "shutdown"); return g_bad ? 1 : 0; }
	if (only == L"open") { open_probe(argc > 4 ? _wtoi(argv[4]) : 12); check(B::shutdown(), "shutdown"); return g_bad ? 1 : 0; }
	if (only == L"tabs") { tabs_probe(argc > 4 ? _wtoi(argv[4]) : 40); check(B::shutdown(), "shutdown"); return g_bad ? 1 : 0; }
	if (only == L"wheel") { std::string u; if (argc > 5) for (const wchar_t* p = argv[5]; *p; ++p) u += char(*p); wheel_probe(u.empty() ? "scroll.html" : u.c_str(), !u.empty()); check(B::shutdown(), "shutdown"); return g_bad ? 1 : 0; }
	if (only == L"scroll") { scroll_probe(argc > 4 ? _wtoi(argv[4]) : 6); check(B::shutdown(), "shutdown"); return g_bad ? 1 : 0; }
	if (only == L"gpukill") { gpukill_probe(argc > 4 ? _wtoi(argv[4]) : -1); B::shutdown(); return g_bad ? 1 : 0; }
	if (only == L"idle") { idle_probe(); B::shutdown(); return 0; }
	if (only == L"stress") { stress(argc > 4 ? _wtoi(argv[4]) : 40); check(B::shutdown(), "shutdown"); return g_bad ? 1 : 0; }
	if (only == L"reload") { for (int i = 0; i < 4; ++i) reload_probe(("r" + std::to_string(i)).c_str(), i); B::shutdown(); return 0; }
	if (only != L"cef") mode_test("game", true);
	if (only != L"game") mode_test("cef", false);
	check(B::shutdown(), "shutdown");
	printf(g_bad ? "FAILED %d\n" : "all ok\n", g_bad);
	return g_bad ? 1 : 0;
}
