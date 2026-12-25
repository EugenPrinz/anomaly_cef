"""Builds the site of webui (GitHub Pages): python docs/webui/site/build.py  ->  _build/webui_site/

Needs only Python 3.9+. The hand-written pages are content/<lang>/<page>.md; they take the reference parts from the docs
of the repository (@include), and the SDK reference is made from kit/js/api_catalog.js and kit/game.d.ts, so a rebuild
brings the site up to date. The checks (links, anchors, words that must not be there) run after the build.
"""
import html
import json
import os
import posixpath
import re
import shutil
import struct
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import config as C  # noqa: E402
import md as M  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(ROOT, "_build", "webui_site")
MOD = os.path.join(ROOT, "mods", "webui", "gamedata", "webui")
PAGES = [p for _, items in C.NAV for p, _ in items]
TITLES = {p: dict(zip(C.LANGS, t)) for _, items in C.NAV for p, t in items}
warnings = []


def read(path):
    with open(path, encoding="utf-8-sig") as f:
        return f.read().replace("\r\n", "\n")


def write(rel, text):
    path = os.path.join(OUT, *rel.split("/"))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def public_files():
    """the files of the public repository (None: the ref is not fetched here, then every file counts as public)"""
    r = subprocess.run(["git", "-c", "core.quotepath=off", "ls-tree", "-r", "--name-only", C.PUBLIC_REF], cwd=ROOT, capture_output=True)
    if r.returncode:
        warnings.append(f"no git ref {C.PUBLIC_REF}: the links to the repository are not checked")
        return None
    files = set(r.stdout.decode("utf-8").splitlines())
    dirs = set()
    for f in files:
        d = posixpath.dirname(f)
        while d and d not in dirs:
            dirs.add(d)
            d = posixpath.dirname(d)
    return files, dirs


PUBLIC = public_files()


# ------------------------------------------------------------------------------------------------------------ URLs
def page_path(lang, slug):
    pre = "" if lang == "ru" else lang + "/"
    return {"home": pre, "index": pre + "wiki/"}.get(slug, f"{pre}wiki/{slug}/")


def rel(frm, to):
    """a link from the folder of a page to a path of the site"""
    to, _, frag = to.partition("#")
    r = posixpath.relpath("/" + to, "/" + frm) if to.strip("/") != frm.strip("/") else ""
    if r and (to.endswith("/") or not to):
        r += "/"
    return (r or ("" if frag else "./")) + ("#" + frag if frag else "")


def repo_url(path):
    path = path.strip("/")
    if PUBLIC is None or path in PUBLIC[0]:
        return f"{C.REPO}/blob/main/{path}"
    return f"{C.REPO}/tree/main/{path}" if path in PUBLIC[1] else None


# ----------------------------------------------------------------------------------------------------- the includes
def words(name):
    """the translations of texts that live in Russian in the code: {Russian: {"uk": ..., "en": ...}}"""
    return json.loads(read(os.path.join(HERE, "content", name)))


SDK_WORDS, EXAMPLE_WORDS = words("sdk_i18n.json"), words("example_i18n.json")


def sdk_doc(lang, doc):
    """a description from the catalog of the SDK in the language of the page"""
    doc = clean(doc)
    if lang == "ru" or not re.search("[А-Яа-яЁё]", doc):
        return doc
    if doc not in SDK_WORDS:
        note = f"no translation of a description of the SDK in content/sdk_i18n.json: {doc[:80]}"
        if note not in warnings:
            warnings.append(note)
        return doc
    return SDK_WORDS[doc][lang]


def example_text(lang, text):
    """the text of examples/ in the language of the page"""
    if lang == "ru":
        return text
    for ru in sorted(EXAMPLE_WORDS, key=len, reverse=True):
        text = text.replace(ru, EXAMPLE_WORDS[ru][lang])
    text = text.replace('<html lang="ru">', f'<html lang="{lang}">')
    left = re.search("[ЫыЭэЪъЁё]" if lang == "uk" else "[А-Яа-яЁёІіЇїЄє]", text)
    if left:
        note = f"Russian text is left in an example ({lang}), see content/example_i18n.json: {text[max(0, left.start() - 30):left.start() + 30]!r}"
        if note not in warnings:
            warnings.append(note)
    return text


def clean(text):
    for a, b in C.CLEAN:
        text = re.sub(a, b, text)
    return text


def section_links(text):
    def one(m):
        n = int(m.group(1))
        return f"[§{n}](wiki:{C.SECTIONS[n]})" if n in C.SECTIONS else m.group()
    parts = re.split(r"(```.*?```|`[^`\n]+`)", text, flags=re.S)
    return "".join(p if i % 2 else re.sub(r"(?<!\[)§(\d+)(?!\.\d)", one, p) for i, p in enumerate(parts))


def include(lang, name, heading, opts):
    src = C.SOURCES[name][lang]
    text = read(os.path.join(ROOT, src))
    lines, start, level, fence = text.split("\n"), None, 0, False
    heads = []
    for i, ln in enumerate(lines):
        if ln.lstrip().startswith("```"):
            fence = not fence
        m = None if fence else re.match(r"^(#+)\s+(.*)$", ln)
        if m:
            heads.append((i, len(m.group(1)), m.group(2)))
    for i, lv, t in heads:
        if t.startswith(heading):
            start, level = i, lv
            break
    if start is None:
        raise SystemExit(f"include: no heading '{heading}' in {src} ({lang})")
    end = next((i for i, lv, _ in heads if i > start and lv <= level), len(lines))
    skip = [s for s in opts.get("skip", "").split("|") if s]
    body, drop = [lines[start]], 0
    for i in range(start + 1, end):
        h = next(((lv, t) for j, lv, t in heads if j == i), None)
        if h:
            if drop and h[0] <= drop:
                drop = 0
            if not drop and any(h[1].startswith(s) for s in skip):
                drop = h[0]
        if not drop:
            body.append(lines[i])
    if "nohead" in opts:
        body = body[1:]
    shift = int(opts.get("level", level)) - level + (0 if "nohead" not in opts else 0)
    if shift:
        fence = False
        for i, ln in enumerate(body):
            if ln.lstrip().startswith("```"):
                fence = not fence
            if not fence and re.match(r"^#+\s", ln):
                body[i] = "#" * max(2, len(ln) - len(ln.lstrip("#")) + shift) + ln.lstrip("#")
    text = "\n".join(body)
    if "from" in opts:
        text = text[text.index(opts["from"]):]
    if "until" in opts:
        text = text[:text.index(opts["until"])]
    if "drop" in opts:  # lines / table rows with this text
        text = "\n".join(l for l in text.split("\n") if not any(d in l for d in opts["drop"].split("|")))
    if "id" in opts:
        text = re.sub(r"^(#+ .*)$", r"\1 {#%s}" % opts["id"], text, count=1, flags=re.M)
    text = re.sub(r"^(#+ )\d+(?:\.\d+)*\.?\s+", r"\1", text, flags=re.M)
    base = posixpath.dirname(src)

    def link(m):
        href = m.group(1)
        if re.match(r"^(https?:|#|wiki:|repo:)", href):
            return m.group()
        p, _, _ = href.partition("#")
        return f"](repo:{posixpath.normpath(posixpath.join(base, p))})"
    text = re.sub(r"\]\(([^)\s]+)\)", link, clean(text))
    return section_links(text) if name == "addon" else text


# ------------------------------------------------------------------------------------------------- the SDK reference
def catalog():
    s = read(os.path.join(MOD, "kit", "js", "api_catalog.js"))
    d, _ = json.JSONDecoder().raw_decode(s[s.index("{"):])
    return d


def signatures():
    """{'actor.money': ('(…)', 'number')} from game.d.ts"""
    s, res = read(os.path.join(MOD, "kit", "game.d.ts")), {}
    for m in re.finditer(r"export interface (?:Ns_(\w+)|(GameObjectMethods))[^{]*\{(.*?)\n\}", s, re.S):
        ns = m.group(1) or "game_object"
        for f in re.finditer(r"^\t(\w+)(\(.*\)): Promise<(.*)>;$", m.group(3), re.M):
            res[f"{ns}.{f.group(1)}"] = (f.group(2), f.group(3))
    return res


CAT, SIG = catalog(), signatures()


def public_functions():
    """what the catalog of the public repository has: the new functions get a mark"""
    r = subprocess.run(["git", "show", f"{C.PUBLIC_REF}:mods/webui/gamedata/webui/kit/js/api_catalog.js"], cwd=ROOT, capture_output=True)
    if r.returncode:
        return {f["name"] for f in CAT["functions"]}
    s = r.stdout.decode("utf-8")
    return {f["name"] for f in json.JSONDecoder().raw_decode(s[s.index("{"):])[0]["functions"]}


PUBLIC_FN = public_functions()
READ = {p["name"] for p in CAT["permissions"] if p.get("default")}


def cpp_list(name):
    s = read(os.path.join(ROOT, "src", "xrGame", "ext", "webui", "webui.cpp"))
    return re.findall(r'"([\w.]+)"', re.search(name + r"\[\]\s*=\s*\{(.*?)\}", s, re.S).group(1))


DANGEROUS, BUILTIN_ONLY, BUILTIN = cpp_list("kDangerous"), cpp_list("kBuiltinOnly"), cpp_list("kBuiltinAddons")


def how(fn):
    ns, name = fn.split(".")
    if ns == "game_object":
        return "obj." + name
    if ns == "game":
        return "game." + name
    return f"game.{ns}.{name}"


def arg_note(a, t):
    b = []
    if "min" in a or "max" in a:
        lo, hi = a.get("min"), a.get("max")
        if a["type"] in ("string", "section", "key"):
            b.append(f"≤ {hi}")
        else:
            b.append(f"{lo}…{hi}" if lo is not None and hi is not None else f"≤ {hi}" if lo is None else f"≥ {lo}")
    if a.get("opt"):
        b.append(t["opt"])
    return f'<code>{M.esc(a["name"])}</code>' + (f' {", ".join(map(str, b))}' if b else "")


def sdk_functions(lang):
    t, out = C.T[lang], []
    groups = {}
    for f in CAT["functions"]:
        groups.setdefault(f["name"].split(".")[0], []).append(f)
    order = ["actor", "game_object", "item", "container", "level", "game", "ini", "alife", "talk", "news", "ui", "storage", "net", "screen", "camera", "sound", "api"]
    out.append(f'<div class="fn-filter"><input type="search" id="fn-filter" aria-label="{t["filter"]}" placeholder="{t["filter"]}">'
               f'<output id="fn-count" data-shown="{t["shown"]}">{len(CAT["functions"])} {t["functions"]}</output></div>')
    for ns in sorted(groups, key=lambda n: order.index(n) if n in order else 99):
        title = {"game_object": "game_object"}.get(ns, ns)
        out.append(f"\n## `{title}` {{#ns-{ns.replace('_', '-')}}}\n")
        for f in groups[ns]:
            sig, ret = SIG.get(f["name"], ("(" + ", ".join(a["name"] + ("?" if a.get("opt") else "") for a in f["args"]) + ")", f.get("ret", "")))
            doc = sdk_doc(lang, f["doc"])
            perm = f["perm"]
            badge = f'<span class="badge">{t["any"]}</span>' if perm == "api" else f'<a class="badge{" ask" if perm in DANGEROUS else ""}" href="{{perm}}">{perm}</a>'
            badge += f'<span class="badge {f["kind"]}">{t[f["kind"]]}</span>'
            if f.get("rate"):
                badge += f'<span class="badge">{t["rate"].format(n=f["rate"]["n"], s=round(f["rate"]["per_ms"] / 1000, 1) if f["rate"]["per_ms"] % 1000 else f["rate"]["per_ms"] // 1000)}</span>'
            if f["name"] not in PUBLIC_FN:
                badge += f'<span class="badge">{t["not_public"]}</span>'
            notes = [arg_note(a, t) for a in f["args"] if "min" in a or "max" in a or a.get("opt")]
            fid = "fn-" + f["name"].replace(".", "-").replace("_", "-")
            ret_l = "" if ret in ("unknown", "") else ret
            head = M.highlight(f'{how(f["name"])}{sig}', "ts") + (f'<span class="ret">: {M.esc(ret_l)}</span>' if ret_l else "")
            out.append(f'<div class="fn" id="{fid}" data-k="{html.escape((f["name"] + " " + perm + " " + doc).lower())}">'
                       f'<h3 class="fn-sig"><a href="#{fid}"><code>{head}</code></a></h3><p>{M.esc(doc).replace("|", "|<wbr>")}</p>'
                       + (f'<p class="fn-args">{t["args"]}: {"; ".join(notes)}</p>' if notes else "") + f'<p class="badges">{badge}</p></div>')
    return "\n".join(out)


def sdk_events(lang):
    t = C.T[lang]
    rows = "".join(f'<tr id="ev-{e["name"].replace("_", "-")}"><td><code>{e["name"]}</code></td><td>{M.esc(sdk_doc(lang, e["doc"])).replace("|", "|<wbr>")}</td><td><code>{e["perm"]}</code></td></tr>'
                   for e in sorted(CAT["events"], key=lambda e: e["name"]))
    head = {"ru": ("Событие", "Условие и данные"), "uk": ("Подія", "Умова та дані"), "en": ("Event", "Condition and data")}[lang]
    return f'<div class="table" tabindex="0"><table><thead><tr><th>{head[0]}</th><th>{head[1]}</th><th>{t["col_perm"]}</th></tr></thead><tbody>{rows}</tbody></table></div>'


PERM_DOC = {
    "ru": {"actor.read": "Чтение состояния игрока: здоровье, деньги, имя, положение", "game.read": "Чтение времени, уровня, погоды, строк и параметров секций", "inventory.read": "Чтение предметов игрока и открытых контейнеров",
           "world.read": "Чтение объектов поблизости: NPC, предметы, ящики", "inventory.write": "Использование, выбрасывание, перемещение и экипировка предметов", "money.write": "Выдача и списание денег с ограничением суммы",
           "actor.write": "Изменение здоровья, выносливости и радиации игрока", "spawn": "Создание предметов в инвентаре игрока с ограничением количества", "world.write": "Изменение мира: время суток",
           "relations.write": "Изменение отношения NPC к игроку с ограничением величины", "network": "Доступ к сайтам, указанным в манифесте", "storage": "Собственное хранилище в сохранении игры", "ui.notify": "Сообщения и новости КПК",
           "ui.window": "Открытие окон своего аддона", "screen.fx": "Экранные эффекты: постобработка, искажение", "camera.fx": "Анимация и покачивание камеры", "sound.play": "Воспроизведение звуков игры (2D)",
           "addons.host": "Загрузка модулей и расширений других аддонов на свои страницы", "addons.manage": "Управление аддонами и их правами", "ui.windows": "Открытие и закрытие любых окон игры",
           "tasks.write": "Закрепление заданий и выбор активного", "options.write": "Изменение настроек игры", "saves.write": "Создание, загрузка и удаление сохранений",
           "game.control": "Новая игра, выход в меню, завершение игры", "map.write": "Собственные метки на карте", "map.actions": "Действия других модификаций в меню точки карты"},
    "uk": {"actor.read": "Читання стану гравця: здоров'я, гроші, ім'я, позиція", "game.read": "Читання часу, рівня, погоди, рядків і параметрів секцій", "inventory.read": "Читання предметів гравця та відкритих контейнерів",
           "world.read": "Читання об'єктів поблизу: NPC, предмети, ящики", "inventory.write": "Використання, викидання, переміщення та екіпірування предметів", "money.write": "Видача та списання грошей з обмеженням суми",
           "actor.write": "Зміна здоров'я, витривалості та радіації гравця", "spawn": "Створення предметів в інвентарі гравця з обмеженням кількості", "world.write": "Зміна світу: час доби",
           "relations.write": "Зміна ставлення NPC до гравця з обмеженням величини", "network": "Доступ до сайтів, зазначених у маніфесті", "storage": "Власне сховище у збереженні гри", "ui.notify": "Повідомлення та новини КПК",
           "ui.window": "Відкриття вікон свого аддона", "screen.fx": "Екранні ефекти: постобробка, спотворення", "camera.fx": "Анімація та похитування камери", "sound.play": "Відтворення звуків гри (2D)",
           "addons.host": "Завантаження модулів і розширень інших аддонів на свої сторінки", "addons.manage": "Керування аддонами та їхніми дозволами", "ui.windows": "Відкриття та закриття будь-яких вікон гри",
           "tasks.write": "Закріплення завдань і вибір активного", "options.write": "Зміна налаштувань гри", "saves.write": "Створення, завантаження та видалення збережень",
           "game.control": "Нова гра, вихід у меню, завершення гри", "map.write": "Власні мітки на карті", "map.actions": "Дії інших модифікацій у меню точки карти"},
    "en": {"actor.read": "Read the player's state: health, money, name, position", "game.read": "Read the time, level, weather, strings and section parameters", "inventory.read": "Read items of the player and of open containers",
           "world.read": "Read nearby objects: NPCs, items, boxes", "inventory.write": "Use, drop, move and equip items", "money.write": "Give and take money, with a limit on the amount",
           "actor.write": "Change the player's health, stamina and radiation", "spawn": "Create items in the player's inventory, with a limit on the number", "world.write": "Change the world: the time of day",
           "relations.write": "Change NPC attitude to the player, within a limit", "network": "Access the sites listed in the manifest", "storage": "Use the addon's own storage in the saved game", "ui.notify": "Show messages and PDA news",
           "ui.window": "Open windows of the same addon", "screen.fx": "Screen effects: post-processing and distortion", "camera.fx": "Camera animation and shake", "sound.play": "Play game sounds (2D)",
           "addons.host": "Load modules and extensions of other addons into its pages", "addons.manage": "Manage addons and their permissions", "ui.windows": "Open and close any game window",
           "tasks.write": "Pin tasks and select the active one", "options.write": "Change game options", "saves.write": "Create, load and delete saved games",
           "game.control": "Start a new game, return to the menu, exit the game", "map.write": "Add custom map marks", "map.actions": "Use actions of other mods in the map point menu"},
}


def sdk_permissions(lang):
    t = C.T[lang]

    def who(p):
        return (0, "p_read") if p in READ else (3, "p_builtin") if p in BUILTIN_ONLY else (2, "p_ask") if p in DANGEROUS else (1, "p_on")
    rows = []
    for p in sorted(CAT["permissions"], key=lambda p: (who(p["name"])[0], p["name"])):
        n, doc = p["name"], clean(p["doc"])
        doc = PERM_DOC.get(lang, {}).get(n) or re.sub(r"^встроенный: ", "", doc)
        k = who(n)[1]
        rows.append(f'<tr id="perm-{n.replace(".", "-")}"><td><code>{n}</code></td><td>{M.esc(doc)}</td><td><span class="who {k[2:]}">{t[k]}</span></td></tr>')
    return (f'<div class="table" tabindex="0"><table><thead><tr><th>{t["col_perm"]}</th><th>{t["col_gives"]}</th><th>{t["col_ask"]}</th></tr></thead>'
            f'<tbody>{"".join(rows)}</tbody></table></div>')


# ------------------------------------------------------------------------------------------------------- the addons
def ltx(path):
    res, sect = {}, None
    for ln in read(path).split("\n"):
        ln = ln.split(";")[0].strip()
        m = re.match(r"^\[([^\]]+)\]", ln)
        if m:
            sect = res.setdefault(m.group(1).lower(), {})
        elif "=" in ln and sect is not None:
            k, v = ln.split("=", 1)
            sect[k.strip().lower()] = v.strip()
    return res


def addons_list(lang):
    """content/addons.json (what each does, by hand) + the manifests (the permissions, the folder)"""
    t, out = C.T[lang], []
    info = json.loads(read(os.path.join(HERE, "content", "addons.json")))
    root = os.path.join(MOD, "addons")
    have = sorted(d for d in os.listdir(root) if os.path.isfile(os.path.join(root, d, "addon.ltx")))
    for d in have:
        if d not in info:
            warnings.append(f"the addon {d} has no words in content/addons.json: it is not on the site")
    for d, a in info.items():
        if d not in have:
            continue
        man = ltx(os.path.join(root, d, "addon.ltx"))
        perms = [p.strip() for p in man["addon"].get("permissions", "").split(",") if p.strip()]
        state = "builtin" if d in BUILTIN else a["state"]
        path = f"mods/webui/gamedata/webui/addons/{d}"
        url = repo_url(path)
        folder = f'<a href="{url}"><code>{d}</code></a>' if url else f'<code>{d}</code>, {t["not_public"]}'
        plist = ", ".join(f"<code>{p}</code>" for p in perms) or t["p_none"]
        out.append(f'<section class="addon" id="{d.replace("_", "-")}"><h3>{M.esc(a[lang][0])} <span class="state {state}">{t[state]}</span></h3>'
                   f'<p>{M.esc(a[lang][1])}</p><p class="meta">{t["p_folder"]}: {folder}. {t["p_rights"]}: {plist}.</p></section>')
    return "\n".join(out)


# -------------------------------------------------------------------------------------------------- images, demos
def webp_size(path):
    b = open(path, "rb").read(32)
    kind = b[12:16]
    if kind == b"VP8 ":
        w, h = struct.unpack("<HH", b[26:30])
        return w & 0x3FFF, h & 0x3FFF
    if kind == b"VP8L":
        n = struct.unpack("<I", b[21:25])[0]
        return (n & 0x3FFF) + 1, ((n >> 14) & 0x3FFF) + 1
    return int.from_bytes(b[24:27], "little") + 1, int.from_bytes(b[27:30], "little") + 1


def img_tag(frm, name, alt, lazy=True, cls=""):
    w, h = webp_size(os.path.join(HERE, "img", name))
    return (f'<img src="{rel(frm, "img/" + name)}" width="{w}" height="{h}" alt="{html.escape(alt)}"' + (' loading="lazy"' if lazy else "")
            + (f' class="{cls}"' if cls else "") + ">")


def demo_html(lang, frm, src, addr, poster, caption, w=820, h=560):
    t = C.T[lang]
    if lang != "ru" and src.startswith("addons/hello/"):
        src = src.replace("addons/hello/", f"addons/hello-{lang}/", 1)
        poster = poster.replace("hello.webp", f"hello-{lang}.webp")
    url = rel(frm, "demo/" + src)
    return (f'<figure class="demo" data-src="{html.escape(url)}" style="--w:{w};--h:{h}"><div class="demo-screen">{img_tag(frm, poster, "", False)}'
            f'<button type="button" class="demo-run">{t["run"]}</button></div>'
            f'<figcaption><code>{M.esc(addr)}</code><span>{caption}</span><a href="{html.escape(url)}">{t["open"]}</a></figcaption></figure>')


def build_demo():
    """the kit and the example addons as they are, with the absolute addresses of the game (/kit/...) made relative"""
    dst = os.path.join(OUT, "demo")
    for f in C.DEMO_FILES:
        s, d = os.path.join(MOD, *f.split("/")), os.path.join(dst, *f.split("/"))
        os.makedirs(os.path.dirname(d), exist_ok=True)
        shutil.copytree(s, d) if os.path.isdir(s) else shutil.copy2(s, d)
    shutil.copytree(os.path.join(HERE, "examples"), os.path.join(dst, "addons"))
    for lang in ("uk", "en"):  # the same example with the texts of that language
        for f in os.listdir(os.path.join(HERE, "examples", "hello")):
            write(f"demo/addons/hello-{lang}/{f}", example_text(lang, read(os.path.join(HERE, "examples", "hello", f))))
    write("demo/tex-regions.json", '{"version":1,"regions":{}}\n')  # no textures of the game here: the flat look of the kit
    for folder, _, files in os.walk(dst):
        for f in files:
            if not f.endswith((".html", ".css", ".js")):
                continue
            p = os.path.join(folder, f)
            up = os.path.relpath(dst, folder).replace("\\", "/")
            s = read(p)
            n = re.sub(r"(?<=[\"'(])/(?=kit/)", up + "/", s) if up != "." else s
            for a, b in C.CLEAN_DEMO:
                n = re.sub(a, b, n)
            if f == "textures.js":  # fetch() resolves by the page, not by the module
                n = n.replace("fetch('/tex-regions.json'", "fetch(new URL('../../tex-regions.json', import.meta.url)")
            if f.endswith(".html"):
                n = n.replace("</head>", f'<link rel="stylesheet" href="{up}/demo.css">\n<script src="{up}/demo.js"></script>\n</head>')
            if n != s:
                with open(p, "w", encoding="utf-8", newline="\n") as o:
                    o.write(n)
    shutil.copy2(os.path.join(HERE, "assets", "demo.css"), dst)
    shutil.copy2(os.path.join(HERE, "assets", "demo.js"), dst)


# ------------------------------------------------------------------------------------------------------- the pages
def opts_of(s):
    return {m.group(1): (m.group(2) if m.group(2) is not None else m.group(3) or "") for m in re.finditer(r'([\w-]+)(?:="([^"]*)"|=(\S+))?', s)}


def expand(lang, frm, text, slug):
    """the directives of a content page: lines that start with @"""
    included = False

    def one(m):
        nonlocal included
        cmd, arg = m.group(1), m.group(2).strip()
        if cmd == "include":
            a = re.match(r'(\w+)\s+"([^"]+)"\s*(.*)$', arg)
            included = True
            return include(lang, a.group(1), a.group(2), opts_of(a.group(3)))
        if cmd == "file":
            a = re.match(r'(\S+)\s+(\w+)\s*(.*)$', arg)
            p = os.path.join(HERE, a.group(1)) if a.group(1).startswith("examples/") else os.path.join(ROOT, a.group(1))
            t = example_text(lang, read(p)) if a.group(1).startswith("examples/") else read(p)
            return f"```{a.group(2)} {a.group(3) or a.group(1)}\n{t.rstrip()}\n```"
        if cmd == "fig":
            a = re.match(r'(\S+)\s+"([^"]*)"\s*(.*)$', arg)
            return f'<figure class="shot"><a href="{rel(frm, "img/" + a.group(1))}">{img_tag(frm, a.group(1), a.group(2))}</a><figcaption>{a.group(2)}</figcaption></figure>'
        if cmd == "demo":
            a = opts_of(arg)
            return demo_html(lang, frm, a["src"], a["addr"], a["poster"], a["caption"], int(a.get("w", 820)), int(a.get("h", 560)))
        if cmd == "same":  # a translation takes the N-th code block of the Russian page: code is not copied by hand
            return re.findall(r"^```.*?^```$", read(os.path.join(HERE, "content", "ru", slug + ".md")), re.S | re.M)[int(arg) - 1]
        if cmd == "since":  # a function the public repository may not have yet
            return "" if arg in PUBLIC_FN else f'::: note {C.T[lang]["since"]}\n{C.T[lang]["since_text"]}\n:::'
        if cmd == "since-commands":  # console commands the public repository may not have yet
            pub = subprocess.run(["git", "show", f"{C.PUBLIC_REF}:src/xrGame/ext/webui/webui.cpp"], cwd=ROOT, capture_output=True).stdout.decode("utf-8", "replace")
            new = [c for c in arg.split() if pub and f'"{c}"' not in pub]
            return f'::: note {C.T[lang]["since"]}\n{C.T[lang]["cmd"].format(c=", ".join(f"`{c}`" for c in new))}\n:::' if new else ""
        if cmd == "sdk-functions":
            return sdk_functions(lang).replace("{perm}", rel(frm, page_path(lang, "permissions")) + "#table")
        return {"sdk-events": sdk_events, "sdk-permissions": sdk_permissions, "addons": addons_list}[cmd](lang)
    text = re.sub(r"^@([\w-]+)[ \t]*(.*)$", one, text, flags=re.M)
    n = len(CAT["functions"])
    text = text.replace("{{functions}}", str(n)).replace("{{events}}", str(len(CAT["events"]))).replace("{{permissions}}", str(len(CAT["permissions"])))
    return text, included


def front(text):
    text = text.replace("{{functions}}", str(len(CAT["functions"]))).replace("{{events}}", str(len(CAT["events"])))
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    meta = dict(re.findall(r"^(\w+):\s*(.*)$", m.group(1), re.M)) if m else {}
    return meta, text[m.end():] if m else text


def linker(lang, frm):
    def link(href):
        if href.startswith("wiki:"):
            slug, _, frag = href[5:].partition("#")
            return rel(frm, page_path(lang, slug) + ("#" + frag if frag else "")), False
        if href.startswith("home:"):
            return rel(frm, page_path(lang, "home")), False
        if href.startswith(("demo:", "img:")):
            return rel(frm, href.replace(":", "/", 1)), False
        if href.startswith("repo:"):
            p = href[5:].strip("/")
            if p in C.DOC_PAGES:
                return rel(frm, page_path(lang, C.DOC_PAGES[p])), False
            u = repo_url(p) if p else C.REPO
            return u, True
        return href, href.startswith("http")
    return link


def code_linker(lang, frm, slug):
    def link(code):
        p = C.CODE_PAGES.get(code)
        return rel(frm, page_path(lang, p)) if p and p != slug else None
    return link


LOGO = ('<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" '
        'stroke-linecap="round" stroke-linejoin="round"/></svg>')
_ICON = '<svg class="{}" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">{}</svg>'
SUN = _ICON.format("sun", '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400"/>')
MOON = _ICON.format("moon", '<path d="M20.500 14.500A8.500 8.500 0 0 1 9.500 3.500a8.500 8.500 0 1 0 11 11z"/>')
# before the first paint: the theme the reader chose, or the one of the system
THEME = "<script>try{var t=localStorage.getItem('theme')}catch(e){}if(t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark')</script>"


def whole_names(page):
    """a short name in a table (E_PERMISSION, -dbg) stays in one piece: the table scrolls instead"""
    def cell(m):
        return re.sub(r"<code>([^<\s]+)</code>", lambda c: f'<code class="k">{c.group(1)}</code>' if len(html.unescape(c.group(1))) <= 28 else c.group(0), m.group(0))
    return re.sub(r"<td[^>]*>.*?</td>", cell, page, flags=re.S)


def layout(lang, slug, title, desc, body, cls, src_lang):
    body = whole_names(body)
    t, frm = C.T[lang], page_path(lang, slug)
    r = lambda p: rel(frm, p)  # noqa: E731
    langs = "".join(f'<a href="{r(page_path(l, slug))}" hreflang="{l}" lang="{l}" title="{C.LANG_NAMES[l]}"{" aria-current=true" if l == lang else ""}>{l.upper()}</a>' for l in C.LANGS)
    alt = "".join(f'<link rel="alternate" hreflang="{l}" href="{C.SITE_URL}{page_path(l, slug)}">' for l in C.LANGS)
    cur = lambda c: ' aria-current="page"' if c else ""  # noqa: E731
    burger = (f'<button type="button" class="burger" aria-label="{t["menu"]}" aria-controls="side" aria-expanded="false"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">'
              f'<path d="M2 5h16M2 10h16M2 15h16" stroke="currentColor" stroke-width="2"/></svg></button>') if cls == "wiki" else ""
    return f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{M.esc(title)}</title>
<meta name="description" content="{html.escape(desc)}">
<meta name="color-scheme" content="light dark">
{THEME}
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:image" content="{C.SITE_URL}img/item-view.webp">
<link rel="canonical" href="{C.SITE_URL}{page_path(lang, slug)}">{alt}
<link rel="icon" href="{r('assets/favicon.svg')}" type="image/svg+xml">
<link rel="stylesheet" href="{r('assets/style.css')}">
<script src="{r('assets/site.js')}" defer></script>
</head>
<body class="{cls}" data-search="{r(f'assets/search-{lang}.json')}" data-root="{r('')}" data-t='{json.dumps({k: t[k] for k in ("copy", "copied", "nothing", "loading", "hint", "stop", "run", "shown")}, ensure_ascii=False).replace("'", "&#39;")}'>
<a class="skip" href="#main">{t["skip"]}</a>
<header class="top">
{burger}<a class="brand" href="{r(page_path(lang, 'home'))}">{LOGO}<span>anomaly_cef</span></a>
<nav class="top-nav"><a href="{r(page_path(lang, 'index'))}"{cur(cls == 'wiki' and slug != 'sdk-reference')}>{t["wiki"]}</a><a href="{r(page_path(lang, 'sdk-reference'))}"{cur(slug == 'sdk-reference')}>{t["sdk"]}</a><a href="{C.REPO}">GitHub</a></nav>
<button type="button" class="search-open" aria-haspopup="dialog"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12.5 12.5L18 18" stroke="currentColor" stroke-width="2"/></svg><span>{t["search_short"]}</span><kbd>/</kbd></button>
<div class="langs" role="group" aria-label="{t["lang"]}">{langs}</div>
<button type="button" class="icon theme" aria-label="{t["theme"]}" title="{t["theme"]}">{SUN}{MOON}</button>
</header>
<dialog class="search" aria-label="{t["search"]}"><div class="search-box"><input type="search" placeholder="{t["search"]}" aria-label="{t["search"]}" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="hits"><button type="button" class="search-close">{t["close"]}</button></div><ul id="hits" role="listbox"></ul><p class="search-hint">{t["hint"]}</p></dialog>
{body}
<footer class="foot"><p>{t["foot"]}</p><p><a href="{r(page_path(lang, 'license'))}">{TITLES['license'][lang]}</a> <a href="{r(page_path(lang, 'roadmap'))}">{TITLES['roadmap'][lang]}</a> <a href="{C.REPO}/issues">GitHub Issues</a></p></footer>
</body>
</html>
"""


def wiki_page(lang, slug, search):
    t, frm = C.T[lang], page_path(lang, slug)
    path = os.path.join(HERE, "content", lang, slug + ".md")
    src_lang = lang if os.path.isfile(path) else "ru"
    meta, text = front(read(path if src_lang == lang else os.path.join(HERE, "content", "ru", slug + ".md")))
    text, included = expand(src_lang, frm, text, slug)
    m = M.Markdown(linker(lang, frm), code_linker(lang, frm, slug))
    body = m.render(text)
    title = meta.get("title") or TITLES[slug][src_lang]
    note = ""
    if src_lang != lang:
        note = f'<div class="callout lang-note" lang="{lang}"><p>{t["untranslated"]}</p></div>'
    elif included and lang != "ru":
        note = f'<div class="callout lang-note"><p>{t["lagging"]}</p></div>'
    side = []
    for g, items in C.NAV:
        ls = "".join(f'<li><a href="{rel(frm, page_path(lang, p))}"{" aria-current=page" if p == slug else ""}>{M.esc(TITLES[p][lang])}</a></li>' for p, _ in items)
        extra = f'<li><a href="{rel(frm, "demo/kit/showcase.html")}">{t["demo"]}</a></li>' if g[0] == "UI-кит" else ""
        side.append(f"<h2>{g[C.LANGS.index(lang)]}</h2><ul>{ls}{extra}</ul>")
    toc_items = [(lv, x, i) for lv, x, i in m.headings if lv in (2, 3)]
    if len(toc_items) > 26:
        toc_items = [h for h in toc_items if h[0] == 2]
    toc = "".join(f'<li class="l{lv}"><a href="#{i}">{x}</a></li>' for lv, x, i in toc_items)
    toc = f'<nav class="toc" aria-label="{t["toc"]}"><details open><summary>{t["toc"]}</summary><ul>{toc}</ul></details></nav>' if len(toc_items) > 1 else '<div class="toc"></div>'
    k = PAGES.index(slug)
    pn = ""
    if k:
        pn += f'<a class="prev" href="{rel(frm, page_path(lang, PAGES[k - 1]))}"><small>{t["prev"]}</small>{M.esc(TITLES[PAGES[k - 1]][lang])}</a>'
    if k + 1 < len(PAGES):
        pn += f'<a class="next" href="{rel(frm, page_path(lang, PAGES[k + 1]))}"><small>{t["next"]}</small>{M.esc(TITLES[PAGES[k + 1]][lang])}</a>'
    lang_attr = f' lang="{src_lang}"' if src_lang != lang else ""
    lead = f'<p class="lead">{m.inline(meta["lead"])}</p>' if meta.get("lead") else ""
    main = (f'<div class="wrap"><nav class="side" id="side" aria-label="{t["menu"]}">{"".join(side)}</nav><main id="main">{note}<article{lang_attr}><h1>{M.esc(title)}</h1>{lead}{body}</article>'
            f'<nav class="pn">{pn}</nav></main>{toc}</div>')
    desc = meta.get("description") or re.sub(r"[`*\[\]]|\(wiki:[^)]*\)", "", meta.get("lead", title))
    write(frm + "index.html", layout(lang, slug, f"{title} — anomaly_cef", desc, main, "wiki", src_lang))
    index_page(search, frm, title, lead + body)


def index_page(search, url, title, body):
    """a record for each section: [url, page title, section, text]"""
    body = re.sub(r'<figure class="demo".*?</figure>', "", body, flags=re.S)
    parts = re.split(r'(?=<h[23] id=)|(?=<div class="fn" id=)|(?=<section class="addon" id=)', body)
    for p in parts:
        m = re.match(r'<(?:h[23]|div class="fn"|section class="addon") id="([^"]+)"[^>]*>(?:<h3[^>]*>)?(.*?)</h[23]>', p, re.S)
        plain = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()  # noqa: E731
        head = plain(re.sub(r'<a class="anchor".*?</a>', "", m.group(2))) if m else ""
        head = re.sub(r"\s+([(),:?.])", r"\1", head).replace("( ", "(")
        text = plain(p[m.end():] if m else p)[:900]
        if text or head:
            search.append([url + ("#" + m.group(1) if m else ""), title, head, text])


def home_page(lang, search):
    frm = page_path(lang, "home")
    path = os.path.join(HERE, "content", lang, "home.html")
    s = read(path)
    meta, s = front(s)
    link = linker(lang, frm)
    s = re.sub(r"\{\{code (\w+) ([^\n}]+)\}\}", lambda m: M.code_block(read(os.path.join(HERE, m.group(2))), m.group(1)), s)
    def tabs(m):
        files = m.group(1).split()
        ids = [os.path.basename(f) for f in files]
        bs = "".join(f'<button type="button" role="tab" id="tab-{i}" aria-controls="panel-{i}" aria-selected="{str(i == 0).lower()}">{n}</button>' for i, n in enumerate(ids))
        ps = "".join(f'<div role="tabpanel" id="panel-{i}" aria-labelledby="tab-{i}"{" hidden" if i else ""}>{M.code_block(example_text(lang, read(os.path.join(HERE, *f.split("/")))), f.rsplit(".", 1)[1])}</div>' for i, f in enumerate(files))
        return f'<div class="tabs"><div class="tablist" role="tablist">{bs}</div>{ps}</div>'
    s = re.sub(r"\{\{tabs ([^}]+)\}\}", tabs, s)
    s = re.sub(r'\{\{img (\S+) "([^"]*)"\}\}', lambda m: f'<a href="{rel(frm, "img/" + m.group(1))}">{img_tag(frm, m.group(1), m.group(2))}</a>', s)
    s = re.sub(r"\{\{demo (.*?)\}\}", lambda m: (lambda a: demo_html(lang, frm, a["src"], a["addr"], a["poster"], a["caption"], int(a.get("w", 820)), int(a.get("h", 560))))(opts_of(m.group(1))), s)
    s = s.replace("{{functions}}", str(len(CAT["functions"])))
    s = re.sub(r'href="((?:wiki|home|repo|demo):[^"]*)"', lambda m: f'href="{html.escape(link(m.group(1))[0] or C.REPO)}"', s)
    write(frm + "index.html", layout(lang, "home", meta["title"], meta["description"], f'<main id="main" class="home">{s}</main>', "home-page", lang))


def main():
    if os.path.isdir(OUT):
        for e in os.listdir(OUT):  # (the folder itself may be open in a server)
            p = os.path.join(OUT, e)
            if e == ".git":
                continue
            shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    os.makedirs(os.path.join(OUT, "assets"), exist_ok=True)
    for f in ("style.css", "site.js", "favicon.svg"):
        shutil.copy2(os.path.join(HERE, "assets", f), os.path.join(OUT, "assets"))
    shutil.copytree(os.path.join(HERE, "img"), os.path.join(OUT, "img"))
    build_demo()
    for lang in C.LANGS:
        search = []
        home_page(lang, search)
        for p in PAGES:
            wiki_page(lang, p, search)
        write(f"assets/search-{lang}.json", json.dumps(search, ensure_ascii=False, separators=(",", ":")))
    write(".nojekyll", "")
    write("404.html", f"""<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>404 — anomaly_cef</title>{THEME}
<link rel="stylesheet" href="{C.BASE}assets/style.css"><link rel="icon" href="{C.BASE}assets/favicon.svg"></head><body class="lost"><main><h1>Такой страницы нет</h1>
<p>Возможно, её переименовали. <a href="{C.BASE}">Главная</a>, <a href="{C.BASE}wiki/">вики</a>.</p><p lang="en">There is no such page. <a href="{C.BASE}en/">Home</a>, <a href="{C.BASE}en/wiki/">wiki</a>.</p></main></body></html>\n""")
    urls = "".join(f"<url><loc>{C.SITE_URL}{page_path(l, p)}</loc></url>" for l in C.LANGS for p in ["home"] + PAGES)
    write("sitemap.xml", f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n')
    import check
    errors = check.run(OUT, C, ROOT, HERE)
    for w in warnings:
        print("warning:", w)
    for e in errors:
        print("ERROR:", e)
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(OUT) if ".git" not in d for f in fs)
    n = sum(len([f for f in fs if f == "index.html"]) for d, _, fs in os.walk(OUT) if os.sep + "demo" not in d)
    print(f"{n} pages, {size / 1e6:.1f} MB in {os.path.relpath(OUT, ROOT)}; errors: {len(errors)}")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
