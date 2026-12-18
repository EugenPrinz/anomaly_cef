// [ext:webui] world anchors: points of the world (a bone of an object, its centre, a fixed point) projected to a view
// each frame and sent to its page by the engine itself - no Lua per frame. webui.anchors(view, list) sets them.
#pragma once

#include <functional>
#include <string>
#include <vector>

namespace webui_anchors
{
	struct anchor
	{
		std::string	key;			// UTF-8, the page's name of it
		u16			id = 0xFFFF;	// an object (0xFFFF - a fixed point: pos)
		std::string	bone;			// its bone ("" - its centre, or its position)
		bool		center = false;	// the centre of its bounds, not its position
		Fvector		pos = {0.f, 0.f, 0.f};
		float		up = 0.f;		// metres up from the point
		bool		los = false;	// the line of sight wanted (rays, a few a frame)
		bool		use = false;	// flag 8 when the actor can use it now (it is what the actor looks at)
		// the engine's
		u16			bone_id = 0xFFFF;
		bool		bone_resolved = false;
		bool		visible = false;	// the last ray said so
		// what this frame's tick computed (the pins draw at it)
		float		last_x = 0.f, last_y = 0.f, last_dist = 0.f;
		int			last_flags = 0;
	};

	// replaces the set of the view (at most 32); empty - none
	void set(const std::string& view, std::vector<anchor>&& list);
	void clear(const std::string& view);
	void clear_all();

	// after the level updated (the camera of this frame): projects, casts a few rays, sends each view one message
	// {"type":"anchors","f":frame,"a":[[key,x,y,dist,flags],...]}; flags 1 on the screen, 2 line of sight, 4 the
	// object is gone, 8 usable now. size(view, w, h) gives the CSS size of a view that may get it (false - skip)
	void tick(const std::function<bool(const std::string&, float&, float&)>& size);

	// the anchor key of the view as this frame's tick computed it (CSS px of the view); false - no such anchor
	bool get(const std::string& view, const std::string& key, float& x, float& y, float& dist, int& flags);
}
