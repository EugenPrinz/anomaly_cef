// [ext:webui] the "studio" preview of the 3D icons of the web views (DX11).
//
// The models of the cells of a page (webui_icons3d.script -> webui.preview_*) are not drawn in the world or in the HUD
// pass: here, in the UI pass right under the page, each into the rect of its cell of a render target of its own
// ("$user$webui_preview", cleared transparent), with a camera of its own (a narrow perspective framed to the cell),
// a fixed light rig and no environment - no sun, no fog, no rain, no night, no tonemapping, no bloom, no DOF. The
// shaders are script shaders of the mod (gamedata\shaders\r3\webui_preview*.s/.vs/.ps): the base texture of the model,
// its bump (normal + gloss), a key, a fill and a rim light and a constant ambient, alpha test for the aref models. The
// visual draws itself (its own geometry, skinning and bones), only with this shader: rigid and 1..4-bone skinned
// models alike (the vertex shader is compiled per skinning mode, as the engine does for every model shader).
//
// xrGame calls g_webui_preview_draw (xrEngine\webui_textures.h) from the main thread, in the UI pass.
#include "stdafx.h"

#ifdef USE_DX11
#include "../xrRender/ResourceManager.h"
#include "../xrRender/dxRenderDeviceRender.h"
#include "../xrRender/FBasicVisual.h"
#include "../xrRender/FHierrarhyVisual.h"
#include "../../xrEngine/webui_textures.h"

#include <map>
#include <string>

namespace
{
	const char kTarget[] = "$user$webui_preview";
	const char kDepth[] = "$user$webui_preview_zb";

	ref_rt	g_rt, g_zb;
	u32		g_w = 0, g_h = 0;

	struct preview_shader
	{
		ref_shader	sh;
		float		aref = -1.f;	// the alpha test of the model's own shader (0.5) or none (-1)
	};
	// by texture, skinning and alpha test: what the shader depends on (visuals come and go, their textures stay)
	std::map<std::string, preview_shader> g_shaders;

	preview_shader* shader_for(dxRender_Visual* v)
	{
		LPCSTR tex = v->getDebugTexture();
		LPCSTR shd = v->getDebugShader();
		if (!tex || !*tex)
			return nullptr;
		const bool aref = shd && strstr(shd, "aref");
		string256 key;
		xr_sprintf(key, "%s|%d|%d", tex, int(v->skinning), aref ? 1 : 0);
		auto it = g_shaders.find(key);
		if (it != g_shaders.end())
			return it->second.sh ? &it->second : nullptr;

		preview_shader& p = g_shaders[key];
		p.aref = aref ? 0.5f : -1.f;
		// the bump of the texture (normal + gloss, and its "#" error map), as the model shaders of the engine take it
		const shared_str bump = DEV->m_textures_description.GetBumpName(tex);
		string_path list;
		if (bump.size())
			xr_sprintf(list, "%s,%s", tex, bump.c_str());
		else
			xr_strcpy(list, tex);
		const s32 was = ::Render->m_skinning;
		::Render->m_skinning = v->skinning; // the vertex shader for its skinning mode (_CreateVS)
		p.sh.create(bump.size() ? "webui_preview" : "webui_preview_flat", list);
		::Render->m_skinning = was;
		return p.sh ? &p : nullptr;
	}

	void draw_visual(dxRender_Visual* v, const WebUIPreviewItem& item)
	{
		if (!v)
			return;
		if (FHierrarhyVisual* h = dynamic_cast<FHierrarhyVisual*>(v))
		{
			for (IRenderVisual* child : h->children)
				draw_visual(static_cast<dxRender_Visual*>(child), item);
			return;
		}
		preview_shader* p = shader_for(v);
		if (!p)
			return;
		RCache.set_Shader(p->sh);
		RCache.set_c("webui_light", item.key, item.fill, item.rim, item.ambient);
		RCache.set_c("webui_params", p->aref, 0.f, 0.f, 0.f);
		v->Render(1.f);
	}

	// the shaders of all the parts of a model, made now (the first draw of a model compiled them: a spike)
	void prepare_visual(dxRender_Visual* v)
	{
		if (!v)
			return;
		if (FHierrarhyVisual* h = dynamic_cast<FHierrarhyVisual*>(v))
		{
			for (IRenderVisual* child : h->children)
				prepare_visual(static_cast<dxRender_Visual*>(child));
			return;
		}
		shader_for(v);
	}

	void webui_preview_prepare(void* visual)
	{
		prepare_visual(static_cast<dxRender_Visual*>(static_cast<IRenderVisual*>(visual)));
	}

	bool ensure_target()
	{
		const u32 w = Device.dwWidth, h = Device.dwHeight;
		if (g_rt && g_zb && g_w == w && g_h == h)
			return true;
		g_rt = nullptr;
		g_zb = nullptr;
		g_rt.create(kTarget, w, h, D3DFMT_A8R8G8B8);
		g_zb.create(kDepth, w, h, D3DFMT_D24S8);
		g_w = w;
		g_h = h;
		return g_rt && g_rt->pRT && g_zb && g_zb->pZRT;
	}

	const char* webui_preview_draw(const WebUIPreviewItem* items, unsigned count)
	{
		if (!count || !ensure_target())
			return "";

		// what the UI pass had: it goes on after this
		ID3DRenderTargetView* rt0 = RCache.get_RT(0);
		ID3DRenderTargetView* rt1 = RCache.get_RT(1);
		ID3DRenderTargetView* rt2 = RCache.get_RT(2);
		ID3DDepthStencilView* zb0 = RCache.get_ZB();
		UINT nvp = 1;
		D3D11_VIEWPORT vp0;
		HW.pContext->RSGetViewports(&nvp, &vp0);
		const Fmatrix W0 = RCache.get_xform_world(), V0 = RCache.get_xform_view(), P0 = RCache.get_xform_project();

		RCache.set_RT(g_rt->pRT, 0);
		RCache.set_RT(nullptr, 1);
		RCache.set_RT(nullptr, 2);
		RCache.set_ZB(g_zb->pZRT);
		const FLOAT clear[4] = {0.f, 0.f, 0.f, 0.f};
		HW.pContext->ClearRenderTargetView(g_rt->pRT, clear);
		HW.pContext->ClearDepthStencilView(g_zb->pZRT, D3D11_CLEAR_DEPTH | D3D11_CLEAR_STENCIL, 1.f, 0);
		RCache.set_xform_view(Fidentity);
		// the state of each shader turns the scissor off again (set_Shader): on for all of them, as dxUIRender does
		StateManager.OverrideScissoring(true, TRUE);

		for (unsigned i = 0; i < count; ++i)
		{
			const WebUIPreviewItem& it = items[i];
			if (!it.visual || it.w <= 0 || it.h <= 0)
				continue;
			// the cell: its own viewport, its own scissor, its own projection
			D3D11_VIEWPORT vp = {float(it.x), float(it.y), float(it.w), float(it.h), 0.f, 1.f};
			HW.pContext->RSSetViewports(1, &vp);
			Irect r;
			r.set(it.x, it.y, it.x + it.w, it.y + it.h);
			if (it.cw > 0 && it.ch > 0) // the part of the cell its scroll area shows
			{
				r.x1 = _max(r.x1, it.cx), r.y1 = _max(r.y1, it.cy);
				r.x2 = _min(r.x2, it.cx + it.cw), r.y2 = _min(r.y2, it.cy + it.ch);
				if (r.x2 <= r.x1 || r.y2 <= r.y1)
					continue;
			}
			RCache.set_Scissor(&r);
			Fmatrix P;
			P.build_projection_HAT(it.tan_half_fov, float(it.h) / float(it.w), it.znear, it.zfar);
			RCache.set_xform_project(P);
			Fmatrix W;
			CopyMemory(&W, it.xform, sizeof(W));
			RCache.set_xform_world(W);
			draw_visual(static_cast<dxRender_Visual*>((IRenderVisual*)it.visual), it);
		}

		StateManager.OverrideScissoring(false, FALSE);
		RCache.set_Scissor(nullptr);
		RCache.set_RT(rt0, 0);
		RCache.set_RT(rt1, 1);
		RCache.set_RT(rt2, 2);
		RCache.set_ZB(zb0);
		HW.pContext->RSSetViewports(1, &vp0);
		RCache.set_xform_world(W0);
		RCache.set_xform_view(V0);
		RCache.set_xform_project(P0);
		return kTarget;
	}

	// the displacement map of a page (webui_fx): its shader per texture
	ref_shader	g_displace_shader;
	std::string	g_displace_for;

	void webui_preview_reset()
	{
		g_displace_shader = nullptr;
		g_displace_for.clear();
		g_shaders.clear();
		g_rt = nullptr;
		g_zb = nullptr;
		g_w = g_h = 0;
	}

}

// [ext:webui] the distortion pass of the frame runs while a page gives a displacement map
bool webui_displace_active() { return g_webui_displace_strength > 0.f && g_webui_displace_texture[0]; }

// [ext:webui] the displacement map of a page into the distortion mask (the render target set now): R,G offset (0.5
// none), B blur, A mask, times the strength, blended over what the distorting objects drew. One quad, one sample
void webui_displace_draw(ref_geom& quad)
{
	if (!webui_displace_active() || !quad)
		return;
	if (!g_displace_shader || g_displace_for != g_webui_displace_texture)
	{
		g_displace_shader = nullptr;
		g_displace_shader.create("webui_displace", g_webui_displace_texture);
		g_displace_for = g_webui_displace_texture;
	}
	if (!g_displace_shader)
		return;
	const float w = float(Device.dwWidth), h = float(Device.dwHeight);
	const u32 white = color_rgba(255, 255, 255, 255);
	u32 offset = 0;
	FVF::TL* pv = (FVF::TL*)RCache.Vertex.Lock(4, quad->vb_stride, offset);
	pv->set(0, h, 0.f, 1.f, white, 0.f, 1.f); ++pv;
	pv->set(0, 0, 0.f, 1.f, white, 0.f, 0.f); ++pv;
	pv->set(w, h, 0.f, 1.f, white, 1.f, 1.f); ++pv;
	pv->set(w, 0, 0.f, 1.f, white, 1.f, 0.f); ++pv;
	RCache.Vertex.Unlock(4, quad->vb_stride);
	RCache.set_Shader(g_displace_shader);
	RCache.set_c("webui_displace", clampr(g_webui_displace_strength, 0.f, 1.f), 0.f, 0.f, 0.f);
	RCache.set_Geometry(quad);
	RCache.Render(D3DPT_TRIANGLELIST, offset, 0, 4, 0, 2);
}

// called by dx10SH_Texture.cpp at its static start: the renderer is a static library, and a file nothing calls into is
// left out of the exe (a registrar object of its own here would be dropped with it)
void webui_preview_register()
{
	g_webui_preview_draw = &webui_preview_draw;
	g_webui_preview_reset = &webui_preview_reset;
	g_webui_preview_prepare = &webui_preview_prepare;
}
#endif
