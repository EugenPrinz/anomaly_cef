"""The checks of the web PDA without the game: one command, a non-zero exit code on any failure.

    python tools\\tests\\webui_pda\\run_tests.py [--game F:\\Anomaly-1.5.3-Full.2] [--no-page] [--keep]

1. Lua (LuaJIT, the engine's Lua): webui_pda.script in a pretend game (lua\\game.lua: the real configs, texts and native
   PDA scripts of the install, the engine faked) - lua\\checks.lua for the 2D and the 3D PDA.
2. What the script says to the page there (lua\\fixture.lua), Russian and English -> out\\fixture_<lang>.json.
3. The page in headless Chrome, answered with those messages (addons\\pda\\mock.js ?fixture=): page\\selftest.js
   (tabs, map, mouse, wheel, drag, right click, Russian text, Esc, the places of the native XML) at 1920x1080 and
   1280x720 -> out\\selftest_<lang>_<size>.json; a screenshot of every tab -> out\\shots\\.

Needs: LuaJIT (LUAJIT or the NuGet package of the repo's build), Chrome or Edge, Python with Pillow (the preview server of
the kit serves the game's textures). The install needs gamedata\\configs and gamedata\\scripts unpacked.
"""
import argparse, glob, json, os, shutil, socket, subprocess, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
WEBUI = os.path.join(REPO, "mods", "webui", "gamedata", "webui")
OUT = os.path.join(HERE, "out")
TABS = ["eptTasks", "eptRanking", "eptRelations", "eptContacts", "eptEncyclopedia", "eptRadio", "eptLogs"]

ap = argparse.ArgumentParser()
ap.add_argument("--game", default=os.environ.get("ANOMALY", r"F:\Anomaly-1.5.3-Full.2"))
ap.add_argument("--no-page", action="store_true", help="the Lua checks only")
ap.add_argument("--keep", action="store_true", help="keep the test server running (prints its address)")
args = ap.parse_args()


def find_luajit():
    if os.environ.get("LUAJIT"):
        return os.environ["LUAJIT"]
    for p in glob.glob(os.path.join(os.path.expanduser("~"), ".nuget", "packages", "*luajit*", "*", "bin", "luajit.exe")):
        return p
    return shutil.which("luajit")


def find_chrome():
    for p in [os.environ.get("CHROME", ""), r"C:\Program Files\Google\Chrome\Application\chrome.exe",
              r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"]:
        if p and os.path.exists(p):
            return p
    return None


failed = []


def step(name, ok, detail=""):
    print(("ok    " if ok else "FAIL  ") + name + (f"  ({detail})" if detail and not ok else ""))
    if not ok:
        failed.append(name)


os.makedirs(OUT, exist_ok=True)
luajit = find_luajit()
step("LuaJIT found", bool(luajit), "set LUAJIT")
if not luajit:
    sys.exit(1)
game = args.game.replace("\\", "/")
repo = REPO.replace("\\", "/")

# 1. syntax and the Lua checks
script = os.path.normpath(os.path.join(WEBUI, "..", "scripts", "webui_pda.script"))
lua_path = script.replace("\\", "/")
r = subprocess.run([luajit, "-e", f"local f, e = loadfile([[{lua_path}]]) if not f then io.stderr:write(e) os.exit(1) end"], capture_output=True, text=True, timeout=60)
step("webui_pda.script compiles (LuaJIT)", r.returncode == 0, r.stderr.strip()[:300])
for mode in ["2d", "3d"]:
    r = subprocess.run([luajit, os.path.join(HERE, "lua", "checks.lua"), game, repo, mode], capture_output=True, text=True, encoding="utf-8", errors="replace")
    lines = [l for l in r.stdout.splitlines() if l.startswith(("FAIL", "checks", "hello", "SLOW"))]
    for l in lines:
        print("      " + l)
    step(f"Lua checks {mode}", r.returncode == 0, (r.stderr or "").strip()[-300:])

# 2. the messages for the page
for lang in ["rus", "eng"]:
    raw = os.path.join(OUT, f"fx_{lang}.raw")
    r = subprocess.run([luajit, os.path.join(HERE, "lua", "fixture.lua"), game, repo, lang, raw], capture_output=True, text=True, encoding="utf-8", errors="replace")
    ok = r.returncode == 0 and os.path.exists(raw)
    if ok:
        # the engine sends the game's strings (cp1251) as UTF-8
        text = open(raw, "rb").read().decode("cp1251")
        try:
            json.loads(text)
            open(os.path.join(OUT, f"fixture_{lang}.json"), "w", encoding="utf-8").write(text)
        except ValueError as e:
            ok = False
            r = subprocess.CompletedProcess([], 1, "", str(e))
    step(f"messages of the script for the page ({lang})", ok, (r.stderr or "").strip()[-300:])
if args.no_page or failed:
    print("FAILED: " + ", ".join(failed) if failed else "all passed")
    sys.exit(1 if failed else 0)

# 3. the page: a copy of gamedata\webui with the tests, the kit's preview server, headless Chrome
www = os.path.join(OUT, "www")
shutil.rmtree(www, ignore_errors=True)
shutil.copytree(WEBUI, www)
os.makedirs(os.path.join(www, "__test"))
shutil.copy(os.path.join(HERE, "page", "selftest.js"), os.path.join(www, "__test"))
for lang in ["rus", "eng"]:
    shutil.copy(os.path.join(OUT, f"fixture_{lang}.json"), os.path.join(www, "__test"))
s = socket.socket()
s.bind(("127.0.0.1", 0))
port = s.getsockname()[1]
s.close()
server = subprocess.Popen([sys.executable, os.path.join(WEBUI, "kit", "tools", "preview_server.py"), "--game", args.game, "--port", str(port), "--root", www],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
base = f"http://127.0.0.1:{port}"
for _ in range(120):
    try:
        urllib.request.urlopen(base + "/addons/pda/index.html", timeout=1)
        break
    except Exception:
        time.sleep(0.5)
chrome = find_chrome()
step("Chrome or Edge found", bool(chrome), "set CHROME")
try:
    if chrome:
        sys.path.insert(0, HERE)
        from cdp import Chrome
        shots = os.path.join(OUT, "shots")
        os.makedirs(shots, exist_ok=True)
        times = {}
        for lang in ["rus", "eng"]:
            c = Chrome(chrome, os.path.join(OUT, "chrome_profile"))
            try:
                for w, h in [(1920, 1080), (1280, 720), (1024, 768)]:
                    c.size(w, h)
                    c.go(f"{base}/addons/pda/index.html?fixture=/__test/fixture_{lang}.json&selftest=/__test/selftest.js&tutorial=off")
                    res = c.js("""(async () => { for (let i = 0; i < 240 && !document.getElementById('pda-selftest'); i++) await new Promise(r => setTimeout(r, 250));
                        const e = document.getElementById('pda-selftest'); return e ? JSON.parse(e.textContent) : null; })()""", 90)
                    errs = [e for e in c.errors() if "404" not in e and "Failed to load resource" not in e]
                    tag = f"{lang} {w}x{h}"
                    if res:
                        json.dump(res, open(os.path.join(OUT, f"selftest_{lang}_{w}x{h}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
                        for name, ok, detail in res["results"]:
                            if not ok:
                                print(f"      FAIL {name}: {detail}")
                        times[tag] = res["times"]
                    for e in errs:
                        print(f"      page error: {e}")
                    step(f"page self-test {tag}" + (f": {res['passed']} passed, {res['failed']} failed" if res else ""), bool(res and res["ok"]) and not errs,
                         "no result" if not res else "errors on the page" if errs else "")
                # every tab at 1920x1080, then a resize of the window while it is open
                c.size(1920, 1080)
                c.go(f"{base}/addons/pda/index.html?fixture=/__test/fixture_{lang}.json&tutorial=off")
                c.js("(async () => { for (let i = 0; i < 80 && !(window.pda && document.querySelectorAll('.pda-tab').length >= 7); i++) await new Promise(r => setTimeout(r, 250)); })()")
                for t in TABS:
                    c.js(f"(async () => {{ pda.showTab('{t}'); await new Promise(r => setTimeout(r, 1200)); }})()")
                    c.shot(os.path.join(shots, f"{lang}_{t}.png"))
                c.js("pda.showTab('eptTasks')")
                c.size(1280, 720)
                ok = c.js("""(async () => { await new Promise(r => setTimeout(r, 600)); const r = document.querySelector('.pda').getBoundingClientRect();
                    return Math.abs(r.height - 720) < 2 && Math.abs(r.width - 819 * 1280 / 1024) < 2; })()""")
                c.shot(os.path.join(shots, f"{lang}_resized_1280x720.png"))
                step(f"the page follows a resize of the window ({lang})", ok)
            finally:
                c.close()
        print("      times (ms):")
        for tag, t in times.items():
            print(f"        {tag}: " + ", ".join(f"{k} {v}" for k, v in t.items()))
        print(f"      screenshots: {shots}")
    if args.keep:
        print(f"the test site: {base}/addons/pda/index.html?fixture=/__test/fixture_rus.json&selftest=/__test/selftest.js  (Ctrl+C stops)")
        server.wait()
finally:
    server.terminate()

print("FAILED: " + ", ".join(failed) if failed else "all passed")
sys.exit(1 if failed else 0)
