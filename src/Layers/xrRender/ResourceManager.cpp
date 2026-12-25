// TextureManager.cpp: implementation of the CResourceManager class.
//
//////////////////////////////////////////////////////////////////////

#include "stdafx.h"
#pragma hdrstop

#pragma warning(disable:4995)
#include <d3dx9.h>
#pragma warning(default:4995)

#include "ResourceManager.h"
#include "tss.h"
#include "blenders\blender.h"
#include "blenders\blender_recorder.h"
#include <tbb\parallel_for_each.h>
#if defined(USE_DX11) // [ext:webui] the textures of a load
#include "../../xrEngine/load_par.h"
#include "../../xrCore/load_io.h"
#include <tbb\parallel_for.h>
#include <d3d11_4.h>
#endif

//	Already defined in Texture.cpp
void fix_texture_name(LPSTR fn);

/*
void fix_texture_name(LPSTR fn)
{
	LPSTR _ext = strext(fn);
	if(  _ext					&&
	  (0==stricmp(_ext,".tga")	||
		0==stricmp(_ext,".dds")	||
		0==stricmp(_ext,".bmp")	||
		0==stricmp(_ext,".ogm")	) )
		*_ext = 0;
}
*/
//--------------------------------------------------------------------------------------------------------------
template <class T>
BOOL reclaim(xr_vector<T*>& vec, const T* ptr)
{
	xr_vector<T*>::iterator it = vec.begin();
	xr_vector<T*>::iterator end = vec.end();
	for (; it != end; it++)
		if (*it == ptr)
		{
			vec.erase(it);
			return TRUE;
		}
	return FALSE;
}

//--------------------------------------------------------------------------------------------------------------
IBlender* CResourceManager::_GetBlender(LPCSTR Name)
{
	R_ASSERT(Name && Name[0]);

	LPSTR N = LPSTR(Name);
	map_Blender::iterator I = m_blenders.find(N);
#ifdef _EDITOR
	if (I==m_blenders.end())	return 0;
#else
	//	TODO: DX10: When all shaders are ready switch to common path
#if defined(USE_DX10) || defined(USE_DX11)
	if (I == m_blenders.end())
	{
		Msg("DX10: Shader '%s' not found in library.", Name);
		return 0;
	}
#endif
	if (I == m_blenders.end())
	{
		Debug.fatal(DEBUG_INFO, "Shader '%s' not found in library.", Name);
		return 0;
	}
#endif
	else return I->second;
}

IBlender* CResourceManager::_FindBlender(LPCSTR Name)
{
	if (!(Name && Name[0])) return 0;

	LPSTR N = LPSTR(Name);
	map_Blender::iterator I = m_blenders.find(N);
	if (I == m_blenders.end()) return 0;
	else return I->second;
}

void CResourceManager::ED_UpdateBlender(LPCSTR Name, IBlender* data)
{
	LPSTR N = LPSTR(Name);
	map_Blender::iterator I = m_blenders.find(N);
	if (I != m_blenders.end())
	{
		R_ASSERT(data->getDescription().CLS == I->second->getDescription().CLS);
		xr_delete(I->second);
		I->second = data;
	}
	else
	{
		m_blenders.insert(mk_pair(xr_strdup(Name), data));
	}
}

//////////////////////////////////////////////////////////////////////
// Construction/Destruction
//////////////////////////////////////////////////////////////////////
void CResourceManager::_ParseList(sh_list& dest, LPCSTR names)
{
	if (0 == names || 0 == names[0])
		names = "$null";

	ZeroMemory(&dest, sizeof(dest));
	char* P = (char*)names;
	svector<char, 128> N;

	while (*P)
	{
		if (*P == ',')
		{
			// flush
			N.push_back(0);
			strlwr(N.begin());

			fix_texture_name(N.begin());
			//. andy			if (strext(N.begin())) *strext(N.begin())=0;
			dest.push_back(N.begin());
			N.clear();
		}
		else
		{
			N.push_back(*P);
		}
		P++;
	}
	if (N.size())
	{
		// flush
		N.push_back(0);
		strlwr(N.begin());

		fix_texture_name(N.begin());
		//. andy		if (strext(N.begin())) *strext(N.begin())=0;
		dest.push_back(N.begin());
	}
}

ShaderElement* CResourceManager::_CreateElement(ShaderElement& S)
{
	if (S.passes.empty()) return 0;

	xrCriticalSectionGuard guard(creationGuard);

	// Search equal in shaders array
	for (u32 it = 0; it < v_elements.size(); it++)
		if (S.equal(*(v_elements[it]))) return v_elements[it];

	// Create _new_ entry
	ShaderElement* N = xr_new<ShaderElement>(S);
	N->dwFlags |= xr_resource_flagged::RF_REGISTERED;
	v_elements.push_back(N);
	return N;
}

void CResourceManager::_DeleteElement(const ShaderElement* S)
{
	xrCriticalSectionGuard guard(creationGuard);
	if (0 == (S->dwFlags & xr_resource_flagged::RF_REGISTERED)) return;
	if (reclaim(v_elements, S)) return;
	Msg("! ERROR: Failed to find compiled 'shader-element'");
}

Shader* CResourceManager::_cpp_Create(IBlender* B, LPCSTR s_shader, LPCSTR s_textures, LPCSTR s_constants,
                                      LPCSTR s_matrices)
{
	xrCriticalSectionGuard guard(creationGuard);

	CBlender_Compile C;
	Shader S;

	//.
	// if (strstr(s_shader,"transparent"))	__asm int 3;

	// Access to template
	C.BT = B;
	C.bEditor = FALSE;
	C.bDetail = FALSE;

#if defined(USE_DX11)
	C.HudElement = false;
#endif

#ifdef _EDITOR
	if (!C.BT)			{ ELog.Msg(mtError,"Can't find shader '%s'",s_shader); return 0; }
	C.bEditor			= TRUE;
#endif

	// Parse names
	_ParseList(C.L_textures, s_textures);
	_ParseList(C.L_constants, s_constants);
	_ParseList(C.L_matrices, s_matrices);

#if defined(USE_DX11)
	if (::Render->hud_loading && RImplementation.o.ssfx_core)
	{
		C.HudElement = true;
	}
#endif

	// Compile element	(LOD0 - HQ)
	{
		C.iElement = 0;
		C.bDetail = m_textures_description.GetDetailTexture(C.L_textures[0], C.detail_texture, C.detail_scaler);
		//.		C.bDetail			= _GetDetailTexture(*C.L_textures[0],C.detail_texture,C.detail_scaler);
		ShaderElement E;
		C._cpp_Compile(&E);
		S.E[0] = _CreateElement(E);
	}

	// Compile element	(LOD1)
	{
		C.iElement = 1;
		//.		C.bDetail			= _GetDetailTexture(*C.L_textures[0],C.detail_texture,C.detail_scaler);
		C.bDetail = m_textures_description.GetDetailTexture(C.L_textures[0], C.detail_texture, C.detail_scaler);
		ShaderElement E;
		C._cpp_Compile(&E);
		S.E[1] = _CreateElement(E);
	}

	// Compile element
	{
		C.iElement = 2;
		C.bDetail = FALSE;
		ShaderElement E;
		C._cpp_Compile(&E);
		S.E[2] = _CreateElement(E);
	}

	// Compile element
	{
		C.iElement = 3;
		C.bDetail = FALSE;
		ShaderElement E;
		C._cpp_Compile(&E);
		S.E[3] = _CreateElement(E);
	}

	// Compile element
	{
		C.iElement = 4;
		C.bDetail = TRUE; //.$$$ HACK :)
		ShaderElement E;
		C._cpp_Compile(&E);
		S.E[4] = _CreateElement(E);
	}

	// Compile element
	{
		C.iElement = 5;
		C.bDetail = FALSE;
		ShaderElement E;
		C._cpp_Compile(&E);
		S.E[5] = _CreateElement(E);
	}

	// Hacky way to remove from the HUD mask transparent stuff. ( Let's try something better later... )
	if (::Render->hud_loading)
	{
		if (strstr(s_shader, "lens"))
			S.E[0]->passes[0]->ps->hud_disabled = TRUE;
	}

	// Search equal in shaders array
	for (u32 it = 0; it < v_shaders.size(); it++)
		if (S.equal(v_shaders[it])) return v_shaders[it];

	// Create _new_ entry
	Shader* N = xr_new<Shader>(S);
	N->dwFlags |= xr_resource_flagged::RF_REGISTERED;
	v_shaders.push_back(N);
	return N;
}

Shader* CResourceManager::_cpp_Create(LPCSTR s_shader, LPCSTR s_textures, LPCSTR s_constants, LPCSTR s_matrices)
{
	//#ifndef DEDICATED_SERVER
#ifndef _EDITOR
	if (!g_dedicated_server)
#endif
	{
		//	TODO: DX10: When all shaders are ready switch to common path
#if defined(USE_DX10) || defined(USE_DX11)
		IBlender* pBlender = _GetBlender(s_shader ? s_shader : "null");
		if (!pBlender) return NULL;
		return _cpp_Create(pBlender, s_shader, s_textures, s_constants, s_matrices);
#else	//	USE_DX10
		return _cpp_Create(_GetBlender(s_shader ? s_shader : "null"), s_shader, s_textures, s_constants, s_matrices);
#endif	//	USE_DX10
		//#else
	}
#ifndef _EDITOR
	else
#endif
	{
		return NULL;
	}
	//#endif
}

Shader* CResourceManager::Create(IBlender* B, LPCSTR s_shader, LPCSTR s_textures, LPCSTR s_constants, LPCSTR s_matrices)
{
	//#ifndef DEDICATED_SERVER
#ifndef _EDITOR
	if (!g_dedicated_server)
#endif
	{
		return _cpp_Create(B, s_shader, s_textures, s_constants, s_matrices);
		//#else
	}
#ifndef _EDITOR
	else
#endif
	{
		return NULL;
		//#endif
	}
}

Shader* CResourceManager::Create(LPCSTR s_shader, LPCSTR s_textures, LPCSTR s_constants, LPCSTR s_matrices)
{
	//#ifndef DEDICATED_SERVER
#ifndef _EDITOR
	if (!g_dedicated_server)
#endif
	{
		//	TODO: DX10: When all shaders are ready switch to common path
#if defined(USE_DX10) || defined(USE_DX11)
		if (_lua_HasShader(s_shader))
			return _lua_Create(s_shader, s_textures);
		else
		{
			Shader* pShader = _cpp_Create(s_shader, s_textures, s_constants, s_matrices);
			if (pShader)
				return pShader;
			else
			{
				if (_lua_HasShader("stub_default"))
					return _lua_Create("stub_default", s_textures);
				else
				{
					FATAL("Can't find stub_default.s");
					return 0;
				}
			}
		}
#else	//	USE_DX10
#ifndef _EDITOR
		if (_lua_HasShader(s_shader))
			return _lua_Create(s_shader, s_textures);
		else
#endif
			return _cpp_Create(s_shader, s_textures, s_constants, s_matrices);
#endif	//	USE_DX10
	}
		//#else
#ifndef _EDITOR
	else
#endif
	{
		return NULL;
	}
	//#endif
}

void CResourceManager::Delete(const Shader* S)
{
	xrCriticalSectionGuard guard(creationGuard);
	if (0 == (S->dwFlags & xr_resource_flagged::RF_REGISTERED)) return;
	if (reclaim(v_shaders, S)) return;
	Msg("! ERROR: Failed to find complete shader");
}

#if defined(USE_DX11)
namespace
{
	// [ext:webui] the place of the file of a texture on the disk, looked up as CRender::texture_load does it. A size of
	// 0 - it has none (a video, a sequence, a missing file): its worker takes it at once
	void texture_place(LPCSTR texture, load_io::job& j, load_io::range& r)
	{
		string_path name, fn;
		xr_strcpy(name, texture);
		fix_texture_name(name);
		const CLocatorAPI::file* f = nullptr;
		if (0 == strncmp(name, "levels\\", 7))
		{
			f = FS.exist(fn, "$game_levels$", name + 7, ".dds");
			LPCSTR own = strchr(name + 7, '\\');
			if (!f && own)
				f = FS.exist(fn, "$game_textures$", own + 1, ".dds");
		}
		for (LPCSTR folder : {"$level$", "$game_saves$", "$game_textures$"})
			if (!f)
				f = FS.exist(fn, folder, name, ".dds");
		if (!f)
			return;
		if (f->vfs == 0xffffffff)
		{
			r.file = j.file(f->name);
			r.size = f->size_real;
		}
		else
		{
			r.file = j.file(*FS.m_archives[f->vfs].path);
			r.at = f->ptr;
			r.size = f->size_compressed;
		}
	}

	// [ext:webui] DeferredUpload for a load: the textures that are not loaded yet, by
	// - the workers (as before, but of a lower priority: the frames and the browser come first),
	// - behind one reader that brings their files into the cache in the order of the disk (load_disk_order),
	// - while this thread shows the frames of the loading page (load_textures_async)
	void upload_in_order(CResourceManager::map_Texture& all, xrCriticalSection& guard)
	{
		// what the loading screen draws gets loaded now, by its own frame: the workers and this thread never load one
		// texture both. No such frame (the device is lost) - no frames meanwhile either
		const bool async = (load_par::g_active & load_par::textures) && load_par::page_shown() && load_par::pulse_now(true);

		// a list of its own: a frame of the page may add a texture to the map meanwhile. Plain pointers: the textures of
		// the prefetch have no reference at all, a ref_texture would delete them when the list goes
		xr_vector<CTexture*> list;
		load_io::job_ptr j = std::make_shared<load_io::job>();
		{
			xrCriticalSectionGuard lock(guard);
			for (auto& it : all)
			{
				CTexture* T = it.second;
				if (T->flags.bLoaded)
					continue;
				LPCSTR name = T->cName.c_str();
				if (0 == stricmp(name, "$null") || strstr(name, "$user$") ||
					0 == strncmp(name, WEBUI_TEXTURE_PREFIX, WEBUI_TEXTURE_PREFIX_LEN))
				{
					T->Load(); // no file: marks only
					continue;
				}
				load_io::range r;
				r.tag = u32(list.size());
				if (load_par::g_active & load_par::disk_order)
					texture_place(name, *j, r);
				j->ranges.push_back(r);
				list.push_back(T);
			}
		}
		if (list.empty())
			return;
		load_io::disk_reader& reader = load_par::reader();
		if (load_par::g_active & load_par::disk_order)
		{
			j->sort_by_disk();
			if (!reader.submit(j, true))
				j->done = u32(j->ranges.size()); // no thread for it: the workers read by themselves
		}
		else
			j->done = u32(j->ranges.size());

		const unsigned cores = _max(1u, std::thread::hardware_concurrency());
		const unsigned workers = _max(1u, async && cores > 3 ? cores - 2 : cores);
		auto load_all = [&] {
			load_io::process_behind(reader, *j, workers,
				[](unsigned n, const auto& fn) { tbb::parallel_for(0u, n, 1u, fn, tbb::simple_partitioner()); },
				[&](unsigned i) { list[i]->Load(); });
		};
		load_par::step("the textures");
		HANDLE ready = async ? CreateEventA(nullptr, TRUE, FALSE, nullptr) : nullptr;
		std::thread loader;
		// the loads make their textures with the device; the context is guarded all the same, before they start: a loader
		// of D3DX may use it
		ID3D11Multithread* mt = nullptr;
		BOOL was_protected = FALSE;
		if (ready)
		{
			if (SUCCEEDED(HW.pContext->QueryInterface(__uuidof(ID3D11Multithread), (void**)&mt)) && mt)
				was_protected = mt->SetMultithreadProtected(TRUE);
			try { loader = std::thread([&] { load_all(); SetEvent(ready); }); }
			catch (...) {}
		}
		if (loader.joinable())
		{
			load_par::g_uploading = true;
			{
				load_io::thread_priority above(THREAD_PRIORITY_ABOVE_NORMAL);
				load_io::frame_timer timer;
				while (!timer.wait(ready, _max(load_par::frame_left(), 1.0)))
					load_par::pulse(load_par::textures);
			}
			loader.join();
			load_par::g_uploading = false;
		}
		else
			load_all();
		if (mt)
		{
			mt->SetMultithreadProtected(was_protected);
			mt->Release();
		}
		if (ready)
			CloseHandle(ready);
		if (load_par::g_active & load_par::disk_order)
			Msg("* [load] textures: %u, the disk gave %.0f MB in %.0f ms", u32(list.size()), double(j->bytes) / 1048576.0,
				j->read_ms);
	}
}
#endif

void CResourceManager::DeferredUpload()
{
	if (!RDEVICE.b_is_Ready) return;

	Msg("CResourceManager::DeferredUpload -> START, size = %d", m_textures.size());

	CTimer timer;
	timer.Start();

#if defined(USE_DX11)
	if (load_par::g_active & (load_par::disk_order | load_par::textures | load_par::batch)) // [ext:webui]
		upload_in_order(m_textures, creationGuard);
	else
#endif
	tbb::parallel_for_each(m_textures, [&](auto m_tex) { m_tex.second->Load(); });

	Msg("texture loading time: %d", timer.GetElapsed_ms());
}

void CResourceManager::DeferredUnload()
{
	if (!RDEVICE.b_is_Ready)
		return;

	tbb::parallel_for_each(m_textures, [&](auto m_tex) { m_tex.second->Unload(); });
}

#ifdef _EDITOR
void	CResourceManager::ED_UpdateTextures(AStringVec* names)
{
	// 1. Unload
	if (names){
		for (u32 nid=0; nid<names->size(); nid++)
		{
			map_TextureIt I = m_textures.find	((*names)[nid].c_str());
			if (I!=m_textures.end())	I->second->Unload();
		}
	}else{
		for (map_TextureIt t=m_textures.begin(); t!=m_textures.end(); t++)
			t->second->Unload();
	}

	// 2. Load
	// DeferredUpload	();
}
#endif

void CResourceManager::_GetMemoryUsage(u32& m_base, u32& c_base, u32& m_lmaps, u32& c_lmaps)
{
	m_base = c_base = m_lmaps = c_lmaps = 0;

	map_Texture::iterator I = m_textures.begin();
	map_Texture::iterator E = m_textures.end();
	for (; I != E; I++)
	{
		u32 m = I->second->flags.MemoryUsage;
		if (strstr(I->first, "lmap"))
		{
			c_lmaps ++;
			m_lmaps += m;
		}
		else
		{
			c_base ++;
			m_base += m;
		}
	}
}

void CResourceManager::_DumpMemoryUsage()
{
	xr_multimap<u32, std::pair<u32, shared_str>> mtex;

	// sort
	{
		map_Texture::iterator I = m_textures.begin();
		map_Texture::iterator E = m_textures.end();
		for (; I != E; I++)
		{
			u32 m = I->second->flags.MemoryUsage;
			shared_str n = I->second->cName;
			mtex.insert(mk_pair(m, mk_pair(I->second->dwReference.load(std::memory_order_relaxed), n)));
		}
	}

	// dump
	{
		xr_multimap<u32, std::pair<u32, shared_str>>::iterator I = mtex.begin();
		xr_multimap<u32, std::pair<u32, shared_str>>::iterator E = mtex.end();
		for (; I != E; I++)
			Msg("* %4.1f : [%4d] %s", float(I->first) / 1024.f, I->second.first, I->second.second.c_str());
	}
}

void CResourceManager::Evict()
{
	//	TODO: DX10: check if we really need this method
#if !defined(USE_DX10) && !defined(USE_DX11)
	CHK_DX(HW.pDevice->EvictManagedResources());
#endif	//	USE_DX10
}

/*
BOOL	CResourceManager::_GetDetailTexture(LPCSTR Name,LPCSTR& T, R_constant_setup* &CS)
{
	LPSTR N = LPSTR(Name);
	map_TD::iterator I = m_td.find	(N);
	if (I!=m_td.end())
	{
		T	= I->second.T;
		CS	= I->second.cs;
		return TRUE;
	} else {
		return FALSE;
	}
}*/
