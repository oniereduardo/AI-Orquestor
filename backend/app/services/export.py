"""Exportación de artefactos Markdown a PDF (Chrome headless) y DOCX (python-docx)."""
import html as htmlmod
import os
import platform
import re
import shutil
import subprocess
import tempfile
from html.parser import HTMLParser
from pathlib import Path

import markdown
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
]
CALLOUTS = {"NOTE": ("Nota", "#4C8DFF"), "TIP": ("Consejo", "#2FB67C"), "IMPORTANT": ("Importante", "#A371F7"),
            "WARNING": ("Advertencia", "#D29922"), "CAUTION": ("Precaución", "#F05252")}


# ---------------------------------------------------------------- Markdown → HTML
LIST_ITEM = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+")


def _normalize_lists(md: str) -> str:
    """Adapta listas al estilo GFM para python-markdown: cada nivel de anidación (sea cual sea su sangría
    original: 2, 3 o 4 espacios) pasa a 4 espacios, y se separa con una línea en blanco una lista numerada
    que sigue a una de viñetas (o al revés) en el primer nivel."""
    out, stack, prev_kind, fence = [], [], None, False
    for line in md.split("\n"):
        if line.lstrip().startswith(("```", "~~~")):
            fence = not fence
        m = None if fence else LIST_ITEM.match(line)
        if m:
            spaces = len(m.group(1).replace("\t", "    "))
            while stack and stack[-1] > spaces:
                stack.pop()
            if not stack or stack[-1] < spaces:
                stack.append(spaces)
            level = len(stack) - 1
            kind = "ol" if m.group(2)[0].isdigit() else "ul"
            if level == 0 and prev_kind and prev_kind != kind and out and out[-1].strip():
                out.append("")
            if level == 0:
                prev_kind = kind
            line = " " * (4 * level) + line.lstrip()
        elif line.strip() and not line[:1].isspace():
            stack, prev_kind = [], None
        out.append(line)
    return "\n".join(out)


def _preprocess(md: str) -> str:
    md = _normalize_lists(md)
    # Checklists GFM → casillas.
    md = re.sub(r"^(\s*[-*]\s+)\[ \]\s+", r"\1☐ ", md, flags=re.M)
    md = re.sub(r"^(\s*[-*]\s+)\[[xX]\]\s+", r"\1☑ ", md, flags=re.M)
    return md


def to_html_body(md: str) -> str:
    body = markdown.markdown(_preprocess(md), extensions=["tables", "fenced_code", "sane_lists", "attr_list"])

    # Callouts GFM: <blockquote><p>[!NOTE] texto…</p></blockquote>
    def callout(m):
        kind = m.group(1).upper()
        label, color = CALLOUTS.get(kind, CALLOUTS["NOTE"])
        return f'<blockquote class="callout" style="border-left-color:{color}"><p class="ct" style="color:{color}">{label}</p><p>'
    return re.sub(r"<blockquote>\s*<p>\[!(\w+)\]\s*", callout, body)


PRINT_CSS = """
@page { size: A4; margin: 25mm; }
* { box-sizing: border-box; }
body { font-family: Inter, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #14171C; font-size: 10.5pt; line-height: 1.6; }
header.meta { border-bottom: 1px solid #E3E6EB; padding-bottom: 8px; margin-bottom: 18px; font: 8.5pt "JetBrains Mono", Menlo, monospace; color: #555C68; display: flex; justify-content: space-between; gap: 12px; }
h1 { font-size: 20pt; line-height: 1.25; margin: 0 0 12px; letter-spacing: -.01em; }
h2 { font-size: 14pt; margin: 22px 0 8px; padding-bottom: 5px; border-bottom: 1px solid #E3E6EB; }
h3 { font-size: 11.5pt; margin: 16px 0 6px; }
h4, h5, h6 { font-size: 10.5pt; margin: 12px 0 4px; color: #555C68; }
p, ul, ol, table, pre, blockquote { margin: 0 0 10px; }
ul, ol { padding-left: 20px; } li { margin: 2px 0; }
a { color: #5B5BD6; text-decoration: none; }
code { font-family: "JetBrains Mono", Menlo, monospace; font-size: 8.8pt; background: #F1F3F6; border: 1px solid #E3E6EB; border-radius: 3px; padding: 0 4px; }
pre { background: #F7F8FA; border: 1px solid #E3E6EB; border-radius: 6px; padding: 10px 12px; white-space: pre-wrap; word-break: break-word; }
pre code { background: none; border: 0; padding: 0; }
table { width: 100%; border-collapse: collapse; font-size: 9.5pt; page-break-inside: avoid; }
th, td { border: 1px solid #E3E6EB; padding: 5px 8px; text-align: left; vertical-align: top; }
th { background: #F1F3F6; font-weight: 600; }
blockquote { border-left: 3px solid #8B93A1; background: #F7F8FA; padding: 6px 12px; color: #333; border-radius: 0 6px 6px 0; }
blockquote.callout .ct { font-weight: 600; font-size: 8.5pt; letter-spacing: .06em; text-transform: uppercase; margin: 0 0 2px; }
hr { border: 0; border-top: 1px solid #E3E6EB; margin: 16px 0; }
h1, h2, h3 { page-break-after: avoid; }
"""


_FONT_STACKS = {
    "sans": 'Inter, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif',
    "serif": 'Georgia, "Times New Roman", "Iowan Old Style", serif',
    "mono": '"JetBrains Mono", Menlo, Consolas, monospace',
}
_DENSITY_STYLE = {
    "compact": ("9.5pt", "1.42"),
    "normal": ("10.5pt", "1.6"),
    "airy": ("11.2pt", "1.78"),
}


def to_html_document(md: str, title: str, meta_line: str = "", design: dict | None = None, logo_data_uri: str = "") -> str:
    d = design or {}
    accent = d.get("accent") or "#5B5BD6"
    font_css = _FONT_STACKS.get(d.get("font") or "sans", _FONT_STACKS["sans"])
    size_css, lh_css = _DENSITY_STYLE.get(d.get("density") or "normal", _DENSITY_STYLE["normal"])
    show_header = d.get("show_header", True)
    show_footer = d.get("show_footer", True)
    logo_pos = d.get("logo_position") or "left"
    try:
        logo_size = max(16, min(120, int(d.get("logo_size") or 40)))
    except (TypeError, ValueError):
        logo_size = 40
    lang = "en" if d.get("language") == "en" else "es"

    overrides = (
        f"body {{ font-family: {font_css}; font-size: {size_css}; line-height: {lh_css}; }}\n"
        f"a {{ color: {accent}; }}\n"
        f"h2 {{ border-bottom-color: {accent}44; }}\n"
        f"blockquote {{ border-left-color: {accent}; }}\n"
        ".doc-logo { display: flex; margin-bottom: 12px; }\n"
        ".doc-logo.pos-left { justify-content: flex-start; }\n"
        ".doc-logo.pos-center { justify-content: center; }\n"
        ".doc-logo.pos-right { justify-content: flex-end; }\n"
        f".doc-logo img {{ height: {logo_size}px; width: auto; max-width: {logo_size * 3}px; object-fit: contain; border-radius: 8px; }}\n"
        "footer.doc-foot { margin-top: 28px; padding-top: 8px; border-top: 1px solid #E3E6EB; "
        'font: 8pt "JetBrains Mono", Menlo, monospace; color: #7C8492; display: flex; justify-content: space-between; }\n'
    )
    head = (
        f'<header class="meta"><span>{htmlmod.escape(meta_line)}</span><span>Spec2Ship</span></header>'
        if (meta_line and show_header) else ""
    )
    logo_html = (
        f'<div class="doc-logo pos-{htmlmod.escape(logo_pos)}"><img src="{logo_data_uri}" alt=""></div>'
        if (logo_data_uri and logo_pos in ("left", "center", "right")) else ""
    )
    foot = (
        f'<footer class="doc-foot"><span>{htmlmod.escape(title)}</span><span>Spec2Ship</span></footer>'
        if show_footer else ""
    )
    return (f'<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><title>{htmlmod.escape(title)}</title>'
            f"<style>{PRINT_CSS}\n{overrides}</style></head><body>{head}{logo_html}{to_html_body(md)}{foot}</body></html>")


# ---------------------------------------------------------------- PDF
CHROME_BINARIES = (
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "microsoft-edge",
    "msedge",
    "chrome",
)


def _windows_chrome_candidates() -> list[str]:
    roots = [os.environ.get(k) for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
    rels = (
        "Google/Chrome/Application/chrome.exe",
        "Microsoft/Edge/Application/msedge.exe",
        "Chromium/Application/chrome.exe",
        "BraveSoftware/Brave-Browser/Application/brave.exe",
    )
    return [str(Path(r) / rel) for r in roots if r for rel in rels]


def find_chrome() -> str | None:
    candidates = _windows_chrome_candidates() if platform.system() == "Windows" else CHROME_CANDIDATES
    for c in candidates:
        if Path(c).exists():
            return c
    for name in CHROME_BINARIES:
        hit = shutil.which(name)
        if hit:
            return hit
    return None


def to_pdf(md: str, title: str, dest: Path, meta_line: str = "", design: dict | None = None, logo_data_uri: str = "") -> Path:
    chrome = find_chrome()
    if not chrome:
        raise RuntimeError("No se encontró Chrome/Chromium para generar el PDF")
    with tempfile.TemporaryDirectory(prefix="orch-pdf-") as tmp:
        src = Path(tmp) / "doc.html"
        src.write_text(to_html_document(md, title, meta_line, design=design, logo_data_uri=logo_data_uri), encoding="utf-8")
        out = Path(tmp) / "out.pdf"
        cmd = [chrome, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--no-first-run",
               f"--user-data-dir={tmp}/profile", f"--print-to-pdf={out}", src.as_uri()]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        if not out.exists() or out.stat().st_size == 0:
            raise RuntimeError(f"Chrome no generó el PDF: {proc.stderr[-400:]}")
        shutil.copyfile(out, dest)
    return dest


# ---------------------------------------------------------------- DOCX
def _shade(paragraph, hex_fill: str) -> None:
    ppr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_fill)
    ppr.append(shd)


def _left_border(paragraph, hex_color: str) -> None:
    ppr = paragraph._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    left = OxmlElement("w:left")
    for k, v in {"w:val": "single", "w:sz": "18", "w:space": "8", "w:color": hex_color}.items():
        left.set(qn(k), v)
    bdr.append(left)
    ppr.append(bdr)


def _hyperlink(paragraph, url: str, text: str) -> None:
    part = paragraph.part
    r_id = part.relate_to(url, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", is_external=True)
    link = OxmlElement("w:hyperlink")
    link.set(qn("r:id"), r_id)
    run = OxmlElement("w:r")
    rpr = OxmlElement("w:rPr")
    color = OxmlElement("w:color")
    color.set(qn("w:val"), "5B5BD6")
    rpr.append(color)
    run.append(rpr)
    t = OxmlElement("w:t")
    t.text = text
    t.set(qn("xml:space"), "preserve")
    run.append(t)
    link.append(run)
    paragraph._p.append(link)


class _DocxBuilder(HTMLParser):
    """Recorre el HTML generado por python-markdown y lo vuelca a python-docx."""

    def __init__(self, doc: Document):
        super().__init__(convert_charrefs=True)
        self.doc = doc
        self.p = None
        self.fmt = {"b": 0, "i": 0, "code": 0}
        self.lists: list[str] = []
        self.pre = False
        self.quote: list[str] = []
        self.href = None
        self.link_text = ""
        self.table = None
        self.row = None
        self.cell = None
        self.cell_is_head = False
        self.ct_open = False

    # -- helpers
    def _new_par(self, style=None):
        if self.cell is not None:
            self.p = self.cell.paragraphs[-1] if not self.cell.paragraphs[-1].text else self.cell.add_paragraph()
            return self.p
        self.p = self.doc.add_paragraph(style=style)
        if self.quote:
            color = self.quote[-1]
            _left_border(self.p, color.lstrip("#"))
            _shade(self.p, "F7F8FA")
        return self.p

    def _run(self, text):
        if self.p is None:
            self._new_par()
        r = self.p.add_run(text)
        r.bold = bool(self.fmt["b"]) or self.cell_is_head
        r.italic = bool(self.fmt["i"])
        if self.fmt["code"] or self.pre:
            r.font.name = "Menlo"
            r.font.size = Pt(9)
        return r

    # -- parser
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.p = self.doc.add_heading(level=min(int(tag[1]), 4))
        elif tag == "p":
            if "ct" in (a.get("class") or ""):
                self._new_par()
                self.fmt["b"] += 1
                self.ct_open = True
            elif self.lists and self.p is not None and not self.p.text:
                pass  # <li><p> → reutiliza el párrafo del ítem
            else:
                self._new_par()
        elif tag in ("ul", "ol"):
            self.lists.append(tag)
        elif tag == "li":
            depth = min(len(self.lists), 3)
            kind = "List Number" if self.lists[-1] == "ol" else "List Bullet"
            style = kind if depth == 1 else f"{kind} {depth}"
            self._new_par(style)
        elif tag in ("strong", "b"):
            self.fmt["b"] += 1
        elif tag in ("em", "i"):
            self.fmt["i"] += 1
        elif tag == "code":
            self.fmt["code"] += 1
        elif tag == "pre":
            self.pre = True
            self._new_par()
            _shade(self.p, "F1F3F6")
        elif tag == "blockquote":
            style = a.get("style") or ""
            m = re.search(r"#([0-9A-Fa-f]{6})", style)
            self.quote.append(m.group(0) if m else "#8B93A1")
        elif tag == "a":
            self.href = a.get("href")
            self.link_text = ""
        elif tag == "hr":
            par = self.doc.add_paragraph()
            ppr = par._p.get_or_add_pPr()
            bdr = OxmlElement("w:pBdr")
            bottom = OxmlElement("w:bottom")
            for k, v in {"w:val": "single", "w:sz": "6", "w:space": "1", "w:color": "E3E6EB"}.items():
                bottom.set(qn(k), v)
            bdr.append(bottom)
            ppr.append(bdr)
            self.p = None
        elif tag == "table":
            self.table = self.doc.add_table(rows=0, cols=0)
            self.table.style = "Table Grid"
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.row.append({"head": tag == "th", "runs": []})
        elif tag == "br" and self.p is not None:
            self.p.add_run().add_break()
        elif tag == "img":
            self._run(f"[imagen: {a.get('alt') or a.get('src', '')}]")

    def handle_endtag(self, tag):
        if tag in ("strong", "b"):
            self.fmt["b"] = max(0, self.fmt["b"] - 1)
        elif tag in ("em", "i"):
            self.fmt["i"] = max(0, self.fmt["i"] - 1)
        elif tag == "code":
            self.fmt["code"] = max(0, self.fmt["code"] - 1)
        elif tag == "pre":
            self.pre = False
            self.p = None
        elif tag in ("ul", "ol"):
            if self.lists:
                self.lists.pop()
            self.p = None
        elif tag == "blockquote":
            if self.quote:
                self.quote.pop()
            self.p = None
        elif tag == "p":
            if self.ct_open:
                self.fmt["b"] = max(0, self.fmt["b"] - 1)
                self.ct_open = False
            if not self.lists:
                self.p = None
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6", "li"):
            self.p = None
        elif tag == "a":
            if self.href and self.p is not None and self.row is None and re.match(r"https?://", self.href):
                _hyperlink(self.p, self.href, self.link_text or self.href)
            elif self.link_text:
                self._emit(self.link_text)
            self.href = None
        elif tag == "tr" and self.row is not None:
            self._flush_row()
        elif tag == "table":
            self.table = None

    def _emit(self, text):
        if self.row is not None and self.row:
            self.row[-1]["runs"].append((text, bool(self.fmt["b"]) or self.row[-1]["head"], bool(self.fmt["code"])))
        else:
            self._run(text)

    def handle_data(self, data):
        if not self.pre:
            data = re.sub(r"\s+", " ", data)
            if not data.strip() and (self.p is None or self.row is not None):
                return
        if self.href is not None:
            self.link_text += data
            return
        if self.pre:
            lines = data.split("\n")
            for i, line in enumerate(lines):
                if i:
                    self.p.add_run().add_break()
                self._run(line)
            return
        self._emit(data)

    def _flush_row(self):
        cells = self.row
        self.row = None
        if not cells:
            return
        t = self.table
        while len(t.columns) < len(cells):
            t.add_column(Pt(60))
        r = t.add_row()
        for i, c in enumerate(cells):
            par = r.cells[i].paragraphs[0]
            for text, bold, code in c["runs"]:
                run = par.add_run(text.strip() if len(c["runs"]) == 1 else text)
                run.bold = bold
                if code:
                    run.font.name = "Menlo"
                    run.font.size = Pt(9)
            if c["head"]:
                _shade(par, "F1F3F6")


def to_docx(md: str, title: str, dest: Path, meta_line: str = "") -> Path:
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = "Calibri"
    st.font.size = Pt(10.5)
    for name, size in [("Heading 1", 20), ("Heading 2", 14), ("Heading 3", 12), ("Heading 4", 11)]:
        s = doc.styles[name]
        s.font.size = Pt(size)
        s.font.color.rgb = RGBColor(0x14, 0x17, 0x1C)
    doc.core_properties.title = title
    doc.core_properties.author = "Spec2Ship AI Assistant"
    if meta_line:
        p = doc.add_paragraph()
        r = p.add_run(meta_line)
        r.font.size = Pt(8)
        r.font.color.rgb = RGBColor(0x55, 0x5C, 0x68)
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    builder = _DocxBuilder(doc)
    builder.feed(to_html_body(md))
    builder.close()
    doc.save(dest)
    return dest
