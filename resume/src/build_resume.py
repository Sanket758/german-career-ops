#!/usr/bin/env python3
"""Resume Builder - ATS-first CV generator with a per-document page budget.

Features:
- Single-column document flow for ATS friendliness.
- Standard section headings and plain-text contact block.
- 1.5-2 A4 pages, chosen automatically from a font-size ladder.
- Every page is measured for fill; the build fails instead of shipping a thin page 2.
- Writes extracted text and page previews next to the PDFs for audit.

Content lives in data/resume.yaml. Layout lives here.
"""

from __future__ import annotations

import html
import os
import re
import shutil
import subprocess
from pathlib import Path

import yaml

ROOT = Path(os.environ.get("RESUME_BUILDER_ROOT", Path(__file__).resolve().parent.parent))
DATA_DIR = ROOT / "data"
PDFS_DIR = ROOT / "pdfs"
PREVIEWS_DIR = ROOT / "previews"
TESTS_DIR = ROOT / "tests" / "extracted"
TEMP_DIR = ROOT / ".render-tmp"

PAGE_HEIGHT_PT = 841.89
PAGE_WIDTH_PT = 595.28
TOP_MARGIN_MM = 12
BOTTOM_MARGIN_MM = 12
TOP_PT = TOP_MARGIN_MM * 72 / 25.4
BOTTOM_PT = BOTTOM_MARGIN_MM * 72 / 25.4

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
          "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


CSS = """
  @page {
    size: A4;
    margin: 12mm 15mm 12mm 15mm;
  }

  :root {
    --ink: #10161d;
    --text: #2d353e;
    --muted: #5f6a76;
    --hair: #d5dce4;
    --accent-soft: #e8f4f1;
  }

  *, *::before, *::after {
    box-sizing: border-box;
  }

  html {
    font-size: var(--fs);
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  body {
    margin: 0;
    font-family: 'Liberation Sans', 'Arimo', Arial, Helvetica, sans-serif;
    font-size: 1rem;
    line-height: 1.38;
    color: var(--text);
    font-feature-settings: 'kern' 1;
    -webkit-font-smoothing: antialiased;
  }

  a {
    color: inherit;
    text-decoration: none;
  }

  .nw {
    white-space: nowrap;
  }

  /* ---------------- HEADER ---------------- */

  .head {
    border-top: 3.2pt solid var(--accent);
    padding-top: 3.4mm;
  }

  .name {
    margin: 0;
    font-family: 'Liberation Sans', 'Arimo', Arial, Helvetica, sans-serif;
    font-size: 3.02rem;
    font-weight: 700;
    line-height: 1.01;
    letter-spacing: 0;
    color: var(--ink);
    white-space: nowrap;
  }

  .role {
    margin-top: 1.5mm;
    font-size: 1.12rem;
    font-weight: 700;
    line-height: 1.2;
    color: var(--accent);
  }

  .tagline {
    margin-top: 0.7mm;
    font-size: 0.92rem;
    line-height: 1.3;
    color: var(--muted);
  }

  .contact {
    margin-top: 2.6mm;
    padding-top: 1.7mm;
    border-top: 0.6pt solid var(--hair);
    font-size: 0.85rem;
    line-height: 1.42;
    color: #3b4550;
  }

  .contact .sep {
    color: #9aa4af;
    padding: 0 1.2mm;
  }

  .auth {
    margin-top: 1.1mm;
    font-size: 0.81rem;
    line-height: 1.35;
    color: var(--muted);
  }

  .auth strong {
    color: var(--ink);
    font-weight: 600;
  }

  /* ---------------- SECTIONS ---------------- */

  h2 {
    margin: 3.2mm 0 1.8mm;
    padding-bottom: 1mm;
    border-bottom: 0.8pt solid var(--hair);
    font-size: 0.84rem;
    font-weight: 700;
    letter-spacing: 0.055em;
    line-height: 1.2;
    color: var(--ink);
    text-transform: uppercase;
    break-after: avoid-page;
  }

  h2::before {
    content: '';
    display: inline-block;
    width: 2.1mm;
    height: 2.1mm;
    margin-right: 2mm;
    background: var(--accent);
    vertical-align: 0.15mm;
  }

  .summary {
    margin: 0;
    font-size: 1rem;
    line-height: 1.43;
    color: #2b333c;
  }

  .comp {
    margin-bottom: 0.7mm;
    font-size: 0.9rem;
    line-height: 1.32;
  }

  .comp:last-child {
    margin-bottom: 0;
  }

  .k {
    color: var(--ink);
    font-weight: 700;
  }

  /* ---------------- EXPERIENCE ---------------- */

  .job {
    margin-bottom: 2.9mm;
    break-inside: auto;
  }

  .job:last-child,
  .project:last-child,
  .edu:last-child {
    margin-bottom: 0;
  }

  .job-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 4mm;
    break-after: avoid-page;
  }

  .job-title {
    font-size: 1.07rem;
    font-weight: 700;
    line-height: 1.24;
    color: var(--ink);
  }

  .job-dates,
  .proj-date,
  .edu-dates {
    font-family: 'Liberation Mono', 'Courier New', monospace;
    font-size: 0.78rem;
    line-height: 1.3;
    color: var(--muted);
    white-space: nowrap;
  }

  .job-meta {
    margin-top: 0.45mm;
    font-size: 0.88rem;
    line-height: 1.3;
    color: #4b5560;
    break-after: avoid-page;
  }

  .company {
    color: var(--accent);
    font-weight: 600;
  }

  .scope {
    margin-top: 0.55mm;
    font-size: 0.85rem;
    line-height: 1.32;
    color: #6a7480;
    break-after: avoid-page;
  }

  ul.b {
    margin: 1.25mm 0 0;
    padding-left: 3.9mm;
    list-style: none;
  }

  ul.b li {
    margin-bottom: 0.72mm;
    font-size: 0.96rem;
    line-height: 1.37;
    break-inside: avoid-page;
  }

  ul.b li:last-child {
    margin-bottom: 0;
  }

  .bm {
    display: inline-block;
    width: 3.9mm;
    margin-left: -3.9mm;
    color: var(--accent);
  }

  /* ---------------- PROJECTS ---------------- */

  .project {
    margin-bottom: 2.6mm;
    break-inside: auto;
  }

  .proj-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 4mm;
    break-after: avoid-page;
  }

  .proj-name {
    font-size: 1.02rem;
    font-weight: 700;
    line-height: 1.25;
    color: var(--ink);
  }

  .proj-name a {
    color: var(--ink);
  }

  .proj-tags {
    margin-top: 0.35mm;
    font-family: 'Liberation Mono', 'Courier New', monospace;
    font-size: 0.73rem;
    line-height: 1.35;
    color: var(--muted);
    break-after: avoid-page;
  }

  .proj-tags .link {
    color: var(--accent);
  }

  .project ul.b {
    margin-top: 0.9mm;
  }

  /* ---------------- ADDITIONAL PROJECTS ---------------- */

  .add {
    margin-bottom: 0.85mm;
    font-size: 0.9rem;
    line-height: 1.34;
  }

  .add:last-child {
    margin-bottom: 0;
  }

  .add .n {
    font-weight: 700;
    color: var(--ink);
  }

  .add .t {
    font-family: 'Liberation Mono', 'Courier New', monospace;
    font-size: 0.72rem;
    color: #6a7480;
  }

  .learning {
    margin-bottom: 0.9mm;
    font-size: 0.86rem;
    line-height: 1.36;
    color: #3b4550;
  }

  /* ---------------- SKILLS ---------------- */

  .skill {
    margin-bottom: 0.6mm;
    font-size: 0.885rem;
    line-height: 1.36;
  }

  .skill:last-child {
    margin-bottom: 0;
  }

  /* ---------------- EDUCATION ---------------- */

  .edu {
    margin-bottom: 2.4mm;
    break-inside: avoid-page;
  }

  .edu-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 4mm;
  }

  .edu-degree {
    font-size: 1rem;
    font-weight: 700;
    line-height: 1.25;
    color: var(--ink);
  }

  .edu-inst {
    margin-top: 0.45mm;
    font-size: 0.87rem;
    line-height: 1.35;
    color: #4b5560;
  }

  .edu-inst .where {
    color: #6a7480;
  }

  .edu-note {
    margin-top: 0.65mm;
    font-size: 0.845rem;
    line-height: 1.35;
    color: #3b4550;
  }

  .lang {
    font-size: 0.92rem;
    line-height: 1.4;
  }
"""

FIT_NOTE = "v3: single column, ATS-first, 1.5-2 A4 pages"


def sanitize(text) -> str:
    return str(text).replace("\u2014", "-").replace("\u2013", "-")


def esc(text) -> str:
    return html.escape(sanitize(text), quote=False)


def attr(text) -> str:
    return html.escape(sanitize(text), quote=True)


NOWRAP_RE = re.compile(
    r"(?<![\w])([A-Za-z0-9][A-Za-z0-9.+]*?(?:-[A-Za-z0-9.+]+)+)(?![\w])"
)


def rich(text) -> str:
    return NOWRAP_RE.sub(
        lambda m: f'<span class="nw">{m.group(1)}</span>', esc(text)
    )


def fmt_date(value) -> str:
    raw = sanitize(value).strip()
    match = re.match(r"^(\d{4})-(\d{2})$", raw)
    if match:
        return f"{MONTHS[int(match.group(2)) - 1]} {match.group(1)}"
    return raw


def link_html(label, url) -> str:
    label = sanitize(label)
    url = sanitize(url).strip()
    if url.startswith("http"):
        return f'<a href="{attr(url)}">{rich(label)}</a>'
    return rich(label)


def render_header(cv: dict) -> str:
    links = []
    for item in cv.get("links", []):
        links.append(link_html(item["label"], item["url"]))
    link_line = '<span class="sep"> | </span>'.join(links)
    return f"""
  <header class="head">
    <h1 class="name">{esc(cv['name'])}</h1>
    <div class="role">{esc(cv['role'])}</div>
    <div class="tagline">{rich(cv['tagline'])}</div>
    <div class="contact">
      <div>{esc(cv['location'])}<span class="sep"> | </span>{esc(cv['relocation'])}<span class="sep"> | </span>{esc(cv['availability'])}</div>
      <div><a href="tel:{attr(str(cv['phone']).replace(' ', ''))}">{esc(cv['phone'])}</a><span class="sep"> | </span><a href="mailto:{attr(cv['email'])}">{esc(cv['email'])}</a></div>
      <div>{link_line}</div>
    </div>
    <div class="auth"><strong>Work authorization:</strong> {esc(cv['authorization'])}</div>
  </header>
"""


def render_summary(paragraphs: list[str]) -> str:
    body = " ".join(rich(p) for p in paragraphs)
    return f"""
  <section>
    <h2>Profile Summary</h2>
    <p class="summary">{body}</p>
  </section>
"""


def render_competencies(items: list[dict]) -> str:
    rows = "".join(
        f'<div class="comp"><span class="k">{esc(item["label"])}:</span> {rich(item["details"])}</div>'
        for item in items
    )
    return f"""
  <section>
    <h2>Core Competencies</h2>
    {rows}
  </section>
"""


def render_experience(entries: list[dict]) -> str:
    jobs = []
    for job in entries:
        bullets = "".join(
            f'<li><span class="bm">•</span>{rich(h)}</li>'
            for h in job.get("highlights", [])
        )
        scope = (
            f'<div class="scope">{rich(job["scope"])}</div>' if job.get("scope") else ""
        )
        jobs.append(f"""
    <div class="job">
      <div class="job-head">
        <div class="job-title">{rich(job['position'])}</div>
        <div class="job-dates">{fmt_date(job['start'])} - {fmt_date(job['end'])}</div>
      </div>
      <div class="job-meta"><span class="company">{rich(job['company'])}</span> | {esc(job['location'])}</div>
      {scope}
      <ul class="b">{bullets}</ul>
    </div>""")
    return f"""
  <section>
    <h2>Professional Experience</h2>
    {''.join(jobs)}
  </section>
"""


def render_projects(projects: list[dict]) -> str:
    cards = []
    for project in projects:
        tags = rich(project.get("tags", ""))
        link = sanitize(project.get("link", "")).strip()
        link_text = ""
        if link.startswith("http"):
            shown = link.replace("https://", "").replace("http://", "").rstrip("/")
            link_text = f'<span class="sep"> | </span><span class="link">{esc(shown)}</span>'
        bullets = "".join(
            f'<li><span class="bm">•</span>{rich(h)}</li>'
            for h in project.get("highlights", [])
        )
        cards.append(f"""
    <div class="project">
      <div class="proj-head">
        <div class="proj-name">{link_html(project['name'], link)}</div>
        <div class="proj-date">{esc(project.get('date', ''))}</div>
      </div>
      <div class="proj-tags">{tags}{link_text}</div>
      <ul class="b">{bullets}</ul>
    </div>""")
    return f"""
  <section>
    <h2>Projects</h2>
    {''.join(cards)}
  </section>
"""


def render_additional(projects: list[dict]) -> str:
    rows = []
    for project in projects:
        tag_value = sanitize(project.get("tags", "")).strip()
        tags = f' <span class="t">({esc(tag_value)})</span>' if tag_value else ""
        rows.append(
            f'<div class="add"><span class="n">{esc(project["name"])}</span> - '
            f'{rich(project["note"])}{tags}</div>'
        )
    return f"""
  <section>
    <h2>Additional Projects</h2>
    {''.join(rows)}
  </section>
"""


def render_demos(items: list[dict]) -> str:
    rows = []
    for project in items:
        tags = f' <span class="t">({esc(project.get("tags", ""))})</span>'
        rows.append(
            f'<div class="add"><span class="n">{esc(project["name"])}</span> - '
            f'{rich(project["note"])}{tags}</div>'
        )
    return f"""
  <section>
    <h2>Demos and Web</h2>
    {''.join(rows)}
  </section>
"""


def render_learning(paragraphs: list[str]) -> str:
    body = "".join(f'<div class="learning">{rich(p)}</div>' for p in paragraphs)
    return f"""
  <section>
    <h2>Learning and Experimental</h2>
    {body}
  </section>
"""


def render_skills(items: list[dict]) -> str:
    rows = "".join(
        f'<div class="skill"><span class="k">{esc(item["label"])}:</span> {rich(item["details"])}</div>'
        for item in items
    )
    return f"""
  <section>
    <h2>Technical Skills</h2>
    {rows}
  </section>
"""


def render_education(entries: list[dict]) -> str:
    rows = []
    for edu in entries:
        inst = rich(edu["institution"])
        where = (
            f' <span class="where">| {rich(edu["where"])}</span>'
            if edu.get("where")
            else ""
        )
        notes = "".join(
            f'<div class="edu-note">{rich(note)}</div>' for note in edu.get("details", [])
        )
        rows.append(f"""
    <div class="edu">
      <div class="edu-head">
        <div class="edu-degree">{esc(edu['degree'])} in {esc(edu['area'])}</div>
        <div class="edu-dates">{esc(edu['years'])}</div>
      </div>
      <div class="edu-inst">{inst}{where}</div>
      {notes}
    </div>""")
    return f"""
  <section>
    <h2>Education</h2>
    {''.join(rows)}
  </section>
"""


def render_languages(items: list[dict]) -> str:
    parts = [
        f'<span class="k">{esc(item["label"])}:</span> {rich(item["details"])}'
        for item in items
    ]
    return f"""
  <section>
    <h2>Languages</h2>
    <div class="lang">{'<span class="sep"> | </span>'.join(parts)}</div>
  </section>
"""


def render_html(doc: dict, accent: str, size: float) -> str:
    cv = doc["cv"]
    sections = [
        render_summary(cv.get("summary", [])),
        render_competencies(cv.get("competencies", [])),
        render_experience(cv.get("experience", [])),
        render_projects(cv.get("projects", [])),
    ]
    if cv.get("additional_projects"):
        sections.append(render_additional(cv["additional_projects"]))
    if cv.get("demos"):
        sections.append(render_demos(cv["demos"]))
    sections.extend(
        [
            render_skills(cv.get("skills", [])),
            render_education(cv.get("education", [])),
            render_languages(cv.get("languages", [])),
        ]
    )
    if cv.get("learning"):
        sections.append(render_learning(cv["learning"]))
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>{esc(cv['name'])} - {esc(cv['role'])}</title>
<style>
:root {{ --accent: {accent}; --fs: {size}pt; }}
{CSS}
</style>
</head>
<body>
{render_header(cv)}
<main>
{''.join(sections)}
</main>
<!-- {FIT_NOTE} -->
</body>
</html>
"""


def print_pdf(html_path: Path, pdf_path: Path) -> None:
  chrome = os.environ.get("CHROME_BIN")
  if not chrome:
    for candidate in ("google-chrome", "google-chrome-stable", "/opt/google/chrome/chrome", "chromium", "chromium-browser"):
      if shutil.which(candidate):
        chrome = candidate
        break
  if not chrome:
    raise RuntimeError("No Chromium-compatible browser found. Set CHROME_BIN or install Chrome/Chromium.")
    cmd = [
    chrome,
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        "--run-all-compositor-stages-before-draw",
        "--virtual-time-budget=4000",
        f"--print-to-pdf={pdf_path}",
        html_path.as_uri(),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def measure(pdf_path: Path) -> tuple[int, float, float]:
    info = subprocess.run(
        ["pdfinfo", str(pdf_path)], capture_output=True, text=True, check=True
    ).stdout
    pages = int(re.search(r"^Pages:\s+(\d+)", info, re.M).group(1))
    width = float(re.search(r"^Page size:\s+([\d.]+)", info, re.M).group(1))
    if abs(width - PAGE_WIDTH_PT) > 2:
        raise ValueError(f"{pdf_path.name}: page width {width}, expected A4")

    bbox = subprocess.run(
        ["pdftotext", "-bbox-layout", str(pdf_path), "-"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    chunks = [c for c in re.split(r"<page ", bbox)[1:] if "<word" in c]
    if chunks:
        pages = len(chunks)
    last = chunks[-1] if chunks else ""
    ys = [float(value) for value in re.findall(r'yMax="([\d.]+)"', last)]
    ymax = max(ys) if ys else TOP_PT
    fill = (ymax - TOP_PT) / (PAGE_HEIGHT_PT - TOP_PT - BOTTOM_PT)
    return pages, fill, ymax


def build_document(cfg: dict, size: float) -> tuple[Path, Path, int, float]:
    source = DATA_DIR / cfg["file"]
    doc = yaml.safe_load(source.read_text(encoding="utf-8"))
    TEMP_DIR.mkdir(parents=True, exist_ok=True)
    PDFS_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEWS_DIR.mkdir(parents=True, exist_ok=True)
    TESTS_DIR.mkdir(parents=True, exist_ok=True)

    html_content = render_html(doc, cfg["accent"], size)
    temp_html = TEMP_DIR / f"{cfg['id']}.html"
    temp_html.write_text(html_content, encoding="utf-8")
    temp_pdf = TEMP_DIR / f"{cfg['id']}.pdf"
    print_pdf(temp_html, temp_pdf)
    pages, fill, _ = measure(temp_pdf)
    return temp_pdf, temp_html, pages, fill


def choose_layout(cfg: dict) -> tuple[Path, int, float, float]:
    ladder = [float(value) for value in cfg["font_ladder"]]
    failures = []
    max_pages = cfg.get("max_pages")
    for size in ladder:
        temp_pdf, _, pages, fill = build_document(cfg, size)
        print(f"  {cfg['id']}: {size:.1f} pt -> {pages} pages, last page {fill:.0%}")
        if max_pages is not None and pages > max_pages:
            failures.append(f"{size:.1f} pt -> {pages} pages")
            continue
        if pages < cfg["min_pages"]:
            failures.append(f"{size:.1f} pt -> only {pages} page")
            continue
        if fill < cfg["min_last_page_fill"]:
            raise SystemExit(
                f"{cfg['id']}: content fills only {fill:.0%} of page {pages} at "
                f"{size:.1f} pt. Add content instead of stretching type."
            )
        return temp_pdf, pages, fill, size
    raise SystemExit(
        f"{cfg['id']}: no size in the ladder produced at least {cfg['min_pages']}"
        f" pages{'' if max_pages is None else f' and at most {max_pages}'}. "
        f"Tried: {', '.join(failures)}"
    )


def finalize(cfg: dict, temp_pdf: Path, pages: int, fill: float, size: float) -> None:
    final_pdf = PDFS_DIR / cfg["output"]
    shutil.copyfile(temp_pdf, final_pdf)

    text_raw = subprocess.run(
        ["pdftotext", "-raw", str(final_pdf), "-"],
        capture_output=True, text=True, check=True,
    ).stdout
    (TESTS_DIR / f"{cfg['id']}.txt").write_text(text_raw, encoding="utf-8")

    text_layout = subprocess.run(
        ["pdftotext", "-layout", str(final_pdf), "-"],
        capture_output=True, text=True, check=True,
    ).stdout
    (TESTS_DIR / f"{cfg['id']}_layout.txt").write_text(text_layout, encoding="utf-8")

    prefix = PREVIEWS_DIR / cfg["id"]
    for old in PREVIEWS_DIR.glob(f"{cfg['id']}-*.png"):
        old.unlink()
    subprocess.run(
        ["pdftoppm", "-png", "-r", "140", str(final_pdf), str(prefix)],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    print(f"  saved {final_pdf.name} ({pages} pages, {size:.1f} pt, {fill:.0%} fill)")


def build_overview(outputs: list[tuple[str, str]]) -> None:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return

    pages = []
    for doc_id, title in outputs:
        first = PREVIEWS_DIR / f"{doc_id}-1.png"
        if first.exists():
            pages.append((title, Image.open(first).convert("RGB")))
    if not pages:
        return

    target_height = 1500
    resized = []
    for title, image in pages:
        ratio = target_height / image.height
        resized.append((title, image.resize((int(image.width * ratio), target_height))))
    gutter = 40
    width = sum(image.width for _, image in resized) + gutter * (len(resized) - 1)
    sheet = Image.new("RGB", (width, target_height + 70), "white")
    draw = ImageDraw.Draw(sheet)
    x = 0
    for title, image in resized:
        sheet.paste(image, (x, 70))
        draw.text((x + 8, 24), title, fill="black")
        x += image.width + gutter
    sheet.save(PREVIEWS_DIR / "overview.png")


def main() -> None:
    manifest = yaml.safe_load((DATA_DIR / "manifest.yaml").read_text(encoding="utf-8"))
    defaults = manifest["defaults"]
    print("Building Resume...")
    outputs = []
    for cfg in manifest["documents"]:
        merged = {**defaults, **cfg}
        print(f"\n[{merged['id']}] {merged['output']}")
        temp_pdf, pages, fill, size = choose_layout(merged)
        finalize(merged, temp_pdf, pages, fill, size)
        outputs.append((merged["id"], merged["output"]))
    build_overview(outputs)
    print(f"\nAll documents built into {PDFS_DIR}")


if __name__ == "__main__":
    main()
