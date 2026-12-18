// [ext:webui] the screen effects a page may ask for (through the kit's SDK, with the screen.fx / camera.fx permissions):
// the post-process of the game per view (slots that fade), the displacement map of a view into the distortion of the
// frame, a camera shake per view. All of it goes with its view (closed, reloaded) - webui.cpp calls clear_view/clear_all.
#pragma once

#include <string>

namespace webui_fx
{
	// the values of the game's post-process (SPPInfo); the defaults are neutral
	struct pp_params
	{
		float blur = 0.f, gray = 0.f;
		float dual_h = 0.f, dual_v = 0.f;
		float noise_intensity = 0.f, noise_grain = 1.f, noise_fps = 30.f;
		float base[3] = {.5f, .5f, .5f};
		float gray_c[3] = {.333f, .333f, .333f};
		float add[3] = {0.f, 0.f, 0.f};
		void clamp();
	};

	// slot 0..3 of the view; fade_ms 0..10000 from what is on the screen now
	void pp_set(const std::string& view, int slot, const pp_params& p, float fade_ms);
	// slot -1: all of the view
	void pp_clear(const std::string& view, int slot, float fade_ms);

	// the view's page is the displacement map (R,G offset, 0.5 none; B blur; A mask) of the frame; 0 - off.
	// One map at a time: the last call wins
	void displace(const std::string& view, float strength);

	// the camera turned by a smooth noise: amplitude 0..1 (1 = 1.5 degrees), period 20..2000 ms, 50..5000 ms long;
	// amplitude 0 stops it. One per view
	void shake(const std::string& view, float amplitude, float period_ms, float duration_ms);

	void clear_view(const std::string& view);		// all of it of the view
	void clear_screen(const std::string& view);	// the post-process and the displacement of the view
	void clear_camera(const std::string& view);	// the shake of the view
	void clear_all();
	void level_end();	// the level goes (the actor's camera with our effectors)

	// each frame (the main thread): the fades, the effectors in the actor's camera, the map for the renderer
	void update();
}
