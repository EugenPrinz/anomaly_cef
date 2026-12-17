-- [ext:webui] the "studio" preview of a model with no bump texture: the vertex normals
function normal(shader, t_base, t_second, t_detail)
	shader:begin("webui_preview", "webui_preview_flat")
		:zb(true, true)
		:blend(false, blend.one, blend.zero)
		:fog(false)
	shader:dx10texture("s_base", t_base)
	shader:dx10sampler("smp_base")
end
