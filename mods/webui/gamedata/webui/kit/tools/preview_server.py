"""The browser preview of webui pages WITH the game's textures: serves gamedata\\webui\\ like https://webui.local/ and
emulates the texture URLs of the engine (stage 1a) from an Anomaly install:

    /tex-regions.json        the regions of configs\\ui\\textures_descr\\*.xml: { version, regions: { id: { file, x, y, w, h } } }
    /tex/<file>.png          a texture of textures_ui.db0 as PNG
    /tex-region/<id>.png     one region cut out
    /icon/<section>.png      the inventory icon of a section (ui_icon_equipment, inv_grid_* x 50 px)

    python preview_server.py --game F:\\Anomaly-1.5.3-Full.2 [--port 8080] [--cache %TEMP%\\webui_tex]
    then http://localhost:8080/kit/showcase.html

Needs Pillow (pip install pillow). The first start unpacks textures_ui.db0 (~70 MB) with the converter.exe of the
install into the cache. Without this server (python -m http.server) the kit shows its flat look.
"""
import argparse, functools, glob, http.server, io, json, os, re, subprocess, sys, tempfile, threading

from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("--game", required=True, help="the Anomaly install (with gamedata\\configs unpacked and db\\textures)")
ap.add_argument("--port", type=int, default=8080)
ap.add_argument("--root", default=os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "..")), help="gamedata\\webui")
ap.add_argument("--cache", default=os.path.join(tempfile.gettempdir(), "webui_tex"))
args = ap.parse_args()

TEX = os.path.join(args.cache, "textures")
if not os.path.isdir(os.path.join(TEX, "ui")):
    conv = os.path.join(args.game, "tools", "converter.exe")
    db = os.path.join(args.game, "db", "textures", "textures_ui.db0")
    print("unpacking", db)
    subprocess.run([conv, "-unpack", "-xdb", db, "-dir", args.cache], cwd=os.path.dirname(conv), check=False)

CFG = os.path.join(args.game, "gamedata", "configs")
lock = threading.Lock()

def load_regions():
    regions = {}
    for xml in sorted(glob.glob(os.path.join(CFG, "ui", "textures_descr", "*.xml"))):
        s = re.sub(r"<!--.*?-->", "", open(xml, "rb").read().decode("cp1251", "replace"), flags=re.S)
        for fm in re.finditer(r'<file\s+name="([^"]+)"\s*>(.*?)</file>', s, flags=re.S):
            f = fm.group(1).replace("\\", "/").lower()
            for t in re.finditer(r"<texture\s+([^>]*)/?>", fm.group(2)):
                a = dict(re.findall(r'(\w+)\s*=\s*"([^"]*)"', t.group(1)))
                try:
                    regions[a["id"]] = {"file": f, "x": int(float(a.get("x", 0))), "y": int(float(a.get("y", 0))),
                                        "w": int(float(a.get("width", 0))), "h": int(float(a.get("height", 0)))}
                except (KeyError, ValueError):
                    pass
    return regions

def load_sections():
    secs, cur = {}, None
    for ltx in glob.glob(os.path.join(CFG, "items", "**", "*.ltx"), recursive=True):
        for line in open(ltx, "rb").read().decode("cp1251", "replace").splitlines():
            line = line.split(";")[0].strip()
            m = re.match(r"^\[([^\]]+)\]\s*(?::\s*(.*))?$", line)
            if m:
                cur = m.group(1).strip().lower()
                secs[cur] = {"_p": [p.strip().lower() for p in (m.group(2) or "").split(",") if p.strip()]}
            elif cur and "=" in line:
                k, v = line.split("=", 1)
                secs[cur][k.strip().lower()] = v.strip()
    return secs

REGIONS = load_regions()
SECS = load_sections()
ATLAS = {}

def param(sec, key, depth=0):
    s = SECS.get(sec)
    if not s or depth > 12:
        return None
    if key in s:
        return s[key]
    for p in s["_p"]:
        v = param(p, key, depth + 1)
        if v is not None:
            return v
    return None

def atlas(f):
    with lock:
        if f not in ATLAS:
            p = os.path.join(TEX, f.replace("/", os.sep) + ".dds")
            ATLAS[f] = Image.open(p).convert("RGBA") if os.path.exists(p) else None
        return ATLAS[f]

def png(im):
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass

    def reply(self, body, ctype):
        if body is None:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?")[0]
        from urllib.parse import unquote
        path = unquote(path)
        if path == "/tex-regions.json":
            return self.reply(json.dumps({"version": 1, "regions": REGIONS}).encode(), "application/json")
        if path.startswith("/tex-region/") and path.endswith(".png"):
            r = REGIONS.get(path[len("/tex-region/"):-4])
            im = r and atlas(r["file"])
            return self.reply(im and png(im.crop((r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"]))), "image/png")
        if path.startswith("/tex/") and path.endswith(".png"):
            im = atlas(path[len("/tex/"):-4].lower())
            return self.reply(im and png(im), "image/png")
        if path.startswith("/icon/") and path.endswith(".png"):
            sec = path[len("/icon/"):-4].lower()
            try:
                x, y = float(param(sec, "inv_grid_x")), float(param(sec, "inv_grid_y"))
                w, h = float(param(sec, "inv_grid_width") or 1), float(param(sec, "inv_grid_height") or 1)
            except (TypeError, ValueError):
                return self.send_error(404)
            im = atlas("ui/ui_icon_equipment")
            return self.reply(im and png(im.crop((int(x * 50), int(y * 50), int((x + w) * 50), int((y + h) * 50)))), "image/png")
        return super().do_GET()

Handler.extensions_map[".js"] = "text/javascript"
print(f"{len(REGIONS)} regions, {len(SECS)} sections; http://localhost:{args.port}/kit/showcase.html")
http.server.ThreadingHTTPServer(("127.0.0.1", args.port), functools.partial(Handler, directory=args.root)).serve_forever()
