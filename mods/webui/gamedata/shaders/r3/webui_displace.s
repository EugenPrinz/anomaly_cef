-- [ext:webui] the displacement map of a page (webui_fx, webui.displace) into the distortion mask of the frame
function normal(shader, t_base, t_second, t_detail)
	shader:begin("stub_notransform_t", "webui_displace")
		:zb(false, false)
		:blend(true, blend.srcalpha, blend.invsrcalpha)
		:fog(false)
	shader:dx10texture("s_map", t_base)
	shader:dx10sampler("smp_rtlinear")
end
