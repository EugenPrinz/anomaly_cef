#include "stdafx.h"
#pragma hdrstop

#include "../xrRender/ResourceManager.h"

#ifndef _EDITOR
#include "../../xrEngine/render.h"
#endif

#include "../../xrEngine/tntQAVI.h"
#include "../../xrEngine/xrTheora_Surface.h"
#include "../xrRender/gifPlayer.h"

#include "../xrRender/dxRenderDeviceRender.h"

#include "StateManager/dx10ShaderResourceStateCache.h"

#include "../../xrEngine/webui_textures.h" // [ext:webui]
#ifdef USE_DX11
#include <d3dx11tex.h> // [ext:webui] webui_decode_texture
#include <mutex>
#endif

#define		PRIORITY_HIGH	12
#define		PRIORITY_NORMAL	8
#define		PRIORITY_LOW	4

void resptrcode_texture::create(LPCSTR _name)
{
	_set(DEV->_CreateTexture(_name));
}


//////////////////////////////////////////////////////////////////////
// Construction/Destruction
//////////////////////////////////////////////////////////////////////
CTexture::CTexture()
{
	pSurface = NULL;
	m_pSRView = NULL;
	pAVI = NULL;
	pTheora = NULL;
    gifPlayer = nullptr;
	desc_cache = 0;
	ZeroMemory(&desc, sizeof(desc));
	seqMSPF = 0;
	flags.MemoryUsage = 0;
	flags.bLoaded = false;
	flags.bUser = false;
	flags.seqCycles = FALSE;
	flags.bLoadedAsStaging = FALSE;
	m_material = 1.0f;
	bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_load);
}

CTexture::~CTexture()
{
	Unload();

	// release external reference
	DEV->_DeleteTexture(this);
}

void CTexture::surface_set(ID3DBaseTexture* surf)
{
	if (surf) surf->AddRef();
	_RELEASE(pSurface);
	_RELEASE(m_pSRView);

	pSurface = surf;

	if (pSurface)
	{
		desc_update();

		D3D_RESOURCE_DIMENSION type;
		pSurface->GetType(&type);
		if (D3D_RESOURCE_DIMENSION_TEXTURE2D == type)
		{
			D3D_SHADER_RESOURCE_VIEW_DESC ViewDesc;

			if (desc.MiscFlags & D3D_RESOURCE_MISC_TEXTURECUBE)
			{
				ViewDesc.ViewDimension = D3D_SRV_DIMENSION_TEXTURECUBE;
				ViewDesc.TextureCube.MostDetailedMip = 0;
				ViewDesc.TextureCube.MipLevels = desc.MipLevels;
			}
			else
			{
				if (desc.SampleDesc.Count <= 1)
				{
					ViewDesc.ViewDimension = D3D_SRV_DIMENSION_TEXTURE2D;
					ViewDesc.Texture2D.MostDetailedMip = 0;
					ViewDesc.Texture2D.MipLevels = desc.MipLevels;
				}
				else
				{
					ViewDesc.ViewDimension = D3D_SRV_DIMENSION_TEXTURE2DMS;
					ViewDesc.Texture2D.MostDetailedMip = 0;
					ViewDesc.Texture2D.MipLevels = desc.MipLevels;
				}
			}

			ViewDesc.Format = DXGI_FORMAT_UNKNOWN;

			switch (desc.Format)
			{
			case DXGI_FORMAT_R24G8_TYPELESS:
				ViewDesc.Format = DXGI_FORMAT_R24_UNORM_X8_TYPELESS;
				break;
			case DXGI_FORMAT_R32_TYPELESS:
				ViewDesc.Format = DXGI_FORMAT_R32_FLOAT;
				break;
			}

			// this would be supported by DX10.1 but is not needed for stalker
			// if( ViewDesc.Format != DXGI_FORMAT_R24_UNORM_X8_TYPELESS )
			if ((desc.SampleDesc.Count <= 1) || (ViewDesc.Format != DXGI_FORMAT_R24_UNORM_X8_TYPELESS))
				CHK_DX(HW.pDevice->CreateShaderResourceView(pSurface, &ViewDesc, &m_pSRView));
			else
				m_pSRView = 0;
		}
		else
			CHK_DX(HW.pDevice->CreateShaderResourceView(pSurface, NULL, &m_pSRView));
	}
}

ID3DBaseTexture* CTexture::surface_get()
{
	if (flags.bLoadedAsStaging)
		ProcessStaging();

	if (pSurface) pSurface->AddRef();
	return pSurface;
}

void CTexture::PostLoad()
{
	if (m_is_webui) bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_webui); // [ext:webui]
	else if (pTheora) bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_theora);
	else if (pAVI) bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_avi);
	else if (!seqDATA.empty()) bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_seq);
    else if (gifPlayer) bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_gif);
	else bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_normal);
}

void CTexture::apply_load(u32 dwStage)
{
	if (!flags.bLoaded) Load();
	else PostLoad();
	bind(dwStage);
};

void CTexture::ProcessStaging()
{
	VERIFY(pSurface);
	VERIFY(flags.bLoadedAsStaging);

	ID3DBaseTexture* pTargetSurface = 0;

	D3D_RESOURCE_DIMENSION type;
	pSurface->GetType(&type);

	switch (type)
	{
	case D3D_RESOURCE_DIMENSION_TEXTURE2D:
		{
			ID3DTexture2D* T = (ID3DTexture2D*)pSurface;
			D3D_TEXTURE2D_DESC TexDesc;
			T->GetDesc(&TexDesc);
			TexDesc.Usage = D3D_USAGE_DEFAULT;
			TexDesc.BindFlags = D3D_BIND_SHADER_RESOURCE;
			TexDesc.CPUAccessFlags = 0;

			T = 0;

			CHK_DX(HW.pDevice->CreateTexture2D( &TexDesc, // Texture desc
				NULL, // Initial data
				&T )); // [out] Texture

			pTargetSurface = T;
		}
		break;
	case D3D_RESOURCE_DIMENSION_TEXTURE3D:
		{
			ID3DTexture3D* T = (ID3DTexture3D*)pSurface;
			D3D_TEXTURE3D_DESC TexDesc;
			T->GetDesc(&TexDesc);
			TexDesc.Usage = D3D_USAGE_DEFAULT;
			TexDesc.BindFlags = D3D_BIND_SHADER_RESOURCE;
			TexDesc.CPUAccessFlags = 0;

			T = 0;

			CHK_DX(HW.pDevice->CreateTexture3D( &TexDesc, // Texture desc
				NULL, // Initial data
				&T )); // [out] Texture

			pTargetSurface = T;
		}
		break;
	default:
		VERIFY(!"CTexture::ProcessStaging unsupported dimensions.");
	}

	HW.pContext->CopyResource(pTargetSurface, pSurface);
	/*
	for( int i=0; i<iNumSubresources; ++i)
	{
		HW.pDevice->CopySubresourceRegion(
			pTargetSurface,
			i,
			0,
			0,
			0,
			pSurface,
			i,
			0
			);
	}
	*/


	flags.bLoadedAsStaging = FALSE;

	//	Check if texture was not copied _before_ it was converted.
	ULONG RefCnt = pSurface->Release();
	pSurface = 0;

	VERIFY(!RefCnt);

	surface_set(pTargetSurface);

	_RELEASE(pTargetSurface);
}

void CTexture::Apply(u32 dwStage)
{
	if (flags.bLoadedAsStaging)
		ProcessStaging();

	//if( !RImplementation.o.dx10_msaa )
	//   VERIFY( !((!pSurface)^(!m_pSRView)) );	//	Both present or both missing
	//else
	//{
	//if( ((!pSurface)^(!m_pSRView)) )
	//   return;
	//}

	if (dwStage < rstVertex) //	Pixel shader stage resources
	{
		//HW.pDevice->PSSetShaderResources(dwStage, 1, &m_pSRView);
		SRVSManager.SetPSResource(dwStage, m_pSRView);
	}
	else if (dwStage < rstGeometry) //	Vertex shader stage resources
	{
		//HW.pDevice->VSSetShaderResources(dwStage-rstVertex, 1, &m_pSRView);
		SRVSManager.SetVSResource(dwStage - rstVertex, m_pSRView);
	}
	else if (dwStage < rstHull) //	Geometry shader stage resources
	{
		//HW.pDevice->GSSetShaderResources(dwStage-rstGeometry, 1, &m_pSRView);
		SRVSManager.SetGSResource(dwStage - rstGeometry, m_pSRView);
	}
#ifdef USE_DX11
	else if (dwStage < rstDomain) //	Geometry shader stage resources
	{
		SRVSManager.SetHSResource(dwStage - rstHull, m_pSRView);
	}
	else if (dwStage < rstCompute) //	Geometry shader stage resources
	{
		SRVSManager.SetDSResource(dwStage - rstDomain, m_pSRView);
	}
	else if (dwStage < rstInvalid) //	Geometry shader stage resources
	{
		SRVSManager.SetCSResource(dwStage - rstCompute, m_pSRView);
	}
#endif
	else
		VERIFY("Invalid stage");
}

void CTexture::apply_theora(u32 dwStage)
{
	if (pTheora->Update(m_play_time != 0xFFFFFFFF ? m_play_time : Device.dwTimeContinual))
	{
		D3D_RESOURCE_DIMENSION type;
		pSurface->GetType(&type);
		R_ASSERT(D3D_RESOURCE_DIMENSION_TEXTURE2D == type);
		ID3DTexture2D* T2D = (ID3DTexture2D*)pSurface;
		D3D_MAPPED_TEXTURE2D mapData;
		RECT rect;
		rect.left = 0;
		rect.top = 0;
		rect.right = pTheora->Width(true);
		rect.bottom = pTheora->Height(true);

		u32 _w = pTheora->Width(false);

		//R_CHK				(T2D->LockRect(0,&R,&rect,0));
#ifdef USE_DX11
		R_CHK(HW.pContext->Map(T2D, 0, D3D_MAP_WRITE_DISCARD, 0, &mapData));
#else
		R_CHK(T2D->Map(0,D3D_MAP_WRITE_DISCARD,0,&mapData));
#endif
		//R_ASSERT			(R.Pitch == int(pTheora->Width(false)*4));
		R_ASSERT(mapData.RowPitch == int(pTheora->Width(false)*4));
		int _pos = 0;
		pTheora->DecompressFrame((u32*)mapData.pData, _w - rect.right, _pos);
		VERIFY(u32(_pos) == rect.bottom*_w);
		//R_CHK				(T2D->UnlockRect(0));
#ifdef USE_DX11
		HW.pContext->Unmap(T2D, 0);
#else
		T2D->Unmap(0);
#endif
	}
	Apply(dwStage);
	//CHK_DX(HW.pDevice->SetTexture(dwStage,pSurface));
};

// [ext:webui] the frame of the web view of the name ("$webui$<view>") for this game frame: when its version changed,
// DX11 copies the shared texture of the browser on the GPU (the whole frame); otherwise only the rect that changed
// since this texture took a frame is uploaded from the CPU (the whole frame after the surface was made). The surface
// is remade when the size changes. No view or no frame yet - no surface, the shader reads zeros (transparent)
void CTexture::apply_webui(u32 dwStage)
{
	webui_update();
	Apply(dwStage);
}

// [ext:webui] the frame of the view for this game frame into the surface, when its version changed. Called at each bind
// and by xrGame right after it latched a new frame (g_webui_update_texture): the backend binds a texture again only
// when another one was bound in between, so a page alone on the screen would not get its new frames from the binds
void CTexture::webui_update()
{
	IWebUITextureSource* src = g_webui_textures;
	const char* view = cName.c_str() + WEBUI_TEXTURE_PREFIX_LEN;
	WebUIFrame f;
	if (m_is_webui && src && src->frame(view, f) && f.version != m_webui_version && f.w && f.h)
	{
		LARGE_INTEGER t0, t1, freq;
		QueryPerformanceCounter(&t0);
		bool whole = (m_webui_version == 0);
		if (!pSurface || get_Width() != f.w || get_Height() != f.h)
		{
			D3D_TEXTURE2D_DESC td;
			ZeroMemory(&td, sizeof(td));
			td.Width = f.w;
			td.Height = f.h;
			td.MipLevels = 1;
			td.ArraySize = 1;
			td.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
			td.SampleDesc.Count = 1;
			td.Usage = D3D_USAGE_DEFAULT;
			td.BindFlags = D3D_BIND_SHADER_RESOURCE;
			ID3DTexture2D* tex = nullptr;
			if (SUCCEEDED(HW.pDevice->CreateTexture2D(&td, nullptr, &tex)))
			{
				surface_set(tex);
				_RELEASE(tex);
				flags.MemoryUsage = f.w * f.h * 4;
			}
			else
				surface_set(nullptr);
			whole = true;
		}
		bool took = false;
		if (pSurface)
		{
#ifdef USE_DX11
			if (f.shared)
			{
				// the textures of the slots of the view, opened once each (a slot keeps its handle until it is remade)
				int at = -1, empty = -1;
				for (int i = 0; i < 3; ++i)
				{
					if (m_webui_shared[i] == f.shared)
						at = i;
					else if (!m_webui_shared[i] && empty < 0)
						empty = i;
				}
				if (at < 0)
				{
					if (empty < 0) // the view made new slots (another size): the old ones go
					{
						webui_release_shared();
						empty = 0;
					}
					ID3D11Texture2D* opened = nullptr;
					const HRESULT hr = HW.pDevice->OpenSharedResource((HANDLE)f.shared, __uuidof(ID3D11Texture2D),
																	  (void**)&opened);
					if (SUCCEEDED(hr))
					{
						m_webui_shared[empty] = f.shared;
						m_webui_opened[empty] = opened;
						at = empty;
					}
					else
						Msg("! webui: the renderer can't open the shared frame of [%s] (0x%08x)", view, unsigned(hr));
				}
				if (at >= 0)
				{
					ID3D11Texture2D* from = (ID3D11Texture2D*)m_webui_opened[at];
					IDXGIKeyedMutex* km = nullptr;
					if (SUCCEEDED(from->QueryInterface(__uuidof(IDXGIKeyedMutex), (void**)&km)))
					{
						// the browser does not write a latched slot: this does not wait
						const HRESULT hr = km->AcquireSync(0, 100);
						if (hr != S_OK)
							Msg("! webui: the renderer can't take the frame of [%s] (0x%08x)", view, unsigned(hr));
						if (hr == S_OK)
						{
							D3D11_BOX box = {0, 0, 0, f.w, f.h, 1};
							HW.pContext->CopySubresourceRegion(pSurface, 0, 0, 0, 0, from, 0, &box);
							km->ReleaseSync(0);
							took = true;
						}
						km->Release();
					}
				}
			}
			else
#endif
			if (f.bits)
			{
				unsigned dx = f.dirty_x, dy = f.dirty_y, dw = f.dirty_w, dh = f.dirty_h;
				if (whole)
				{
					dx = dy = 0;
					dw = f.w;
					dh = f.h;
				}
				if (dw && dh)
				{
#ifdef USE_DX11
					D3D11_BOX box;
#else
					D3D10_BOX box;
#endif
					box.left = dx;
					box.top = dy;
					box.right = dx + dw;
					box.bottom = dy + dh;
					box.front = 0;
					box.back = 1;
					const u8* from = (const u8*)f.bits + (size_t(dy) * f.w + dx) * 4;
#ifdef USE_DX11
					HW.pContext->UpdateSubresource(pSurface, 0, &box, from, f.w * 4, 0);
#else
					HW.pDevice->UpdateSubresource(pSurface, 0, &box, from, f.w * 4, 0);
#endif
				}
				took = true;
			}
		}
		if (took)
		{
			m_webui_version = f.version;
			QueryPerformanceCounter(&t1);
			QueryPerformanceFrequency(&freq);
			src->taken(view, f.version, unsigned((t1.QuadPart - t0.QuadPart) * 1000000 / freq.QuadPart));
		}
	}
}

// [ext:webui] the shared textures of the browser opened on the device of the game
void CTexture::webui_release_shared()
{
	for (int i = 0; i < 3; ++i)
	{
#ifdef USE_DX11
		if (m_webui_opened[i])
			((ID3D11Texture2D*)m_webui_opened[i])->Release();
#endif
		m_webui_opened[i] = nullptr;
		m_webui_shared[i] = nullptr;
	}
}

// [ext:webui] the texture of a view takes its latched frame now (webui_textures.h)
namespace
{
	void webui_update_texture(const char* view)
	{
		string_path name;
		xr_sprintf(name, "%s%s", WEBUI_TEXTURE_PREFIX, view);
		if (CTexture* t = DEV->_FindTexture(name))
			t->webui_update(); // no texture: nothing draws the view yet (its first bind loads it)
	}

	struct webui_update_registrar
	{
		webui_update_registrar() { g_webui_update_texture = &webui_update_texture; }
	} g_webui_update_registrar;
}

#ifdef USE_DX11
void webui_preview_register(); // [ext:webui] webui_preview.cpp

// [ext:webui] a texture file of the game (DDS bytes) -> RGBA8 rows (the pages get the textures of the game as PNG).
// D3DX converts any format (BC1..BC7, ...) into an uncompressed staging texture; the main thread maps it
namespace
{
	// a device of its own (WARP: the CPU, nothing of the game's GPU queue) and a lock: webui decodes on a worker thread,
	// never with the device or the immediate context of the game
	std::mutex					g_webui_decode_lock;
	ID3D11Device*				g_webui_decode_device = nullptr;
	ID3D11DeviceContext*		g_webui_decode_context = nullptr;

	bool webui_decode_texture(const void* data, unsigned size, std::vector<unsigned char>& rgba, unsigned& w,
							  unsigned& h)
	{
		if (!data || !size)
			return false;
		std::lock_guard<std::mutex> lock(g_webui_decode_lock);
		if (!g_webui_decode_device)
		{
			const D3D_FEATURE_LEVEL levels[] = {D3D_FEATURE_LEVEL_11_0, D3D_FEATURE_LEVEL_10_1, D3D_FEATURE_LEVEL_10_0};
			if (FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_WARP, nullptr, 0, levels, 3, D3D11_SDK_VERSION,
										 &g_webui_decode_device, nullptr, &g_webui_decode_context)))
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
		if (FAILED(D3DX11CreateTextureFromMemory(g_webui_decode_device, data, size, &li, nullptr, &res, nullptr)) || !res)
			return false;
		ID3D11Texture2D* tex = nullptr;
		bool ok = false;
		if (SUCCEEDED(res->QueryInterface(__uuidof(ID3D11Texture2D), (void**)&tex)))
		{
			D3D11_TEXTURE2D_DESC d;
			tex->GetDesc(&d);
			D3D11_MAPPED_SUBRESOURCE m;
			if (d.Format == DXGI_FORMAT_R8G8B8A8_UNORM &&
				SUCCEEDED(g_webui_decode_context->Map(tex, 0, D3D11_MAP_READ, 0, &m)))
			{
				w = d.Width;
				h = d.Height;
				rgba.resize(size_t(w) * h * 4);
				for (unsigned y = 0; y < h; ++y)
					memcpy(&rgba[size_t(y) * w * 4], (const u8*)m.pData + size_t(y) * m.RowPitch, size_t(w) * 4);
				g_webui_decode_context->Unmap(tex, 0);
				ok = true;
			}
			tex->Release();
		}
		res->Release();
		return ok;
	}

	struct webui_decode_registrar
	{
		webui_decode_registrar() { g_webui_decode_texture = &webui_decode_texture; }
	} g_webui_decode_registrar;
}

// [ext:webui] the adapter of the device of the game, for the D3D11 device of the browser (webui_textures.h)
namespace
{
	bool webui_adapter_luid(unsigned& low, long& high)
	{
		if (!HW.pDevice)
			return false;
		IDXGIDevice* dxgi = nullptr;
		if (FAILED(HW.pDevice->QueryInterface(__uuidof(IDXGIDevice), (void**)&dxgi)))
			return false;
		IDXGIAdapter* adapter = nullptr;
		bool ok = false;
		if (SUCCEEDED(dxgi->GetAdapter(&adapter)))
		{
			DXGI_ADAPTER_DESC d;
			if (SUCCEEDED(adapter->GetDesc(&d)))
			{
				low = d.AdapterLuid.LowPart;
				high = d.AdapterLuid.HighPart;
				ok = true;
			}
			adapter->Release();
		}
		dxgi->Release();
		return ok;
	}

	struct webui_adapter_registrar
	{
		webui_adapter_registrar()
		{
			g_webui_adapter_luid = &webui_adapter_luid;
			webui_preview_register(); // webui_preview.cpp: this call also keeps it in the exe
		}
	} g_webui_adapter_registrar;
}
#endif

void CTexture::apply_avi(u32 dwStage)
{
	if (pAVI->NeedUpdate())
	{
		D3D_RESOURCE_DIMENSION type;
		pSurface->GetType(&type);
		R_ASSERT(D3D_RESOURCE_DIMENSION_TEXTURE2D == type);
		ID3DTexture2D* T2D = (ID3DTexture2D*)pSurface;
		D3D_MAPPED_TEXTURE2D mapData;

		// AVI
		//R_CHK	(T2D->LockRect(0,&R,NULL,0));
#ifdef USE_DX11
		R_CHK(HW.pContext->Map(T2D, 0, D3D_MAP_WRITE_DISCARD, 0, &mapData));
#else
		R_CHK(T2D->Map(0,D3D_MAP_WRITE_DISCARD,0,&mapData));
#endif
		R_ASSERT(mapData.RowPitch == int(pAVI->m_dwWidth*4));
		BYTE* ptr;
		pAVI->GetFrame(&ptr);
		CopyMemory(mapData.pData, ptr, pAVI->m_dwWidth*pAVI->m_dwHeight*4);
		//R_CHK	(T2D->UnlockRect(0));
#ifdef USE_DX11
		HW.pContext->Unmap(T2D, 0);
#else
		T2D->Unmap(0);
#endif
	}
	//CHK_DX(HW.pDevice->SetTexture(dwStage,pSurface));
	Apply(dwStage);
};

void CTexture::apply_seq(u32 dwStage)
{
	// SEQ
	u32 frame = Device.dwTimeContinual / seqMSPF; //Device.dwTimeGlobal
	u32 frame_data = seqDATA.size();
	if (flags.seqCycles)
	{
		u32 frame_id = frame % (frame_data * 2);
		if (frame_id >= frame_data) frame_id = (frame_data - 1) - (frame_id % frame_data);
		pSurface = seqDATA[frame_id];
		m_pSRView = m_seqSRView[frame_id];
	}
	else
	{
		u32 frame_id = frame % frame_data;
		pSurface = seqDATA[frame_id];
		m_pSRView = m_seqSRView[frame_id];
	}
	//CHK_DX(HW.pDevice->SetTexture(dwStage,pSurface));
	Apply(dwStage);
};

void CTexture::apply_gif(u32 dwStage)
{
	if (gifPlayer->UpdateFrame())
	{
        const CGIFAnimationPlayer::Frame* const gifFrame = gifPlayer->GetActiveFrame();
        R_ASSERT(gifFrame);

        pSurface = gifFrame->surface;
        m_pSRView = gifFrame->srv;
	}
	Apply(dwStage);
}

void CTexture::apply_normal(u32 dwStage)
{
	//CHK_DX(HW.pDevice->SetTexture(dwStage,pSurface));
	Apply(dwStage);
};

void CTexture::Preload()
{
	if (!strstr(Core.Params, "-r4_dev"))
	{
	m_bumpmap = DEV->m_textures_description.GetBumpName(cName);
	}
	m_material = DEV->m_textures_description.GetMaterial(cName);
}

void CTexture::Load()
{
	flags.bLoaded = true;
	desc_cache = 0;
	if (pSurface) return;

	flags.bUser = false;
	flags.MemoryUsage = 0;
	if (0 == stricmp(*cName, "$null")) return;
	if (0 != strstr(*cName, "$user$"))
	{
		flags.bUser = true;
		return;
	}
	if (0 == strncmp(*cName, WEBUI_TEXTURE_PREFIX, WEBUI_TEXTURE_PREFIX_LEN)) // [ext:webui] the surface comes with the
	{                                                                         // first frame (apply_webui)
		m_is_webui = true;
		m_webui_version = 0;
		PostLoad();
		return;
	}

	Preload();

	bool bCreateView = true;

	// Check for OGM
	string_path fn;
	if (FS.exist(fn, "$game_textures$", *cName, ".ogm"))
	{
		// AVI
		pTheora = xr_new<CTheoraSurface>();
		m_play_time = 0xFFFFFFFF;

		if (!pTheora->Load(fn))
		{
			xr_delete(pTheora);
			FATAL("Can't open video stream");
		}
		else
		{
			flags.MemoryUsage = pTheora->Width(true) * pTheora->Height(true) * 4;
			pTheora->Play(TRUE, Device.dwTimeContinual);

			// Now create texture
			ID3DTexture2D* pTexture = 0;
			u32 _w = pTheora->Width(false);
			u32 _h = pTheora->Height(false);

			//			HRESULT hrr = HW.pDevice->CreateTexture(
			//				_w, _h, 1, 0, D3DFMT_A8R8G8B8, D3DPOOL_MANAGED, &pTexture, NULL );
			D3D_TEXTURE2D_DESC desc;
			desc.Width = _w;
			desc.Height = _h;
			desc.MipLevels = 1;
			desc.ArraySize = 1;
			desc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
			desc.SampleDesc.Count = 1;
			desc.SampleDesc.Quality = 0;
			desc.Usage = D3D_USAGE_DYNAMIC;
			desc.BindFlags = D3D_BIND_SHADER_RESOURCE;
			desc.CPUAccessFlags = D3D_CPU_ACCESS_WRITE;
			desc.MiscFlags = 0;
			HRESULT hrr = HW.pDevice->CreateTexture2D(&desc, 0, &pTexture);

			pSurface = pTexture;
			if (FAILED(hrr))
			{
				FATAL("Invalid video stream");
				R_CHK(hrr);
				xr_delete(pTheora);
				pSurface = 0;
				m_pSRView = 0;
			}
			else
			{
				CHK_DX(HW.pDevice->CreateShaderResourceView(pSurface, 0, &m_pSRView));
			}
		}
	}
	else if (FS.exist(fn, "$game_textures$", *cName, ".avi"))
	{
		// AVI
		pAVI = xr_new<CAviPlayerCustom>();

		if (!pAVI->Load(fn))
		{
			xr_delete(pAVI);
			FATAL("Can't open video stream");
		}
		else
		{
			flags.MemoryUsage = pAVI->m_dwWidth * pAVI->m_dwHeight * 4;

			// Now create texture
			ID3DTexture2D* pTexture = 0;
			//HRESULT hrr = HW.pDevice->CreateTexture(
			//pAVI->m_dwWidth,pAVI->m_dwHeight,1,0,D3DFMT_A8R8G8B8,D3DPOOL_MANAGED,
			//	&pTexture,NULL
			//	);
			D3D_TEXTURE2D_DESC desc;
			desc.Width = pAVI->m_dwWidth;
			desc.Height = pAVI->m_dwHeight;
			desc.MipLevels = 1;
			desc.ArraySize = 1;
			desc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
			desc.SampleDesc.Count = 1;
			desc.SampleDesc.Quality = 0;
			desc.Usage = D3D_USAGE_DYNAMIC;
			desc.BindFlags = D3D_BIND_SHADER_RESOURCE;
			desc.CPUAccessFlags = D3D_CPU_ACCESS_WRITE;
			desc.MiscFlags = 0;
			HRESULT hrr = HW.pDevice->CreateTexture2D(&desc, 0, &pTexture);

			pSurface = pTexture;
			if (FAILED(hrr))
			{
				FATAL("Invalid video stream");
				R_CHK(hrr);
				xr_delete(pAVI);
				pSurface = 0;
				m_pSRView = 0;
			}
			else
			{
				CHK_DX(HW.pDevice->CreateShaderResourceView(pSurface, 0, &m_pSRView));
			}
		}
	}
	else if (FS.exist(fn, "$game_textures$", *cName, ".seq"))
	{
		// Sequence
		string256 buffer;
		IReader* _fs = FS.r_open(fn);

		flags.seqCycles = FALSE;
		_fs->r_string(buffer, sizeof(buffer));
		if (0 == stricmp(buffer, "cycled"))
		{
			flags.seqCycles = TRUE;
			_fs->r_string(buffer, sizeof(buffer));
		}
		u32 fps = atoi(buffer);
		seqMSPF = 1000 / fps;

		while (!_fs->eof())
		{
			_fs->r_string(buffer, sizeof(buffer));
			_Trim(buffer);
			if (buffer[0])
			{
				// Load another texture
				u32 mem = 0;
				pSurface = ::RImplementation.texture_load(buffer, mem);
				if (pSurface)
				{
					// pSurface->SetPriority	(PRIORITY_LOW);
					seqDATA.push_back(pSurface);
					m_seqSRView.push_back(0);
					HW.pDevice->CreateShaderResourceView(seqDATA.back(), NULL, &m_seqSRView.back());
					flags.MemoryUsage += mem;
				}
			}
		}
		pSurface = 0;
		FS.r_close(_fs);
	}
    else if (FS.exist(fn, "$game_textures$", *cName, ".gif"))
    {
        gifPlayer = xr_new<CGIFAnimationPlayer>();
        if (!gifPlayer->Load(fn))
        {
            xr_delete(gifPlayer);
            pSurface = nullptr;
            m_pSRView = nullptr;
        }
        else
        {
            flags.MemoryUsage = gifPlayer->GetUsedMemory();

            gifPlayer->Play();

            const CGIFAnimationPlayer::Frame* const gifFrame = gifPlayer->GetActiveFrame();
            pSurface = gifFrame->surface;
            m_pSRView = gifFrame->srv;
        }
    }
	else
	{
		// Normal texture
		u32 mem = 0;
		//pSurface = ::RImplementation.texture_load	(*cName,mem);
		pSurface = ::RImplementation.texture_load(*cName, mem, true);

		if (GetUsage() == D3D_USAGE_STAGING)
		{
			flags.bLoadedAsStaging = TRUE;
			bCreateView = false;
		}

		// Calc memory usage and preload into vid-mem
		if (pSurface)
		{
			// pSurface->SetPriority	(PRIORITY_NORMAL);
			flags.MemoryUsage = mem;
		}
		
		if (pSurface && bCreateView)
			CHK_DX(HW.pDevice->CreateShaderResourceView(pSurface, NULL, &m_pSRView));
	}
	PostLoad();
}

void CTexture::Unload()
{
#ifdef DEBUG
	string_path				msg_buff;
	xr_sprintf				(msg_buff,sizeof(msg_buff),"* Unloading texture [%s] pSurface RefCount=",cName.c_str());
#endif // DEBUG

	//.	if (flags.bLoaded)		Msg		("* Unloaded: %s",cName.c_str());

	flags.bLoaded = FALSE;
	flags.bLoadedAsStaging = FALSE;
	if (!seqDATA.empty())
	{
		for (u32 I = 0; I < seqDATA.size(); I++)
		{
			_RELEASE(seqDATA[I]);
			_RELEASE(m_seqSRView[I]);
		}
		seqDATA.clear();
		m_seqSRView.clear();
		pSurface = 0;
		m_pSRView = 0;
	}

    if (gifPlayer)
    {
        xr_delete(gifPlayer);
        pSurface = nullptr;
        m_pSRView = nullptr;
    }

#ifdef DEBUG
	_SHOW_REF		(msg_buff, pSurface);
#endif // DEBUG
	_RELEASE(pSurface);
	_RELEASE(m_pSRView);

	xr_delete(pAVI);
	xr_delete(pTheora);
	m_webui_version = 0; // [ext:webui] the next bind uploads the frame again
	webui_release_shared(); // [ext:webui]

	bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_load);
}

void CTexture::desc_update()
{
	desc_cache = pSurface;
	if (pSurface)
	{
		D3D_RESOURCE_DIMENSION type;
		pSurface->GetType(&type);
		if (D3D_RESOURCE_DIMENSION_TEXTURE2D == type)
		{
			ID3DTexture2D* T = (ID3DTexture2D*)pSurface;
			T->GetDesc(&desc);
		}
	}
}

D3D_USAGE CTexture::GetUsage()
{
	D3D_USAGE res = D3D_USAGE_DEFAULT;

	if (pSurface)
	{
		D3D_RESOURCE_DIMENSION type;
		pSurface->GetType(&type);
		switch (type)
		{
		case D3D_RESOURCE_DIMENSION_TEXTURE1D:
			{
				ID3DTexture1D* T = (ID3DTexture1D*)pSurface;
				D3D_TEXTURE1D_DESC descr;
				T->GetDesc(&descr);
				res = descr.Usage;
			}
			break;

		case D3D_RESOURCE_DIMENSION_TEXTURE2D:
			{
				ID3DTexture2D* T = (ID3DTexture2D*)pSurface;
				D3D_TEXTURE2D_DESC descr;
				T->GetDesc(&descr);
				res = descr.Usage;
			}
			break;

		case D3D_RESOURCE_DIMENSION_TEXTURE3D:
			{
				ID3DTexture3D* T = (ID3DTexture3D*)pSurface;
				D3D_TEXTURE3D_DESC descr;
				T->GetDesc(&descr);
				res = descr.Usage;
			}
			break;

		default:
			VERIFY(!"Unknown texture format???");
		}
	}

	return res;
}

void CTexture::video_Play(BOOL looped, u32 _time)
{
	if (pTheora) pTheora->Play(looped, (_time != 0xFFFFFFFF) ? (m_play_time = _time) : Device.dwTimeContinual);
}

void CTexture::video_Pause(BOOL state)
{
	if (pTheora) pTheora->Pause(state);
}

void CTexture::video_Stop()
{
	if (pTheora) pTheora->Stop();
}

BOOL CTexture::video_IsPlaying()
{
	return (pTheora) ? pTheora->IsPlaying() : FALSE;
}
