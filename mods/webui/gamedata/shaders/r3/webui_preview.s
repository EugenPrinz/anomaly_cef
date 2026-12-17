-- [ext:webui] the "studio" preview of the 3D icons of the web views (Layers\xrRenderDX10\webui_preview.cpp): the base
-- texture and the bump of the model, the light rig of the preview, no environment. t_second - the bump
function normal(shader, t_base, t_second, t_detail)
	shader:begin("webui_preview", "webui_preview")
		:zb(true, true)
		:blend(false, blend.one, blend.zero)
		:fog(false)
	shader:dx10texture("s_base", t_base)
	shader:dx10texture("s_bump", t_second)
	shader:dx10texture("s_bumpX", t_second .. "#")
	shader:dx10sampler("smp_base")
end
