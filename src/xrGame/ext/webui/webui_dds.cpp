// [ext:webui] a texture file of the game (the bytes of a .dds) -> RGBA8 rows of w*4 bytes: the pages get the textures of
// the game as PNG. For every renderer of the game (DX8..DX11): a D3D11 device of its own on WARP (the CPU, nothing of
// the game's GPU queue, nothing of the game's device), D3DX converts any format (BC1..BC7, ...) into an uncompressed
// staging texture. The precompiled header is off: it brings the headers of D3D9
#include <windows.h>
#include <d3d11.h>
#include <d3dx11tex.h>
#include <cstring>
#include <mutex>
#include <vector>

#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "d3dx11.lib")

namespace
{
	std::mutex				g_lock; // webui decodes on a worker thread
	ID3D11Device*			g_device = nullptr;
	ID3D11DeviceContext*	g_context = nullptr;
}

bool webui_decode_dds(const void* data, unsigned size, std::vector<unsigned char>& rgba, unsigned& w, unsigned& h)
{
	if (!data || !size)
		return false;
	std::lock_guard<std::mutex> lock(g_lock);
	if (!g_device)
	{
		const D3D_FEATURE_LEVEL levels[] = {D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1, D3D_FEATURE_LEVEL_10_0};
		if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, 0, levels, 3, D3D11_SDK_VERSION, &g_device,
									 nullptr, &g_context)))
			return false;
	}
	D3DX11_IMAGE_LOAD_INFO li;
	li.MipLevels = 1;
	li.Usage = D3D11_USAGE_STAGING;
	li.BindFlags = 0;
	li.CpuAccessFlags = D3D11_CPU_ACCESS_READ;
	li.MiscFlags = 0;
	li.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
	li.Filter = D3DX11_FILTER_NONE;
	li.MipFilter = D3DX11_FILTER_NONE;
	ID3D11Resource* res = nullptr;
	if (FAILED(D3DX11CreateTextureFromMemory(g_device, data, size, &li, nullptr, &res, nullptr)) || !res)
		return false;
	ID3D11Texture2D* tex = nullptr;
	bool ok = false;
	if (SUCCEEDED(res->QueryInterface(__uuidof(ID3D11Texture2D), (void**)&tex)))
	{
		D3D11_TEXTURE2D_DESC d;
		tex->GetDesc(&d);
		D3D11_MAPPED_SUBRESOURCE m;
		if (d.Format == DXGI_FORMAT_R8G8B8A8_UNORM && SUCCEEDED(g_context->Map(tex, 0, D3D11_MAP_READ, 0, &m)))
		{
			w = d.Width;
			h = d.Height;
			rgba.resize(size_t(w) * h * 4);
			for (unsigned y = 0; y < h; ++y)
				memcpy(&rgba[size_t(y) * w * 4], (const unsigned char*)m.pData + size_t(y) * m.RowPitch, size_t(w) * 4);
			g_context->Unmap(tex, 0);
			ok = true;
		}
		tex->Release();
	}
	res->Release();
	return ok;
}
