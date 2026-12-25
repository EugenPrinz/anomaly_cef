"""A small Markdown -> HTML converter with code highlighting for the site (no dependencies).

Knows what the docs of webui use: headings (with {#id}), paragraphs, nested lists, tables, fenced code, quotes,
callouts (::: note / warn / plan), rules, inline code, bold, italic, links, images, autolinks and raw HTML blocks.
"""
import html
import re

TRANSLIT = dict(zip("абвгґдеёжзийклмнопрстуфхцчшщъыьэюяєії", (
    "a b v g g d e e zh z i y k l m n o p r s t u f h ts ch sh sch - y - e yu ya ye i yi").split()))
TRANSLIT["ъ"] = TRANSLIT["ь"] = ""


def esc(s):
    return html.escape(s, quote=False).replace('"', "&quot;")


def slug(text):
    s = re.sub(r"<[^>]+>|[`*]", "", text).lower()
    s = "".join(TRANSLIT.get(c, c) for c in s)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:60].strip("-") or "s"


# ---------------------------------------------------------------------------------------------------- highlighting
def _rx(*parts):
    return re.compile("|".join(f"(?P<{n}>{p})" for n, p in parts), re.M | re.S)


_STR = r"\"(?:\\.|[^\"\\\n])*\"|'(?:\\.|[^'\\\n])*'"
_NUM = r"(?<![\w.#-])-?\d+(?:\.\d+)?\b"
JS_KW = ("import export from default const let var function return if else for of in while do switch case break continue new "
         "await async try catch finally throw class extends typeof instanceof null undefined true false this interface type "
         "readonly void any").split()
LUA_KW = "local function end if then else elseif for in do while repeat until return nil true false and or not break".split()
LANGS = {
    "js": _rx(("c", r"//[^\n]*|/\*.*?\*/"), ("s", _STR + r"|`(?:\\.|[^`\\])*`"), ("k", r"\b(?:%s)\b" % "|".join(JS_KW)),
              ("n", _NUM), ("f", r"\b[\w$]+(?=\()")),
    "lua": _rx(("c", r"--[^\n]*"), ("s", _STR), ("k", r"\b(?:%s)\b" % "|".join(LUA_KW)), ("n", _NUM), ("f", r"\b\w+(?=\()")),
    "ini": _rx(("c", r";[^\n]*"), ("k", r"^\s*\[[^\]\n]*\]"), ("f", r"^\s*[^=;\[\n]+?(?=\s*=)")),
    "css": _rx(("c", r"/\*.*?\*/"), ("s", _STR), ("k", r"--[\w-]+|@[\w-]+"), ("f", r"[\w-]+(?=\s*:[^{};]*[;}])"), ("n", r"#[0-9a-fA-F]{3,8}\b|" + _NUM)),
    "html": _rx(("c", r"<!--.*?-->"), ("s", _STR), ("k", r"</?!?[A-Za-z][\w-]*|/?>"), ("f", r"\b[\w-]+(?==[\"'])")),
    "json": _rx(("c", r"//[^\n]*"), ("f", r"\"(?:\\.|[^\"\\\n])*\"(?=\s*:)"), ("s", _STR), ("k", r"\b(?:true|false|null)\b"), ("n", _NUM)),
    "powershell": _rx(("c", r"(?<!\S)#[^\n]*"), ("s", _STR), ("k", r"(?<!\S)-{1,2}[A-Za-z][\w-]*|(?<!\S)/[pvm]\b"), ("f", r"\$[\w:]+")),
}
for a, b in {"ts": "js", "javascript": "js", "ltx": "ini", "xml": "html", "ps1": "powershell", "script": "lua", "mjs": "js"}.items():
    LANGS[a] = LANGS[b]


def highlight(code, lang):
    rx = LANGS.get((lang or "").lower())
    if not rx:
        return esc(code)
    out, pos = [], 0
    for m in rx.finditer(code):
        if m.end() == m.start():
            continue
        out.append(esc(code[pos:m.start()]))
        out.append(f'<span class="t{m.lastgroup}">{esc(m.group())}</span>')
        pos = m.end()
    out.append(esc(code[pos:]))
    return "".join(out)


def code_block(code, lang="", caption=""):
    cap = f'<figcaption>{esc(caption)}</figcaption>' if caption else ""
    return (f'<figure class="code">{cap}<pre tabindex="0"><code>{highlight(code.rstrip(chr(10)), lang)}</code></pre></figure>')


# --------------------------------------------------------------------------------------------------------- inline
class Markdown:
    """link(href) -> (href | None, external): None drops the link and keeps its text."""

    def __init__(self, link=lambda h: (h, h.startswith("http")), code_link=lambda c: None):
        self.link, self.code_link = link, code_link
        self.headings, self.ids = [], {}

    def a(self, text, href):
        url, ext = self.link(href)
        if url is None:
            return text
        return f'<a href="{html.escape(url)}"{" class=ext" if ext else ""}>{text}</a>'

    def inline(self, s):
        keep = []

        def stash(h):
            keep.append(h)
            return f"\x00{len(keep) - 1}\x00"

        def code(m):
            c = m.group(2).strip() if m.group(1) != "`" else m.group(2)
            url = self.code_link(c)
            h = f"<code>{esc(c)}</code>"
            return stash(f'<a href="{html.escape(url)}">{h}</a>' if url else h)

        s = re.sub(r"(`+)(.+?)(?<!`)\1(?!`)", code, s)
        s = re.sub(r"\\([\\`*_{}\[\]()#+.!|<>-])", lambda m: stash(esc(m.group(1))), s)
        s = re.sub(r"<(https?://[^>\s]+)>", lambda m: stash(self.a(esc(m.group(1)), m.group(1))), s)
        s = re.sub(r"</?(?:b|i|em|strong|kbd|br|sub|sup|span|a|code|mark)\b[^>]*>", lambda m: stash(m.group()), s)
        s = esc(s)
        s = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", lambda m: stash(f'<img src="{html.escape(self.link(m.group(2))[0] or "")}" alt="{html.escape(m.group(1))}">'), s)
        s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: stash(self.a(self._em(m.group(1)), html.unescape(m.group(2)))), s)
        s = self._em(s)
        while "\x00" in s:
            s = re.sub(r"\x00(\d+)\x00", lambda m: keep[int(m.group(1))], s)
        return s

    @staticmethod
    def _em(s):
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
        return re.sub(r"(?<![\w*])\*(?![\s*])([^*\n]+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", s)

    # ------------------------------------------------------------------------------------------------------ blocks
    def heading(self, level, text):
        m = re.search(r"\s*\{#([\w-]+)\}\s*$", text)
        hid = m.group(1) if m else None
        text = text[:m.start()] if m else text
        hid = hid or slug(text)
        n = self.ids.get(hid, 0)
        self.ids[hid] = n + 1
        if n:
            hid = f"{hid}-{n + 1}"
        inner = self.inline(text)
        self.headings.append((level, re.sub(r"<[^>]+>", "", inner), hid))
        return f'<h{level} id="{hid}">{inner}<a class="anchor" href="#{hid}" aria-hidden="true" tabindex="-1">#</a></h{level}>'

    def render(self, text):
        return "\n".join(self._blocks(text.replace("\r\n", "\n").split("\n")))

    def _blocks(self, lines):
        out, i, n = [], 0, len(lines)
        while i < n:
            ln = lines[i]
            if not ln.strip():
                i += 1
                continue
            m = re.match(r"^(\s*)(```+|~~~+)\s*([\w+-]*)\s*(.*)$", ln)
            if m:
                ind, fence, body = len(m.group(1)), m.group(2), []
                i += 1
                while i < n and not re.match(r"^\s*" + re.escape(fence) + r"\s*$", lines[i]):
                    body.append(re.sub(r"^\s{0,%d}" % ind, "", lines[i]) if ind else lines[i])
                    i += 1
                i += 1
                out.append(code_block("\n".join(body), m.group(3), m.group(4)))
                continue
            m = re.match(r"^:::\s*(\w+)\s*(.*)$", ln)
            if m:
                body = []
                i += 1
                while i < n and lines[i].strip() != ":::":
                    body.append(lines[i])
                    i += 1
                i += 1
                head = f"<p class=callout-title>{self.inline(m.group(2))}</p>" if m.group(2) else ""
                out.append(f'<div class="callout {m.group(1)}">{head}' + "\n".join(self._blocks(body)) + "</div>")
                continue
            m = re.match(r"^(#{1,6})\s+(.*?)\s*#*$", ln)
            if m:
                out.append(self.heading(len(m.group(1)), m.group(2)))
                i += 1
                continue
            if re.match(r"^\s*(-{3,}|\*{3,})\s*$", ln):
                i += 1  # rules only part the sections of the docs: the headings do it here
                continue
            if ln.lstrip().startswith(">"):
                body = []
                while i < n and lines[i].lstrip().startswith(">"):
                    body.append(re.sub(r"^\s*>\s?", "", lines[i]))
                    i += 1
                out.append("<blockquote>" + "\n".join(self._blocks(body)) + "</blockquote>")
                continue
            if re.match(r"^\s*\|", ln) and i + 1 < n and re.match(r"^\s*\|?[\s:|-]+\|?\s*$", lines[i + 1]) and "-" in lines[i + 1]:
                rows = [ln]
                i += 2
                while i < n and re.match(r"^\s*\|", lines[i]):
                    rows.append(lines[i])
                    i += 1
                out.append(self._table(rows))
                continue
            m = re.match(r"^(\s*)([-*+]|\d+[.)])\s+", ln)
            if m:
                block, base = [], len(m.group(1))
                while i < n:
                    l2 = lines[i]
                    if not l2.strip():
                        j = i + 1
                        while j < n and not lines[j].strip():
                            j += 1
                        nxt = lines[j] if j < n else ""
                        ind = len(nxt) - len(nxt.lstrip())
                        if j < n and (ind > base or (ind == base and re.match(r"^\s*([-*+]|\d+[.)])\s+", nxt))):
                            block.append("")
                            i += 1
                            continue
                        break
                    ind = len(l2) - len(l2.lstrip())
                    if ind <= base and not re.match(r"^\s*([-*+]|\d+[.)])\s+", l2) and re.match(r"^\s*(#|\||```|:::|>|<(?:div|table|figure))", l2):
                        break
                    block.append(l2)
                    i += 1
                out.append(self._list(block, base))
                continue
            if re.match(r"^\s*</?(?:div|figure|table|details|summary|section|p|img|dl|ul|ol|iframe|h\d|button|input|label|nav|!--)", ln):
                body = []
                while i < n and lines[i].strip():
                    body.append(lines[i])
                    i += 1
                out.append("\n".join(body))
                continue
            para = []
            while i < n and lines[i].strip() and not re.match(r"^\s*(```|~~~|:::|#{1,6}\s|>|\|.*\|\s*$)", lines[i]):
                if para and re.match(r"^\s*([-*+]|1[.)])\s+", lines[i]):
                    break
                para.append(lines[i].strip())
                i += 1
            if not para:
                para = [lines[i].strip()]
                i += 1
            out.append("<p>" + self.inline("\n".join(para)) + "</p>")
        return out

    def _list(self, block, base):
        items, cur, ordered, start = [], None, False, 1
        for ln in block:
            m = re.match(r"^(\s*)([-*+]|\d+[.)])(\s+)(.*)$", ln)
            if m and len(m.group(1)) <= base:
                if cur is None and m.group(2)[0].isdigit():
                    ordered, start = True, int(m.group(2)[:-1])
                cur = [m.group(4)]
                items.append(cur)
                width = len(m.group(1)) + len(m.group(2)) + len(m.group(3))
            else:
                cur.append(re.sub(r"^\s{0,%d}" % width, "", ln))
        tag = "ol" if ordered else "ul"
        out = []
        for it in items:
            body = self._blocks(it)
            if body and body[0].startswith("<p>") and body[0].count("<p>") == 1:
                body[0] = body[0][3:-4]
            out.append("<li>" + "\n".join(body) + "</li>")
        return f'<{tag}{f" start={start}" if ordered and start != 1 else ""}>' + "".join(out) + f"</{tag}>"

    def _cells(self, row):
        row = row.strip()
        row = row[1:] if row.startswith("|") else row
        cells, cur, i = [], "", 0
        while i < len(row):
            c = row[i]
            if c == "\\" and i + 1 < len(row) and row[i + 1] == "|":
                cur += "|"
                i += 2
                continue
            if c == "|":
                cells.append(cur)
                cur = ""
            else:
                cur += c
            i += 1
        if cur.strip():
            cells.append(cur)
        return [x.strip() for x in cells]

    def _table(self, rows):
        head = self._cells(rows[0])
        w = len(head)
        th = "" if not any(head) else "<thead><tr>" + "".join(f"<th>{self.inline(c)}</th>" for c in head) + "</tr></thead>"
        body = []
        for r in rows[1:]:
            c = self._cells(r)
            c = c[:w - 1] + [" | ".join(c[w - 1:])] if len(c) > w else c + [""] * (w - len(c))
            body.append("<tr>" + "".join(f"<td>{self.inline(x)}</td>" for x in c) + "</tr>")
        return f'<div class="table" tabindex="0"><table>{th}<tbody>{"".join(body)}</tbody></table></div>'
