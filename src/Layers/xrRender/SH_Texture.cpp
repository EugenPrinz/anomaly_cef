#include "stdafx.h"
#pragma hdrstop

#include "ResourceManager.h"

#ifndef _EDITOR
#include "../../xrEngine/render.h"
#endif

#include "../../xrEngine/tntQAVI.h"
#include "../../xrEngine/xrTheora_Surface.h"
#include "gifPlayer.h"

#include "dxRenderDeviceRender.h"
#include "../../xrEngine/webui_textures.h" // [ext:webui]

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

	pSurface = surf;
}

ID3DBaseTexture* CTexture::surface_get()
{
	if (pSurface) pSurface->AddRef();
	return pSurface;
}

void CTexture::PostLoad()
{
	if (pTheora) bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_theora);
	else if (pAVI) bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_avi);
	else if (m_is_webui) bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_webui); // [ext:webui]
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

void CTexture::apply_theora(u32 dwStage)
{
	if (pTheora->Update(m_play_time != 0xFFFFFFFF ? m_play_time : RDEVICE.dwTimeContinual))
	{
		R_ASSERT(D3DRTYPE_TEXTURE == pSurface->GetType());
		ID3DTexture2D* T2D = (ID3DTexture2D*)pSurface;
		D3DLOCKED_RECT R;
		RECT rect;
		rect.left = 0;
		rect.top = 0;
		rect.right = pTheora->Width(true);
		rect.bottom = pTheora->Height(true);

		u32 _w = pTheora->Width(false);

		R_CHK(T2D->LockRect(0,&R,&rect,0));
		R_ASSERT(R.Pitch == int(pTheora->Width(false)*4));
		int _pos = 0;
		pTheora->DecompressFrame((u32*)R.pBits, _w - rect.right, _pos);
		VERIFY(u32(_pos) == rect.bottom*_w);
		R_CHK(T2D->UnlockRect(0));
	}
	CHK_DX(HW.pDevice->SetTexture(dwStage,pSurface));
};

void CTexture::apply_avi(u32 dwStage)
{
	if (pAVI->NeedUpdate())
	{
		R_ASSERT(D3DRTYPE_TEXTURE == pSurface->GetType());
		ID3DTexture2D* T2D = (ID3DTexture2D*)pSurface;

		// AVI
		D3DLOCKED_RECT R;
		R_CHK(T2D->LockRect(0,&R,NULL,0));
		R_ASSERT(R.Pitch == int(pAVI->m_dwWidth*4));
		//		R_ASSERT(pAVI->DecompressFrame((u32*)(R.pBits)));
		BYTE* ptr;
		pAVI->GetFrame(&ptr);
		CopyMemory(R.pBits, ptr, pAVI->m_dwWidth*pAVI->m_dwHeight*4);
		//		R_ASSERT(pAVI->GetFrame((BYTE*)(&R.pBits)));

		R_CHK(T2D->UnlockRect(0));
	}
	CHK_DX(HW.pDevice->SetTexture(dwStage,pSurface));
};

void CTexture::apply_seq(u32 dwStage)
{
	// SEQ
	u32 frame = RDEVICE.dwTimeContinual / seqMSPF; //RDEVICE.dwTimeGlobal
	u32 frame_data = seqDATA.size();
	if (flags.seqCycles)
	{
		u32 frame_id = frame % (frame_data * 2);
		if (frame_id >= frame_data) frame_id = (frame_data - 1) - (frame_id % frame_data);
		pSurface = seqDATA[frame_id];
	}
	else
	{
		u32 frame_id = frame % frame_data;
		pSurface = seqDATA[frame_id];
	}
	CHK_DX(HW.pDevice->SetTexture(dwStage,pSurface));
};

void CTexture::apply_gif(u32 dwStage)
{
    if (gifPlayer->UpdateFrame())
    {
        const CGIFAnimationPlayer::Frame* const gifFrame = gifPlayer->GetActiveFrame();
        R_ASSERT(gifFrame);

        pSurface = gifFrame->surface;
    }
    CHK_DX(HW.pDevice->SetTexture(dwStage, pSurface));
}

void CTexture::apply_normal(u32 dwStage)
{
	CHK_DX(HW.pDevice->SetTexture(dwStage,pSurface));
};

// [ext:webui] the frame of the web view of the name ("$webui$<view>"), as in dx10SH_Texture.cpp; here the frames always
// come on the CPU. The texture is a managed one: it lives through a reset of the device
void CTexture::apply_webui(u32 dwStage)
{
	webui_update();
	apply_normal(dwStage);
};

void CTexture::webui_update()
{
	IWebUITextureSource* src = g_webui_textures;
	const char* view = cName.c_str() + WEBUI_TEXTURE_PREFIX_LEN;
	WebUIFrame f;
	if (!m_is_webui || !src || !src->frame(view, f) || f.version == m_webui_version || !f.w || !f.h || !f.bits)
		return;
	LARGE_INTEGER t0, t1, freq;
	QueryPerformanceCounter(&t0);
	bool whole = (m_webui_version == 0);
	if (!pSurface || get_Width() != f.w || get_Height() != f.h)
	{
		ID3DTexture2D* tex = nullptr;
		if (FAILED(HW.pDevice->CreateTexture(f.w, f.h, 1, 0, D3DFMT_A8R8G8B8, D3DPOOL_MANAGED, &tex, nullptr)))
			tex = nullptr;
		surface_set(tex);
		_RELEASE(tex);
		flags.MemoryUsage = pSurface ? f.w * f.h * 4 : 0;
		whole = true;
	}
	if (!pSurface)
		return;
	RECT r = {LONG(f.dirty_x), LONG(f.dirty_y), LONG(f.dirty_x + f.dirty_w), LONG(f.dirty_y + f.dirty_h)};
	if (whole)
		SetRect(&r, 0, 0, f.w, f.h);
	if (r.right > r.left && r.bottom > r.top)
	{
		D3DLOCKED_RECT to;
		if (FAILED(((ID3DTexture2D*)pSurface)->LockRect(0, &to, &r, 0)))
			return; // the next bind tries again
		const size_t row = size_t(r.right - r.left) * 4;
		const u8* from = (const u8*)f.bits + (size_t(r.top) * f.w + r.left) * 4;
		for (LONG y = r.top; y < r.bottom; ++y, from += size_t(f.w) * 4)
			CopyMemory((u8*)to.pBits + size_t(y - r.top) * to.Pitch, from, row);
		((ID3DTexture2D*)pSurface)->UnlockRect(0);
	}
	m_webui_version = f.version;
	QueryPerformanceCounter(&t1);
	QueryPerformanceFrequency(&freq);
	src->taken(view, f.version, unsigned((t1.QuadPart - t0.QuadPart) * 1000000 / freq.QuadPart));
}

namespace
{
	// the texture of a view takes its latched frame now (webui_textures.h)
	void webui_update_texture(const char* view)
	{
		string_path name;
		xr_sprintf(name, "%s%s", WEBUI_TEXTURE_PREFIX, view);
		if (CTexture* t = DEV->_FindTexture(name))
			t->webui_update();
	}

	struct webui_update_registrar
	{
		webui_update_registrar() { g_webui_update_texture = &webui_update_texture; }
	} g_webui_update_registrar;
}

void CTexture::Preload()
{
	m_bumpmap = DEV->m_textures_description.GetBumpName(cName);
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
		// until then one clear pixel: DX9 draws a stage without a texture white (DX10/DX11 - clear)
		ID3DTexture2D* clear = nullptr;
		D3DLOCKED_RECT px;
		if (SUCCEEDED(HW.pDevice->CreateTexture(1, 1, 1, 0, D3DFMT_A8R8G8B8, D3DPOOL_MANAGED, &clear, nullptr)))
		{
			if (SUCCEEDED(clear->LockRect(0, &px, nullptr, 0)))
			{
				*(u32*)px.pBits = 0;
				clear->UnlockRect(0);
			}
			surface_set(clear);
			_RELEASE(clear);
		}
		PostLoad();
		return;
	}

	Preload();
	//#ifndef		DEDICATED_SERVER
#ifndef _EDITOR
	if (!g_dedicated_server)
#endif
	{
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
				BOOL bstop_at_end = (0 != strstr(cName.c_str(), "intro\\")) || (0 != strstr(cName.c_str(), "outro\\"));
				pTheora->Play(!bstop_at_end, RDEVICE.dwTimeContinual);

				// Now create texture
				ID3DTexture2D* pTexture = 0;
				u32 _w = pTheora->Width(false);
				u32 _h = pTheora->Height(false);

				HRESULT hrr = HW.pDevice->CreateTexture(
					_w, _h, 1, 0, D3DFMT_A8R8G8B8, D3DPOOL_MANAGED, &pTexture, NULL);

				pSurface = pTexture;
				if (FAILED(hrr))
				{
					FATAL("Invalid video stream");
					R_CHK(hrr);
					xr_delete(pTheora);
					pSurface = 0;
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
				HRESULT hrr = HW.pDevice->CreateTexture(
					pAVI->m_dwWidth, pAVI->m_dwHeight, 1, 0, D3DFMT_A8R8G8B8, D3DPOOL_MANAGED,
					&pTexture,NULL
				);
				pSurface = pTexture;
				if (FAILED(hrr))
				{
					FATAL("Invalid video stream");
					R_CHK(hrr);
					xr_delete(pAVI);
					pSurface = 0;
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
            }
            else
            {
                flags.MemoryUsage = gifPlayer->GetUsedMemory();

                gifPlayer->Play();

                const CGIFAnimationPlayer::Frame* const gifFrame = gifPlayer->GetActiveFrame();
                pSurface = gifFrame->surface;
            }
        }
		else
		{
			// Normal texture
			u32 mem = 0;
			pSurface = ::RImplementation.texture_load(*cName, mem);

			// Calc memory usage and preload into vid-mem
			if (pSurface)
			{
				// pSurface->SetPriority	(PRIORITY_NORMAL);
				flags.MemoryUsage = mem;
			}
		}
		//#endif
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
	if (!seqDATA.empty())
	{
		for (u32 I = 0; I < seqDATA.size(); I++)
		{
			_RELEASE(seqDATA[I]);
		}
		seqDATA.clear();
		pSurface = 0;
	}
	flags.MemoryUsage = 0;

    if (gifPlayer)
    {
        xr_delete(gifPlayer);
        pSurface = nullptr;
    }

#ifdef DEBUG
	_SHOW_REF		(msg_buff, pSurface);
#endif // DEBUG

	_RELEASE(pSurface);

	xr_delete(pAVI);
	xr_delete(pTheora);

	bind = fastdelegate::FastDelegate1<u32>(this, &CTexture::apply_load);
}

void CTexture::desc_update()
{
	desc_cache = pSurface;
	if (pSurface && (D3DRTYPE_TEXTURE == pSurface->GetType()))
	{
		ID3DTexture2D* T = (ID3DTexture2D*)pSurface;
		R_CHK(T->GetLevelDesc(0,&desc));
	}
}

void CTexture::video_Play(BOOL looped, u32 _time)
{
	if (pTheora) pTheora->Play(looped, (_time != 0xFFFFFFFF) ? (m_play_time = _time) : RDEVICE.dwTimeContinual);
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
