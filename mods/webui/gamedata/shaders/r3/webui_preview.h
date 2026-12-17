// [ext:webui] the "studio" preview of the 3D icons: what the vertex and the pixel shaders share, and the light rig.
// The space is the one of the camera of the cell: x right, y up, z away from the camera.
#ifndef WEBUI_PREVIEW_H
#define WEBUI_PREVIEW_H

uniform float4 webui_light;		// x - key, y - fill, z - rim, w - ambient
uniform float4 webui_params;	// x - the alpha test (< 0: none)

struct v2p_webui
{
	float2 tc	: TEXCOORD0;
	float3 Pe	: TEXCOORD1;	// the position, camera space
	float3 T	: TEXCOORD2;	// the tangent frame, camera space
	float3 B	: TEXCOORD3;
	float3 N	: TEXCOORD4;
	float4 hpos	: SV_Position;
};

float3 webui_shade(float3 albedo, float3 n, float gloss, float3 Pe)
{
	const float3 Lk = normalize(float3(-0.55, 0.65, -0.55));	// key: upper left, on the side of the camera
	const float3 Lf = normalize(float3(0.75, 0.05, -0.45));	// fill: right
	const float3 Lr = normalize(float3(0.15, 0.55, 0.85));	// rim: behind, above
	float3 V = normalize(-Pe);
	float k = saturate(dot(n, Lk)) * webui_light.x;
	float f = saturate(dot(n, Lf)) * webui_light.y;
	float3 H = normalize(Lk + V);
	float spec = pow(saturate(dot(n, H)), 8.0 + 56.0 * gloss) * gloss * webui_light.x * 0.6;
	float rim = pow(1.0 - saturate(dot(n, V)), 3.0) * saturate(dot(n, Lr) + 0.3) * webui_light.z;
	return albedo * (webui_light.w + k * float3(1.0, 0.97, 0.92) + f * float3(0.75, 0.82, 0.95)) + spec +
		rim * float3(0.9, 0.95, 1.0);
}

#endif
