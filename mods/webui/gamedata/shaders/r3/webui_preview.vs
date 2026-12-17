// [ext:webui] the "studio" preview: the vertex shader, one per skinning mode (SKIN_NONE, SKIN_0..4), as the model
// shaders of the game
#include "common.h"
#include "skin.h"
#include "webui_preview.h"

v2p_webui _main(v_model I)
{
	v2p_webui O;
	O.hpos = mul(m_WVP, I.P);
	O.Pe = mul(m_WV, I.P);
	O.tc = I.tc;
	O.T = mul((float3x3)m_WV, (float3)I.T);
	O.B = mul((float3x3)m_WV, (float3)I.B);
	O.N = mul((float3x3)m_WV, (float3)I.N);
	return O;
}

#ifdef 	SKIN_NONE
v2p_webui	main(v_model v) 			{ return _main(v); }
#endif
#ifdef 	SKIN_0
v2p_webui	main(v_model_skinned_0 v) 	{ return _main(skinning_0(v)); }
#endif
#ifdef	SKIN_1
v2p_webui	main(v_model_skinned_1 v) 	{ return _main(skinning_1(v)); }
#endif
#ifdef	SKIN_2
v2p_webui	main(v_model_skinned_2 v) 	{ return _main(skinning_2(v)); }
#endif
#ifdef	SKIN_3
v2p_webui	main(v_model_skinned_3 v) 	{ return _main(skinning_3(v)); }
#endif
#ifdef	SKIN_4
v2p_webui	main(v_model_skinned_4 v) 	{ return _main(skinning_4(v)); }
#endif
