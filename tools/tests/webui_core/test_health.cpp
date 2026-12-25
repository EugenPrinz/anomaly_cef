// the health logic of a view (src\xrGame\ext\webui\webui_health.h) without the engine and CEF
#include "../../../src/xrGame/ext/webui/webui_health.h"
#include <cstdio>
using namespace webui_health;
static int fails = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #c); ++fails; } } while (0)

int main()
{
	{ // a page that never paints: one timeout after 15 s, not before, not twice
		view_health h; opened(h, 0, 0);
		CHECK(!tick(h, 14000, 0, true, true).timeout);
		CHECK(tick(h, 15100, 0, true, true).timeout);
		CHECK(!tick(h, 30000, 0, true, true).timeout);
	}
	{ // a hidden page owes nothing
		view_health h; opened(h, 0, 0);
		for (double t = 0; t < 60000; t += 1000) CHECK(!tick(h, t, 0, false, false).timeout);
	}
	{ // the first frame on the screen: logged once, with the time from "show it"
		view_health h; opened(h, 0, 0); asked(h, 100, 0);
		result r = tick(h, 400, 0, true, true); CHECK(!r.first_frame);
		r = tick(h, 520, 7, true, true); CHECK(r.first_frame && r.first_ms == 420);
		CHECK(!tick(h, 600, 8, true, true).first_frame);
	}
	{ // a preloaded page shown again: its old frame does not count, the next one does
		view_health h; opened(h, 0, 0); tick(h, 50, 3, false, false);
		asked(h, 1000, 3);
		CHECK(!tick(h, 1010, 3, true, true).first_frame);
		CHECK(tick(h, 1040, 4, true, true).first_frame);
	}
	{ // a still page: a repaint is asked after 10 s; it answers: no stall
		view_health h; opened(h, 0, 0); tick(h, 100, 1, true, true);
		CHECK(!tick(h, 9000, 1, true, true).probe);
		CHECK(tick(h, 10200, 1, true, true).probe);
		CHECK(!tick(h, 10300, 1, true, true).probe);
		result r = tick(h, 10400, 2, true, true); CHECK(!r.stalled && !r.probe);
	}
	{ // a dead view (a lost GPU process): the repaint does not come: stalled once, then the wait starts again
		view_health h; opened(h, 0, 0); tick(h, 100, 1, true, true);
		CHECK(tick(h, 10200, 1, true, true).probe);
		CHECK(!tick(h, 14000, 1, true, true).stalled);
		CHECK(tick(h, 15300, 1, true, true).stalled);
		CHECK(!tick(h, 15400, 1, true, true).stalled);
	}
	{ // not drawn (hud off): no probe
		view_health h; opened(h, 0, 0); tick(h, 100, 1, true, true);
		CHECK(!tick(h, 20000, 1, true, false).probe);
	}
	{ // crashes: 3 reloads a minute, the 4th gives up; a minute later reloads again
		view_health h;
		CHECK(crash(h, 0)); CHECK(crash(h, 1000)); CHECK(crash(h, 2000)); CHECK(!crash(h, 3000));
		CHECK(crash(h, 63500));
	}
	{ // reopened (navigate / reload after a stall): the timeout counts again
		view_health h; opened(h, 0, 0);
		CHECK(tick(h, 16000, 0, true, true).timeout);
		opened(h, 20000, 0);
		CHECK(tick(h, 35100, 0, true, true).timeout);
	}
	std::printf("%s (%d failed)\n", fails ? "FAILED" : "ok", fails);
	return fails ? 1 : 0;
}
