#pragma once

// [ext:webui] the browser behind the web views: no engine types and no CEF here, so webui.cpp (C++17, the engine)
// and webui_backend_cef.cpp (C++20, CEF) meet only through this; another browser can stand behind it later.
//
// Threads: everything is called on the main thread of the game. The browser works on threads of its own; what it
// says (messages of the pages, loads, console) waits in a queue for poll().
//
// Frames: the browser paints into slots of its view (3 per view); latch() at the start of each game frame picks the
// newest finished slot, and that one stays the frame of the view for the whole game frame (frame() gives it to the
// renderer). A page can tag what it sends with the frame that shows it (window.webui.sendFrame): the tag goes into the
// pixels of that frame, so the engine knows which tagged message the latched frame shows (frame_seq) and holds a frame
// back until its message has come (the 3D models of a page follow the page exactly, see webui_icons3d.script).
#include <map>
#include <string>
#include <vector>

namespace webui_backend
{
	// how the pixels of the pages get to the renderer
	enum paint_mode
	{
		paint_cpu,		// CEF paints on the CPU, the renderer uploads the frame on the main thread (the old way, any DX)
		paint_shared,	// CEF paints on the CPU, a D3D11 device of the browser thread uploads it into a texture shared with
						// the renderer (keyed mutex); the main thread only copies on the GPU. DX11 only
		paint_gpu,		// CEF paints on the GPU (shared_texture_enabled, OnAcceleratedPaint): the browser thread copies
						// its texture into the shared one on the GPU; no pixels on the CPU at all. DX11 only
	};

	struct config
	{
		std::wstring	cef_dir;		// libcef.dll, its resources and webui_helper.exe
		std::wstring	content_dir;	// https://webui.local/<path> reads <content_dir>\<path>
		std::wstring	cache_dir;		// the profile of the browser (cookies, local storage)
		std::wstring	log_file;		// the log of CEF
		int				frame_rate = 60;// the most frames a second of a view
		bool			has_adapter = false;	// the renderer is DX11 and gave the adapter of its device: shared/gpu work
		unsigned		adapter_low = 0;		// its LUID
		long			adapter_high = 0;
		bool			devtools = false;		// -dbg: DevTools may open (their requests pass the filter)
	};

	// the modifiers of the input events
	enum
	{
		mod_shift	= 1 << 0,
		mod_ctrl	= 1 << 1,
		mod_alt		= 1 << 2,
		mod_left	= 1 << 3,	// the mouse buttons held
		mod_right	= 1 << 4,
		mod_middle	= 1 << 5,
	};

	enum mouse_button { mb_left, mb_middle, mb_right };

	enum event_kind
	{
		ev_message,		// webui.send(...) of a page: data - the string (JSON for objects), seq - its frame (sendFrame) or 0
		ev_control,		// webui.blur() / webui.close() of a page: data - "blur" / "close"
		ev_loaded,		// the main frame loaded: data - the HTTP status
		ev_load_error,	// the main frame failed: data - "<url>: <error>"
		ev_console,		// console.* of a page: data - "<source>:<line>: <text>"
	};

	struct event
	{
		std::string		view;
		event_kind		kind = ev_message;
		std::string		data;
		unsigned		seq = 0;
		std::string		url;			// ev_message: the URL of the frame that sent it (always https://webui.local/...)
		double			at_ms = 0;		// when the game got it (epoch ms, as performance.timeOrigin + now() of a page)
	};

	// the latched frame of a view (frame()). Valid until the next latch(): the browser does not touch it till then
	struct frame_info
	{
		unsigned		w = 0, h = 0;
		unsigned		version = 0;	// grows with each frame, never 0
		unsigned		seq = 0;		// the tag of the page in it (0 - none)
		// paint_cpu: BGRA, straight alpha, rows of w*4; dirty - what changed since the renderer took a frame (taken())
		const void*		bits = nullptr;
		unsigned		dirty_x = 0, dirty_y = 0, dirty_w = 0, dirty_h = 0;
		// paint_shared / paint_gpu: a D3D11 texture (BGRA, straight alpha) with a keyed mutex (key 0), the legacy
		// shared handle (ID3D11Device::OpenSharedResource); the whole frame
		void*			shared = nullptr;
	};

	// the counters of a view since the last call of stats(reset = true)
	struct view_stats
	{
		unsigned		paints = 0;			// frames CEF gave
		double			paint_ms = 0;		// the time of the browser thread in them (copy, upload)
		double			paint_ms_max = 0;
		double			paint_mpix = 0;		// megapixels copied on the CPU
		unsigned		latched = 0;		// new frames that reached the screen
		unsigned		held = 0;			// latches that waited for the message of the tag
		unsigned		dropped = 0;		// frames painted but never shown (a newer one came first)
		unsigned		mutex_waits = 0;	// slots the browser thread could not take at once
		// the latency: from a click / key / wheel sent to the page to the first frame painted after it; from a frame
		// painted to the game frame that shows it (latch)
		unsigned		input_frames = 0;
		double			input_ms = 0, input_ms_max = 0;
		double			latch_ms = 0, latch_ms_max = 0;	// over `latched` frames
		std::vector<float>	input_samples, latch_samples;	// the same, each (for the percentiles)
	};

	// libcef.dll must be loaded already (delay-load: the engine loads it from cef_dir first). false - error says why
	// starts CEF on a thread of its own (libcef.dll, CefInitialize, the D3D11 device): the game never waits for it.
	// false - it cannot start (error); then start_state(): 1 starting, 2 ready, 3 failed (start_error())
	bool	start		(const config& cfg, std::string& error);
	int		start_state	();
	const char* start_error();
	// closes the views, waits for them a little, shuts the browser down; false - views did not close in 5 s, the browser
	// is left running (the process ends without CefShutdown)
	bool	shutdown	();
	// the best mode this run can do, not above the asked one
	paint_mode	supported_mode(paint_mode wanted);

	// a view of w x h pixels; scale - pixels per CSS pixel (the page sees w/scale x h/scale)
	bool	create		(const std::string& view, const std::string& url, int w, int h, float scale, paint_mode mode,
						 int fps = 0);
	// the most frames a second of a view (1..240; 0 - the config's). CEF: above 60 only in the gpu paint mode
	void set_frame_rate(const std::string& view, int fps);
	// an editable element of the page has the focus (a text field: the keys are typing)
	bool text_input(const std::string& view);
	void	destroy		(const std::string& view);
	bool	exists		(const std::string& view);
	void	resize		(const std::string& view, int w, int h, float scale);
	void	navigate	(const std::string& view, const std::string& url);
	void	reload		(const std::string& view);
	void	execute		(const std::string& view, const std::string& js);	// only into a page of webui.local
	// a JSON string to window.webui of the page (its webui.on handlers): delivered by the helper only to the main frame
	// of a page of https://webui.local/
	void	send		(const std::string& view, const std::string& json);
	void	devtools	(const std::string& view);
	std::string	url		(const std::string& view);
	paint_mode	mode	(const std::string& view);

	// the input: x, y in CSS pixels of the page
	void	mouse_move	(const std::string& view, int x, int y, int mods, bool leave);
	void	mouse_click	(const std::string& view, int x, int y, mouse_button b, bool up, int clicks, int mods);
	void	mouse_wheel	(const std::string& view, int x, int y, int dx, int dy, int mods);
	// a key: vk - the virtual key, scan - the scan code (| 0x100 for the extended keys)
	void	key			(const std::string& view, int vk, int scan, bool up, int mods);
	void	key_char	(const std::string& view, wchar_t c, int mods);
	void	focus		(const std::string& view, bool on);

	// the start of a game frame: the newest finished frame of the view becomes its frame for this game frame (not one
	// whose tag came before its message). true - another frame than before
	// delivered_seq - the newest tag whose message Lua has (poll() gave it)
	// hold: Lua draws for the frames of this view (webui.frame_sync): a frame whose tag's message is not with Lua yet
	// waits (at most 2 game frames); otherwise frames never wait
	bool	latch		(const std::string& view, unsigned delivered_seq, bool hold);
	// a view nobody sees (kept loaded): no frames, no requestAnimationFrame, timers throttled
	void	set_hidden	(const std::string& view, bool hidden);
	// the latched frame; false - none yet
	bool	frame		(const std::string& view, frame_info& f);
	// the renderer has the frame of this version now (dirty starts again); us - the time of the main thread on it
	void	taken		(const std::string& view, unsigned version, unsigned us);
	// the main thread time of the renderer on the frames of the view (taken()) since the last reset: total, max (ms)
	void	main_stats	(const std::string& view, unsigned& frames, double& ms, double& ms_max, bool reset);
	void	stats		(const std::string& view, view_stats& s, bool reset);

	bool	poll		(event& e);
	// where the time of init() went
	const char*	init_report();
	// why shared / gpu do not work ("" - they do)
	const char*	gpu_error();

	// files of https://webui.local/ made by the engine, not on the disk (path: relative, '/'; "" data - remove);
	// any time, any thread
	void	set_file		(const std::string& path, const std::string& data);
	// HTML put into the <head> of the page at path when it is served (after the link of the themes); "" - none
	void	set_page_extra	(const std::string& path, const std::string& html);
	void	clear_page_extras();

	// the hosts the pages of each addon may reach besides https://webui.local/ (requests, navigation, connect-src;
	// https only; an addon reaches only its own). Everything else is cancelled. Any time, any thread
	void	set_allowed_hosts	(const std::map<std::string, std::vector<std::string>>& addon_hosts);

	// paths of https://webui.local/ the engine answers itself on the main thread (prefix: "tex/", "icon/", ...): a
	// request waits until poll_request() gives it and complete_request() answers it (status 200/404, mime, bytes)
	void	add_deferred		(const std::string& prefix);

	// the addon of a page: https://webui.local/addons/<folder>/... -> <folder>, another page of webui.local -> "core",
	// anything else (or a path with "..") -> "" (no rights). The path is read as the content handler reads it
	std::string	addon_of_url	(const std::string& url);
	bool	poll_request		(unsigned& id, std::string& path);
	void	complete_request	(unsigned id, int status, const std::string& mime, std::string data);
}
