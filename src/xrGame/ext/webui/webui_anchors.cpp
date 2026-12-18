// [ext:webui] world anchors: see webui_anchors.h
#include "pch_script.h"
#include "webui_anchors.h"
#include "webui_backend.h"
#include "../../Level.h"
#include "../../Actor.h"
#include "../../GameObject.h"
#include "../../../Include/xrRender/Kinematics.h"
#include "../../../xrCDB/xr_collide_defs.h"

#include <map>

namespace webui_anchors
{
namespace
{
	std::map<std::string, std::vector<anchor>> g_sets; // view -> its anchors
	size_t g_ray_cursor = 0;						   // round robin of the rays over all anchors

	// the world point of an anchor; false - its object is gone
	bool world_point(anchor& a, Fvector& out)
	{
		if (a.id == 0xFFFF)
		{
			out = a.pos;
			out.y += a.up;
			return true;
		}
		CObject* o = Level().Objects.net_Find(a.id);
		CGameObject* go = o ? smart_cast<CGameObject*>(o) : nullptr;
		if (!go || go->getDestroy())
			return false;
		bool done = false;
		if (!a.bone.empty() && go->Visual())
			if (IKinematics* k = go->Visual()->dcast_PKinematics())
			{
				if (!a.bone_resolved)
				{
					a.bone_id = k->LL_BoneID(a.bone.c_str());
					a.bone_resolved = true;
				}
				if (a.bone_id != BI_NONE && a.bone_id < k->LL_BoneCount())
				{
					Fmatrix m;
					m.mul_43(go->XFORM(), k->LL_GetTransform(a.bone_id));
					out = m.c;
					done = true;
				}
			}
		if (!done)
		{
			if (a.center)
				go->Center(out);
			else
				out = go->Position();
		}
		out.y += a.up;
		return true;
	}

	// a ray from the camera: nothing in the way, or the first thing hit is the object itself
	bool line_of_sight(const anchor& a, const Fvector& p)
	{
		const Fvector& from = Device.vCameraPosition;
		Fvector dir;
		dir.sub(p, from);
		const float dist = dir.magnitude();
		if (dist < 0.05f)
			return true;
		dir.div(dist);
		collide::rq_result r;
		r.set(nullptr, dist, -1);
		CObject* ignore = g_actor; // not Actor(): it needs the game object
		if (!Level().ObjectSpace.RayPick(from, dir, dist, collide::rqtBoth, r, ignore))
			return true;
		if (r.O && a.id != 0xFFFF && r.O->ID() == a.id)
			return true;
		return r.range >= dist - 0.25f;
	}

	void append_json_string(std::string& s, const std::string& v)
	{
		s += '"';
		for (const char c : v)
		{
			if (c == '"' || c == '\\')
				s += '\\', s += c;
			else if ((unsigned char)c < 0x20)
			{
				char e[8];
				xr_sprintf(e, "\\u%04x", unsigned((unsigned char)c));
				s += e;
			}
			else
				s += c;
		}
		s += '"';
	}
} // namespace

void set(const std::string& view, std::vector<anchor>&& list)
{
	if (list.size() > 32)
		list.resize(32);
	if (list.empty())
	{
		g_sets.erase(view);
		return;
	}
	// what the rays said stays for the keys kept (a set replaced every 250 ms keeps its line of sight)
	auto old = g_sets.find(view);
	if (old != g_sets.end())
		for (anchor& n : list)
			for (const anchor& o : old->second)
				if (o.key == n.key && o.id == n.id)
				{
					n.visible = o.visible;
					break;
				}
	g_sets[view] = std::move(list);
}

void clear(const std::string& view) { g_sets.erase(view); }

bool get(const std::string& view, const std::string& key, float& x, float& y, float& dist, int& flags)
{
	auto v = g_sets.find(view);
	if (v == g_sets.end())
		return false;
	for (const anchor& a : v->second)
		if (a.key == key)
		{
			x = a.last_x, y = a.last_y, dist = a.last_dist, flags = a.last_flags;
			return true;
		}
	return false;
}

void clear_all() { g_sets.clear(); }

void tick(const std::function<bool(const std::string&, float&, float&)>& size)
{
	if (g_sets.empty() || !g_pGameLevel)
		return;
	CActor* actor = g_actor; // not Actor(): it needs the game object (tick runs only with a level)
	const CGameObject* looking = actor ? actor->ObjectWeLookingAt() : nullptr;
	Fmatrix full;
	full.mul(Device.mProject, Device.mView);

	// the rays: at most 4 a frame, in turn over all the anchors that want one
	size_t total = 0;
	for (auto& v : g_sets)
		total += v.second.size();
	int rays = 0;
	if (total)
	{
		for (size_t n = 0; n < total && rays < 4; ++n)
		{
			size_t i = (g_ray_cursor + n) % total;
			for (auto& v : g_sets)
			{
				if (i >= v.second.size())
				{
					i -= v.second.size();
					continue;
				}
				anchor& a = v.second[i];
				Fvector p;
				if (a.los && world_point(a, p))
				{
					a.visible = line_of_sight(a, p);
					++rays;
				}
				break;
			}
		}
		g_ray_cursor = (g_ray_cursor + 4) % total;
	}

	for (auto& v : g_sets)
	{
		float w, h;
		if (!size(v.first, w, h) || w <= 0.f || h <= 0.f)
			continue;
		std::string s = "{\"type\":\"anchors\",\"f\":" + std::to_string(Device.dwFrame) + ",\"a\":[";
		bool first = true;
		for (anchor& a : v.second)
		{
			Fvector p;
			int flags = 0;
			float x = 0.f, y = 0.f, dist = 0.f;
			if (!world_point(a, p))
				flags |= 4;
			else
			{
				dist = Device.vCameraPosition.distance_to(p);
				Fvector4 c;
				full.transform(c, p);
				const bool front = c.w > 0.0001f;
				const float iw = 1.f / (front ? c.w : _max(-c.w, 0.0001f));
				float nx = c.x * iw, ny = c.y * iw;
				if (!front) // behind the camera: the other side, to point at it from an edge
					nx = -nx, ny = -ny;
				if (front && nx >= -1.f && nx <= 1.f && ny >= -1.f && ny <= 1.f)
					flags |= 1;
				x = clampr((nx * 0.5f + 0.5f) * w, 0.f, w);
				y = clampr((0.5f - ny * 0.5f) * h, 0.f, h);
				if (!a.los || a.visible)
					flags |= 2;
				if (a.use && looking && looking->ID() == a.id)
					flags |= 8;
			}
			a.last_x = x, a.last_y = y, a.last_dist = dist, a.last_flags = flags;
			char num[96];
			xr_sprintf(num, ",%.1f,%.1f,%.2f,%d]", x, y, dist, flags);
			s += first ? "[" : ",[";
			first = false;
			append_json_string(s, a.key);
			s += num;
		}
		s += "]}";
		webui_backend::send(v.first, s);
	}
}
} // namespace webui_anchors
