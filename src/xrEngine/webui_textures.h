#pragma once

#include <vector>

// [ext:webui] the pixels of the web views (xrGame\ext\webui) for the renderer.
//
// A texture named "$webui$<view>" shows the view <view>: the UI of the HUD draws it, and any model can wear it
// (game_object:set_shader(id, shader, "$webui$<view>") from Lua). Each time such a texture binds, the renderer asks
// the source for the frame of the view and takes it when its version changed (CTexture::apply_webui; DX10/DX11 can take
// it on the GPU, DX8/DX9 upload the changed rect).
//
// The frame of a view is fixed for a whole game frame (xrGame latches it at the start of the frame), so the page and
// what Lua did for that page frame (the 3D models of webui_icons3d.script) reach the screen together.
//
// Everything here is called on the main thread of the game.

// the frame of a view for this game frame; the source keeps it as it is until the next game frame
struct WebUIFrame
{
	unsigned	w = 0, h = 0;
	unsigned	version = 0;	// changes with each new frame, never 0
	// on the CPU: BGRA with straight alpha, rows of w*4 bytes; dirty_* - the rect changed since the renderer took a
	// frame (taken()): uploading only that keeps a texture that has the frames up to then up to date
	const void*	bits = nullptr;
	unsigned	dirty_x = 0, dirty_y = 0, dirty_w = 0, dirty_h = 0;
	// or on the GPU (DX10.1, DX11): the legacy shared handle of a D3D11 texture (BGRA, straight alpha); DX11 - with a keyed
	// mutex, key 0 to acquire and to release, DX10 - without; the renderer copies the whole of it
	void*		shared = nullptr;
};

class IWebUITextureSource
{
public:
	// false - no such view or no frame yet
	virtual bool frame(const char* view, WebUIFrame& f) = 0;
	// the texture has the frame of this version now; us - the time the main thread spent on it (microseconds)
	virtual void taken(const char* view, unsigned version, unsigned us) = 0;
};

// set by xrGame while the web views work; null - no webui in this build or it is off
inline IWebUITextureSource* g_webui_textures = nullptr;

// set by the DX10 and DX11 renderers (dx10SH_Texture.cpp): the LUID of the adapter of the device of the game, so the browser
// makes its own D3D11 device on the same adapter and shares the textures of the frames. Null or false - DX8, DX9, a
// device without DX10.1: the frames come on the CPU
inline bool (*g_webui_adapter_luid)(unsigned& low, long& high) = nullptr;
// set by them too: can the device of the game open this shared texture. Asked once, before the first page, on the thread
// of the browser: a page the renderer can't open would take the input and be invisible
inline bool (*g_webui_can_open)(void* handle) = nullptr;
// DX10 opens only shared textures without a keyed mutex: the browser waits for its GPU before it gives a frame
inline bool g_webui_plain_shared = false;

// set by the renderer: the texture "$webui$<view>" (if it exists) takes the frame of the view for this game
// frame now. xrGame calls it right after a view latched a new frame: the renderer binds a texture again only when
// another one was bound in between, so the binds alone miss frames of a page that is the only thing drawn
inline void (*g_webui_update_texture)(const char* view) = nullptr;

// a texture file of the game (the bytes of a .dds) decoded to RGBA8 rows of w*4 bytes; false - not a texture. Set by
// xrGame (ext\webui\webui_dds.cpp, a device of its own: any thread, any renderer). The pages get the textures as PNG
inline bool (*g_webui_decode_texture)(const void* data, unsigned size, std::vector<unsigned char>& rgba, unsigned& w,
									  unsigned& h) = nullptr;

// the "studio" preview of the 3D icons (DX11, Layers\xrRenderDX10\webui_preview.cpp): models drawn by the renderer
// into a target of their own, each in its cell with a camera of its own and a fixed light rig, no environment
struct WebUIPreviewItem
{
	void*		visual = nullptr;	// IRenderVisual* (::Render->model_Create), its bones calculated
	float		xform[16] = {};		// Fmatrix: the model -> the camera of its cell (x right, y up, z away)
	int			x = 0, y = 0, w = 0, h = 0;	// the cell on the screen, pixels: viewport and scissor
	int			cx = 0, cy = 0, cw = 0, ch = 0;	// a clip of the cell (its scroll area), pixels; cw 0 - none
	float		tan_half_fov = 0.18f;	// vertical, of the camera of the cell
	float		znear = 0.05f, zfar = 50.f;
	float		key = 1.f, fill = 0.45f, rim = 0.5f, ambient = 0.32f;	// the light rig
};

// set by the DX11 renderer: draws the items into its preview target (cleared transparent) and gives the texture name
// of that target ("" - nothing drawn). The main thread, in the UI pass; the state of the UI pass is kept
inline const char* (*g_webui_preview_draw)(const WebUIPreviewItem* items, unsigned count) = nullptr;
// the target and the shaders of the preview go (the game quits)
inline void (*g_webui_preview_reset)() = nullptr;
// the displacement map of a page for the distortion of the frame (DX11, webui_fx): the texture of a view
// ("$webui$<view>", "" - none) and its strength 0..1. Set by the main thread before the render
inline char g_webui_displace_texture[80] = "";
inline float g_webui_displace_strength = 0.f;

// the shaders of the preview for a model made ready (compiled, its textures loaded) when it is loaded, so its first
// draw does no compile: visual - IRenderVisual*. The main thread
inline void (*g_webui_preview_prepare)(void* visual) = nullptr;

// the web loading screen (xrGame sets them; x_ray.cpp, device.cpp call them):
// - draw: after the native loading screen is drawn (LoadDraw, the precache frames): the page over it; true - drawn
// - event: the stages of a load, kind one of WebUILoadEvent, the numbers and the strings as the kind says
enum WebUILoadEvent
{
	webui_load_begin = 0,	// LoadBegin, the first one
	webui_load_stage,		// a, b: the stage, the stages
	webui_load_tip,			// s1, s2, s3: the header, the tip number, the tip (LoadTitleInt)
	webui_load_level,		// s1: the level folder, s2: the picture of the level
	webui_load_end,			// LoadEnd, the last one (the loader is done; the precache frames follow)
	webui_load_stop,		// the native loading screen goes (CLoadScreenRenderer::stop): the game is on the screen
};
inline bool (*g_webui_load_draw)() = nullptr;
// a long blocking step of a load (the textures, the geometry): the web loading screen wants frames (active) and gets
// one when it is due (pulse: at most ~30 a second; presents a loading frame - the main thread only, between loads of
// resources, never inside a frame)
inline bool (*g_webui_load_active)() = nullptr;
inline void (*g_webui_load_pulse)() = nullptr;
inline void (*g_webui_load_event)(int kind, int a, int b, const char* s1, const char* s2, const char* s3) = nullptr;

// the prefix of the names of these textures
#define WEBUI_TEXTURE_PREFIX		"$webui$"
#define WEBUI_TEXTURE_PREFIX_LEN	7
