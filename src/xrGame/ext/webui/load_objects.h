#pragma once
// [ext:webui] load_object_files: which objects of a save come online in the load that has just read it (the rules of
// CSE_ALifeDynamicObject::try_switch_online), and the models they have. load_par reads the files on another thread
#include "../../../xrEngine/load_par.h"
#include "../../ai_space.h"
#include "../../alife_simulator.h"
#include "../../alife_object_registry.h"
#include "../../game_graph.h"
#include <set>
#include <string>
#include <vector>

inline void load_files_of_objects(CALifeObjectRegistry& registry, float online_distance)
{
	if (!(load_par::g_active & load_par::object_files))
		return;
	const CSE_ALifeDynamicObject* actor = registry.object(0, true);
	const CGameGraph* graph = ai().get_game_graph();
	if (!actor || !graph || !graph->valid_vertex_id(actor->m_tGraphID))
		return;
	const auto level = graph->vertex(actor->m_tGraphID)->level_id();
	std::set<std::string> models;
	auto add = [&](LPCSTR name) {
		if (!name || !name[0])
			return;
		string_path n;
		xr_strcpy(n, name);
		xr_strlwr(n);
		if (!strext(n))
			xr_strcat(n, ".ogf");
		models.insert(n);
	};
	for (auto& it : registry.objects())
	{
		CSE_ALifeDynamicObject* O = it.second;
		const CSE_ALifeDynamicObject* top = O; // what lies in a bag goes with its owner
		for (int i = 0; top && top->ID_Parent != 0xffff && i < 16; ++i)
			top = registry.object(top->ID_Parent, true);
		if (!top || !graph->valid_vertex_id(top->m_tGraphID) || graph->vertex(top->m_tGraphID)->level_id() != level ||
			!top->can_switch_online())
			continue;
		if (top->can_switch_offline() && actor->o_Position.distance_to(top->o_Position) > online_distance)
			continue;
		if (CSE_Visual* V = O->visual())
			add(V->get_visual());
		if (top == actor && pSettings->line_exist(O->s_name, "hud"))
		{
			LPCSTR hud = pSettings->r_string(O->s_name, "hud");
			if (hud && pSettings->section_exist(hud) && pSettings->line_exist(hud, "item_visual"))
				add(pSettings->r_string(hud, "item_visual"));
		}
	}
	load_par::read_models(std::vector<std::string>(models.begin(), models.end()));
}
