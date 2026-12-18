// [ext:webui] the screen effects of pages: see webui_fx.h
#include "pch_script.h"
#include "webui_fx.h"
#include "../../Actor.h"
#include "../../ActorEffector.h"
#include "../../../xrEngine/CameraManager.h"
#include "../../../xrEngine/EffectorPP.h"
#include "../../../xrEngine/Effector.h"
#include "../../../xrEngine/webui_textures.h"

#include <map>
#include <string>

namespace webui_fx
{
void clear_all();
namespace
{
	// the types of our effectors in the actor's camera (the scripts use effCustomEffectorStartID + their id: these are
	// below it)
	const EEffectorPPType	kPPType = EEffectorPPType(effCustomEffectorStartID - 731);
	const ECamEffectorType	kCamType = ECamEffectorType(effCustomEffectorStartID - 732);

	u32 now() { return Device.dwTimeContinual; }

	float lerpf(float a, float b, float t) { return a + (b - a) * t; }

	pp_params lerp(const pp_params& a, const pp_params& b, float t)
	{
		pp_params r;
		r.blur = lerpf(a.blur, b.blur, t);
		r.gray = lerpf(a.gray, b.gray, t);
		r.dual_h = lerpf(a.dual_h, b.dual_h, t);
		r.dual_v = lerpf(a.dual_v, b.dual_v, t);
		r.noise_intensity = lerpf(a.noise_intensity, b.noise_intensity, t);
		r.noise_grain = lerpf(a.noise_grain, b.noise_grain, t);
		r.noise_fps = lerpf(a.noise_fps, b.noise_fps, t);
		for (int i = 0; i < 3; ++i)
		{
			r.base[i] = lerpf(a.base[i], b.base[i], t);
			r.gray_c[i] = lerpf(a.gray_c[i], b.gray_c[i], t);
			r.add[i] = lerpf(a.add[i], b.add[i], t);
		}
		return r;
	}

	// a slot: from what was on the screen to the target, over the fade; a clearing one goes when it is neutral
	struct slot_t
	{
		pp_params	from, to;
		u32			start = 0, fade = 0;
		bool		clearing = false;
		pp_params now() const
		{
			if (!fade)
				return to;
			const float t = clampr(float(::webui_fx::now() - start) / float(fade), 0.f, 1.f);
			return lerp(from, to, t);
		}
		bool done() const { return clearing && (::webui_fx::now() - start) >= fade; }
	};
	std::map<std::string, std::map<int, slot_t>> g_slots; // view -> slot -> its state

	// the sum of the slots: neutral + each one's difference from neutral (as the game sums its effectors), clamped
	pp_params total()
	{
		const pp_params n;
		pp_params t;
		for (const auto& v : g_slots)
			for (const auto& s : v.second)
			{
				const pp_params c = s.second.now();
				t.blur += c.blur - n.blur;
				t.gray += c.gray - n.gray;
				t.dual_h += c.dual_h - n.dual_h;
				t.dual_v += c.dual_v - n.dual_v;
				t.noise_intensity += c.noise_intensity - n.noise_intensity;
				t.noise_grain += c.noise_grain - n.noise_grain;
				t.noise_fps += c.noise_fps - n.noise_fps;
				for (int i = 0; i < 3; ++i)
				{
					t.base[i] += c.base[i] - n.base[i];
					t.gray_c[i] += c.gray_c[i] - n.gray_c[i];
					t.add[i] += c.add[i] - n.add[i];
				}
			}
		t.clamp();
		return t;
	}

	class pp_effector;
	pp_effector* g_pp = nullptr;

	// one effector of ours in the actor's camera for all the views: the camera manager owns it (deletes it when it is
	// removed: a level ends, or Process says there is nothing)
	class pp_effector : public CEffectorPP
	{
	public:
		pp_effector() : CEffectorPP(kPPType, 1.e6f, true) {}
		~pp_effector() override
		{
			if (g_pp == this)
				g_pp = nullptr;
		}
		BOOL Valid() override { return TRUE; }
		BOOL Process(SPPInfo& pp) override
		{
			if (g_slots.empty())
				return FALSE; // removed
			const pp_params t = total();
			pp.blur = t.blur;
			pp.gray = t.gray;
			pp.duality.set(t.dual_h, t.dual_v);
			pp.noise.set(t.noise_intensity, t.noise_grain, t.noise_fps);
			pp.color_base.set(t.base[0], t.base[1], t.base[2]);
			pp.color_gray.set(t.gray_c[0], t.gray_c[1], t.gray_c[2]);
			pp.color_add.set(t.add[0], t.add[1], t.add[2]);
			return TRUE;
		}
	};

	// --- the shake: a smooth noise of three angles per view, summed
	struct shake_t
	{
		float	amp = 0.f;		// radians at most
		float	period = 0.2f;	// seconds
		u32		start = 0, length = 0;
		float	seed = 0.f;
	};
	std::map<std::string, shake_t> g_shakes;

	// a smooth noise in -1..1: two sines of unrelated rates
	float wobble(float t, float seed) { return 0.6f * _sin(t * 6.2831853f + seed) + 0.4f * _sin(t * 13.7f + seed * 2.3f); }

	class shake_effector;
	shake_effector* g_cam = nullptr;

	class shake_effector : public CEffectorCam
	{
	public:
		shake_effector() : CEffectorCam(kCamType, 1.e6f) {}
		~shake_effector() override
		{
			if (g_cam == this)
				g_cam = nullptr;
		}
		BOOL Valid() override { return TRUE; }
		BOOL ProcessCam(SCamEffectorInfo& info) override
		{
			const u32 t = now();
			float h = 0.f, p = 0.f, b = 0.f;
			for (auto it = g_shakes.begin(); it != g_shakes.end();)
			{
				const shake_t& s = it->second;
				const u32 age = t - s.start;
				if (age >= s.length)
				{
					it = g_shakes.erase(it);
					continue;
				}
				// full for the first 70%, then out
				const float life = float(age) / float(s.length);
				const float k = s.amp * (life < 0.7f ? 1.f : (1.f - life) / 0.3f);
				const float x = float(age) / 1000.f / s.period;
				h += k * wobble(x, s.seed);
				p += k * wobble(x, s.seed + 1.7f);
				b += k * 0.5f * wobble(x, s.seed + 3.1f);
				++it;
			}
			if (g_shakes.empty())
				return FALSE; // removed
			const float lim = deg2rad(1.5f);
			h = clampr(h, -lim, lim), p = clampr(p, -lim, lim), b = clampr(b, -lim, lim);
			Fmatrix M;
			M.identity();
			M.k.set(info.d);
			M.j.set(info.n);
			M.i.crossproduct(info.n, info.d);
			Fmatrix R;
			R.setHPB(h, p, b);
			Fmatrix T;
			T.mul(M, R);
			info.d.set(T.k);
			info.n.set(T.j);
			return TRUE;
		}
	};

	CCameraManager* actor_cameras()
	{
		// not Actor(): it asserts GameID(), which reads the game object - none in the main menu
		CActor* a = g_pGameLevel ? g_actor : nullptr;
		return a ? &a->Cameras() : nullptr;
	}

	// the displacement map: the view, its strength
	std::string	g_displace_view;
	float		g_displace_strength = 0.f;

	void publish_displace()
	{
		if (g_displace_view.empty() || g_displace_strength <= 0.f)
		{
			g_webui_displace_texture[0] = 0;
			g_webui_displace_strength = 0.f;
			return;
		}
		xr_sprintf(g_webui_displace_texture, "%s%s", WEBUI_TEXTURE_PREFIX, g_displace_view.c_str());
		g_webui_displace_strength = g_displace_strength;
	}
} // namespace

void pp_params::clamp()
{
	blur = clampr(blur, 0.f, 1.f);
	gray = clampr(gray, 0.f, 1.f);
	dual_h = clampr(dual_h, 0.f, .2f);
	dual_v = clampr(dual_v, 0.f, .2f);
	noise_intensity = clampr(noise_intensity, 0.f, 1.f);
	noise_grain = clampr(noise_grain, .1f, 2.f);
	noise_fps = clampr(noise_fps, 1.f, 60.f);
	for (int i = 0; i < 3; ++i)
	{
		base[i] = clampr(base[i], 0.f, 1.f);
		gray_c[i] = clampr(gray_c[i], 0.f, 1.f);
		add[i] = clampr(add[i], -1.f, 1.f);
	}
}

void pp_set(const std::string& view, int slot, const pp_params& p, float fade_ms)
{
	if (view.empty() || slot < 0 || slot > 3)
		return;
	slot_t& s = g_slots[view][slot];
	s.from = s.now(); // a new slot: neutral
	s.to = p;
	s.to.clamp();
	s.start = now();
	s.fade = u32(clampr(fade_ms, 0.f, 10000.f));
	s.clearing = false;
}

void pp_clear(const std::string& view, int slot, float fade_ms)
{
	auto v = g_slots.find(view);
	if (v == g_slots.end())
		return;
	for (auto& it : v->second)
		if (slot < 0 || it.first == slot)
		{
			slot_t& s = it.second;
			s.from = s.now();
			s.to = pp_params();
			s.start = now();
			s.fade = u32(clampr(fade_ms, 0.f, 10000.f));
			s.clearing = true;
		}
}

void displace(const std::string& view, float strength)
{
	strength = clampr(strength, 0.f, 1.f);
	if (strength <= 0.f)
	{
		if (view == g_displace_view)
			g_displace_view.clear();
	}
	else
		g_displace_view = view;
	g_displace_strength = strength;
	publish_displace();
}

void shake(const std::string& view, float amplitude, float period_ms, float duration_ms)
{
	amplitude = clampr(amplitude, 0.f, 1.f);
	if (amplitude <= 0.f)
	{
		g_shakes.erase(view);
		return;
	}
	shake_t s;
	s.amp = amplitude * deg2rad(1.5f);
	s.period = clampr(period_ms, 20.f, 2000.f) / 1000.f;
	s.length = u32(clampr(duration_ms, 50.f, 5000.f));
	s.start = now();
	s.seed = ::Random.randF(0.f, 100.f);
	g_shakes[view] = s;
}

void clear_screen(const std::string& view)
{
	g_slots.erase(view);
	if (view == g_displace_view)
	{
		g_displace_view.clear();
		publish_displace();
	}
}

void clear_camera(const std::string& view) { g_shakes.erase(view); }

void clear_view(const std::string& view)
{
	clear_screen(view);
	clear_camera(view);
}

// the level ends: the actor's camera manager frees our effectors with it (forgotten here, never used again)
void level_end()
{
	clear_all();
	g_pp = nullptr;
	g_cam = nullptr;
}

void clear_all()
{
	g_slots.clear();
	g_shakes.clear();
	g_displace_view.clear();
	publish_displace();
}

void update()
{
	// the cleared slots that faded out go
	for (auto v = g_slots.begin(); v != g_slots.end();)
	{
		for (auto s = v->second.begin(); s != v->second.end();)
			s = s->second.done() ? v->second.erase(s) : std::next(s);
		v = v->second.empty() ? g_slots.erase(v) : std::next(v);
	}
	CCameraManager* cam = actor_cameras();
	if (!cam)
		return; // no level, no actor: the effects wait (the map still goes to the renderer)
	if (!g_slots.empty() && !g_pp)
	{
		g_pp = new pp_effector();
		cam->AddPPEffector(g_pp);
	}
	if (!g_shakes.empty() && !g_cam)
	{
		g_cam = new shake_effector();
		cam->AddCamEffector(g_cam);
	}
}
} // namespace webui_fx
