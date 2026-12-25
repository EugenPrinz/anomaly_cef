"""The state the test wrote (item_view_test.lua ... state.json, the strings in cp1251) -> js/mock_data.json.
   python make_mock.py state.json"""
import json, os, sys

def short(o, gun=False):
    if isinstance(o, float): return round(o, 4)
    if isinstance(o, list): return [short(v, gun) for v in o]
    if isinstance(o, dict):
        return {k: [[r["id"], round(r["value"], 4), round(r["bar"], 4)] for r in v] if k in ("stats", "after") and v and "name" not in v[0] and gun else short(v, gun) for k, v in o.items()}
    return o

d = json.loads(open(sys.argv[1], "rb").read().decode("cp1251"))
out = {"items": d["items"]["list"], "states": [short(s, s.get("gun")) for s in d["states"]]}
for w in out["items"]:
    slot = {"wpn_ak74": 2, "wpn_fort": 1}.get(w["sec"])
    if slot: w["slot"] = slot
out["items"].sort(key=lambda w: (w["kind"] != "weapon", w["sec"] != "wpn_ak74" and w["kind"] == "weapon", w.get("slot", 9) if w["kind"] == "weapon" else 0))
for s in out["states"]:
    if "mag" in s: s["mag"]["count"] = min(24, s["mag"]["size"])
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "js", "mock_data.json")
open(path, "w", encoding="utf-8", newline="\n").write(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
