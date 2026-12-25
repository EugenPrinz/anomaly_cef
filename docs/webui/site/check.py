"""The checks of the built site: links and anchors, nothing from other sites, the words that must not be there, and that
the console page knows every webui_ command the engine registers. Run by build.py."""
import html
import os
import re
from urllib.parse import unquote


def run(out, C, root, here):
    errors, pages = [], {}
    for d, _, files in os.walk(out):
        if ".git" in d.split(os.sep):
            continue
        for f in files:
            if f.endswith(".html"):
                p = os.path.join(d, f)
                pages[os.path.relpath(p, out).replace("\\", "/")] = open(p, encoding="utf-8").read()
    ids = {p: re.findall(r'\sid="([^"]+)"', s) for p, s in pages.items()}
    seen = set()
    for p, s in pages.items():
        demo = p.startswith("demo/")
        if not demo:
            for i in {i for i in ids[p] if ids[p].count(i) > 1}:
                errors.append(f"{p}: the id {i} twice")
        for m in re.finditer(r'\s(href|src|data-src|data-search)="([^"]*)"', re.sub(r"<pre.*?</pre>", "", s, flags=re.S)):
            url = html.unescape(m.group(2))
            if re.match(r"^(https?:|data:|mailto:)", url):
                if m.group(1) == "src" or (m.group(1) == "href" and re.search(r"<link[^>]*rel=\"(?:stylesheet|icon|preload)\"[^>]*" + re.escape(m.group(2)), s)):
                    errors.append(f"{p}: takes {url} from another site")
                continue
            path, _, frag = url.partition("#")
            path = unquote(path.split("?")[0])
            if path.startswith("/"):
                if not path.startswith(C.BASE):
                    errors.append(f"{p}: {url} is outside {C.BASE}")
                    continue
                t = path[len(C.BASE):]
            else:
                t = os.path.normpath(os.path.join(os.path.dirname(p), path)).replace("\\", "/") if path else p
            if t in ("", ".") or t.endswith("/") or os.path.isdir(os.path.join(out, t)):
                t = os.path.normpath(os.path.join(t, "index.html")).replace("\\", "/")
            if not os.path.isfile(os.path.join(out, t)):
                errors.append(f"{p}: broken link {url}")
            elif frag and t in ids and frag not in ids[t]:
                k = (t, frag, p.split("/")[0] if p[:3] in ("uk/", "en/") else "ru")
                if k not in seen:
                    seen.add(k)
                    errors.append(f"{p}: no #{frag} in {t}")
    # words
    for d, _, files in os.walk(out):
        for f in files:
            if f.endswith((".html", ".json", ".js", ".css", ".ltx", ".xml", ".ts")) and ".git" not in d.split(os.sep):
                rel = os.path.relpath(os.path.join(d, f), out).replace("\\", "/")
                s = open(os.path.join(d, f), encoding="utf-8").read()
                for w in C.FORBIDDEN:
                    m = re.search(w, s, re.I)
                    if m:
                        errors.append(f"{rel}: the word [{m.group()}]: ...{s[max(0, m.start() - 60):m.end() + 40]!r}")
    for f in ("style.css",):
        s = open(os.path.join(out, "assets", f), encoding="utf-8").read()
        if re.search(r"url\(['\"]?https?:|@import", s):
            errors.append(f"{f}: takes something from another site")
    # the console page against the engine
    cpp = open(os.path.join(root, "src", "xrGame", "ext", "webui", "webui.cpp"), encoding="utf-8", errors="replace").read()
    cmds = set(re.findall(r'(?:CMD\d\([^,]+, |CCC_WebUI \w+\(|IConsole_Command\(|CCC_Token\(|CCC_Integer(?: \w+)?\()"(webui_\w+)"', cpp))
    for lang in C.LANGS:
        path = os.path.join(here, "content", lang, "console.md")
        if os.path.isfile(path):
            s = open(path, encoding="utf-8").read()
            for c in sorted(cmds):
                if c not in s:
                    errors.append(f"content/{lang}/console.md: the command {c} of the engine is not there")
            for c in sorted(set(re.findall(r"`(webui_\w+)", s)) - cmds):
                if c not in ("webui_cache", "webui_helper", "webui_cef"):
                    errors.append(f"content/{lang}/console.md: the engine has no command {c}")
    return errors
