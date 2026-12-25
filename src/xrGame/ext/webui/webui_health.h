// [ext:webui] the health of a view, as pure logic (no engine, no CEF: tools\tests\webui_core tests it): a page that never
// paints after it was opened, a view that stopped painting (asked to repaint, then reloaded), the time from "show it"
// to its first frame on the screen, and how many crashes of its page process a minute are reloaded.
#pragma once

#include <vector>

namespace webui_health
{
	// the times, ms
	const double kNoFrameAfterOpen = 15000;	// opened, painting, no frame of its page yet: "timeout"
	const double kStillBeforeProbe = 10000;	// shown, painting, no new frame this long: ask a repaint
	const double kProbeAnswer = 5000;		// no frame after the repaint was asked: "stalled", reload it
	const double kCrashWindow = 60000;		// crashes of the page process counted this long
	const unsigned kCrashReloads = 3;		// reloaded at most this many times in kCrashWindow, then "failed"

	struct view_health
	{
		double		opened = 0;			// open / navigate / reload
		unsigned	open_version = 0;	// the frame then
		bool		first_seen = false;	// a frame of this page came
		bool		timeout_told = false;
		double		last_change = 0;	// the last new frame
		unsigned	last_version = 0;
		double		probe_at = 0;		// a repaint asked
		double		asked = 0;			// "show it" (open, unhide, focus): the first frame after it is logged
		unsigned	asked_version = 0;
		std::vector<double> crashes;
	};

	struct result
	{
		bool	first_frame = false;	// on the screen first_ms after it was asked
		double	first_ms = 0;
		bool	timeout = false;		// no frame since it was opened
		bool	probe = false;			// ask a repaint (CefBrowserHost::Invalidate)
		bool	stalled = false;		// no frame after the repaint either: reload it
	};

	inline void opened(view_health& h, double now, unsigned version)
	{
		h.opened = now;
		h.open_version = version;
		h.first_seen = false;
		h.timeout_told = false;
		h.last_version = version;
		h.last_change = now;
		h.probe_at = 0;
	}

	inline void asked(view_health& h, double now, unsigned version)
	{
		h.asked = now;
		h.asked_version = version;
	}

	// each frame: version - the latest frame of the view; painting - its browser makes frames (made, not hidden);
	// visible - it is drawn now (over the HUD, the menu, focused, on a model)
	inline result tick(view_health& h, double now, unsigned version, bool painting, bool visible)
	{
		result r;
		if (version != h.last_version)
		{
			h.last_version = version;
			h.last_change = now;
			h.probe_at = 0;
			if (version != h.open_version)
				h.first_seen = true;
		}
		if (h.asked && visible && version && version != h.asked_version)
		{
			r.first_frame = true;
			r.first_ms = now - h.asked;
			h.asked = 0;
		}
		if (!painting)
		{
			h.last_change = now; // nothing is expected of a hidden page
			h.probe_at = 0;
			return r;
		}
		if (!h.first_seen && !h.timeout_told && now - h.opened > kNoFrameAfterOpen)
		{
			r.timeout = true;
			h.timeout_told = true;
		}
		if (visible && h.first_seen)
		{
			if (!h.probe_at && now - h.last_change > kStillBeforeProbe)
			{
				r.probe = true;
				h.probe_at = now;
			}
			else if (h.probe_at && now - h.probe_at > kProbeAnswer)
			{
				r.stalled = true;
				h.probe_at = 0;
				h.last_change = now;
			}
		}
		else
			h.probe_at = 0;
		return r;
	}

	// the page process of the view ended: true - reload it, false - it crashed too often: give it up
	inline bool crash(view_health& h, double now)
	{
		std::vector<double> kept;
		for (double t : h.crashes)
			if (now - t < kCrashWindow)
				kept.push_back(t);
		kept.push_back(now);
		h.crashes = kept;
		return h.crashes.size() <= kCrashReloads;
	}
}
