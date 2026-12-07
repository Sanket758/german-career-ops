#!/usr/bin/env python3
"""Verify the Resume PDFs.

Checks:
- two A4 pages, page 2 at least half full
- name is the first extracted line
- standard headings extract as words
- all YAML experience and project bullets survive extraction
- one relocation phrase, one work-authorization token
- no em or en dashes
- all text inside the printable column
- no large blank band inside a page (visual gap detector)
- Configurable German CV profile, summary, competency, and bullet rules

Run from the repository resume package:
    python3 src/verify_resume.py
"""

from __future__ import annotations

import re
import os
import subprocess
import sys
import unicodedata
from pathlib import Path

import yaml

ROOT = Path(os.environ.get("RESUME_BUILDER_ROOT", Path(__file__).resolve().parent.parent))
PACKAGE_ROOT = Path(__file__).resolve().parent.parent
RULES_DIR = PACKAGE_ROOT / "cv_rules"
sys.path.insert(0, str(RULES_DIR))

from check_cv import check_text, load_rules  # noqa: E402

PDFS = ROOT / "pdfs"
DATA = ROOT / "data"
PREVIEWS = ROOT / "previews"
TOP_PT = 12 * 72 / 25.4
BOTTOM_PT = 12 * 72 / 25.4
PAGE_HEIGHT_PT = 841.89
LEFT_PT = 15 * 72 / 25.4
RIGHT_PT = 595.28 - LEFT_PT

HEADINGS = [
    "PROFILE SUMMARY",
    "CORE COMPETENCIES",
    "PROFESSIONAL EXPERIENCE",
    "PROJECTS",
    "TECHNICAL SKILLS",
    "EDUCATION",
    "LANGUAGES",
]


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text))
    text = text.replace("\u2019", "'").replace("\u2018", "'")
    text = text.replace("\u201c", '"').replace("\u201d", '"')
    return re.sub(r"\s+", " ", text).strip()


def run(*args: str) -> str:
    return subprocess.run(args, capture_output=True, text=True, check=True).stdout


def page_text_boxes(pdf: Path) -> list[dict]:
    bbox = run("pdftotext", "-bbox-layout", str(pdf), "-")
    pages = []
    for chunk in re.split(r"<page ", bbox)[1:]:
        words = [
            (float(x0), float(y0), float(x1), float(y1), word)
            for x0, y0, x1, y1, word in re.findall(
                r'<word xMin="([\d.]+)" yMin="([\d.]+)" '
                r'xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>',
                chunk,
            )
        ]
        if words:
            pages.append(
                {
                    "words": words,
                    "xmin": min(w[0] for w in words),
                    "xmax": max(w[2] for w in words),
                    "ymin": min(w[1] for w in words),
                    "ymax": max(w[3] for w in words),
                }
            )
    return pages


def fill(page: dict) -> float:
    return (page["ymax"] - TOP_PT) / (PAGE_HEIGHT_PT - TOP_PT - BOTTOM_PT)


def inventory_repos() -> list[str]:
    """Repository names from the user's project inventory."""
    default_path = PACKAGE_ROOT.parent / "data" / "github-project-inventory.md"
    if not default_path.exists() and (PACKAGE_ROOT.parent.parent / "data" / "github-project-inventory.md").exists():
        default_path = PACKAGE_ROOT.parent.parent / "data" / "github-project-inventory.md"
    path = Path(os.environ.get("GITHUB_PROJECT_INVENTORY", default_path))
    if not path.exists():
        return []
    content = path.read_text(encoding="utf-8")
    if "### " in content:
        # Standard format produced by scripts/create-github-inventory.mjs
        return re.findall(r"^###\s+([^\n\r]+)", content, re.M)
    if "# 20. Repository Inventory" in content:
        section = content.split("# 20. Repository Inventory")[1].split("\n---")[0]
        return re.findall(r"^- `([^`]+)`", section, re.M)
    return []


def repo_key(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def check_pdf(cfg: dict, yaml_doc: dict, rules: dict) -> list[str]:
    failures: list[str] = []
    pdf = PDFS / cfg["output"]
    if not pdf.exists():
        return [f"missing {pdf}"]

    info = run("pdfinfo", str(pdf))
    pages_count = int(re.search(r"^Pages:\s+(\d+)", info, re.M).group(1))
    size = re.search(r"^Page size:\s+(.*)$", info, re.M).group(1)
    max_pages = cfg.get("max_pages")
    if pages_count < cfg["min_pages"] or (
        max_pages is not None and pages_count > max_pages
    ):
        budget = f"at least {cfg['min_pages']}" if max_pages is None else (
            f"{cfg['min_pages']}-{max_pages}"
        )
        failures.append(f"{pages_count} pages, expected {budget}")
    if "594.96 x 841.92" not in size:
        failures.append(f"page size {size}, expected A4")

    font_table = run("pdffonts", str(pdf))
    if "Type 3" in font_table:
        failures.append("Type 3 font present; use a system font for CID TrueType embedding")
    for font_line in font_table.splitlines()[2:]:
        parts = font_line.split()
        if len(parts) >= 7 and parts[-3] != "yes":
            failures.append(f"font missing ToUnicode map: {parts[0]}")

    raw = run("pdftotext", "-raw", str(pdf), "-")
    flat = normalize(raw)
    lines = [line.strip() for line in raw.splitlines() if line.strip()]

    expected_name = cv.get("name") or rules.get("ats", {}).get("name")
    if not lines or (expected_name and normalize(lines[0]) != normalize(expected_name)):
        failures.append(f"first line {lines[0]!r}, expected candidate name {expected_name!r}")

    for heading in HEADINGS:
        if heading not in raw.upper():
            failures.append(f"missing heading {heading}")
    if cv.get("demos") and "DEMOS AND WEB" not in raw.upper():
        failures.append("missing heading DEMOS AND WEB")
    if cv.get("learning") and "LEARNING AND EXPERIMENTAL" not in raw.upper():
        failures.append("missing heading LEARNING AND EXPERIMENTAL")

    if "\u2014" in raw or "\u2013" in raw:
        failures.append("em or en dash in PDF text")

    relocation = cv.get("relocation") or rules.get("german", {}).get("relocation_phrase")
    if relocation and flat.count(normalize(relocation)) != 1:
        failures.append(f"relocation phrase appears {flat.count(normalize(relocation))} times")
    auth_token = rules.get("german", {}).get("authorization_token")
    if auth_token and flat.count(auth_token) > 1:
        failures.append("work authorization appears more than once")

    if cv.get("email") and normalize(cv["email"]) not in flat:
        failures.append(f"email missing from contact: {cv['email']}")
    if cv.get("phone") and str(cv["phone"]).replace(" ", "") not in flat.replace(" ", ""):
        failures.append(f"phone missing from contact: {cv['phone']}")

    for item in cv.get("links", []):
        link_label = item.get("label", "")
        if link_label and normalize(link_label) not in flat:
            failures.append(f"link missing from contact: {link_label}")

    for job in cv.get("experience", []):
        for bullet in job.get("highlights", []):
            if normalize(bullet) not in flat:
                failures.append(f"missing experience bullet: {normalize(bullet)[:55]}")
    for project in cv.get("projects", []):
        for bullet in project.get("highlights", []):
            if normalize(bullet) not in flat:
                failures.append(f"missing project bullet: {normalize(bullet)[:55]}")
    for group in cv.get("additional_projects", []):
        if normalize(group["name"]) not in flat:
            failures.append(f"missing additional project: {group['name']}")
    for demo in cv.get("demos", []):
        if normalize(demo["name"]) not in flat:
            failures.append(f"missing demo: {demo['name']}")

    if cfg.get("require_inventory"):
        repos = inventory_repos()
        if not repos:
            failures.append("inventory repository list not found")
        flat_key = repo_key(raw)
        for repo in repos:
            name = repo.split("/")[-1]
            if repo_key(name) not in flat_key:
                failures.append(f"inventory repository missing: {name}")
        if repos:
            print(f"  inventory coverage: {len(repos)} repositories")

    boxes = page_text_boxes(pdf)
    if len(boxes) != pages_count:
        failures.append(f"only {len(boxes)} of {pages_count} pages contain text")
    else:
        for index, page in enumerate(boxes, start=1):
            if page["xmin"] < LEFT_PT - 3:
                failures.append(f"page {index}: text starts at {page['xmin']:.1f}pt, left of margin")
            if page["xmax"] > RIGHT_PT + 3:
                failures.append(f"page {index}: text ends at {page['xmax']:.1f}pt, right of margin")
            if index == 1 and fill(page) < 0.8:
                failures.append(f"page 1 only {fill(page):.0%} full")
        last_fill = fill(boxes[-1])
        if cfg["min_last_page_fill"] > 0 and last_fill < cfg["min_last_page_fill"]:
            failures.append(
                f"last page {pages_count} only {last_fill:.0%} full"
            )
        print(
            f"  pages: {pages_count} A4, page 1 {fill(boxes[0]):.0%}, "
            f"last page {last_fill:.0%}, text x {boxes[0]['xmin']:.1f}-{boxes[0]['xmax']:.1f} pt"
        )

    result = check_text(
        raw,
        cfg["profile"],
        rules=rules,
        evidence_path=DATA / "metrics_evidence.yaml",
    )
    for rule, message in result.failures:
        failures.append(f"{rule}: {message}")
    print(
        f"  German CV rules: {len(result.failures)} failures, {len(result.warnings)} warnings"
    )
    for rule, message in result.warnings:
        print(f"    ! {rule}: {message}")
    return failures


def visual_gaps(cfg: dict) -> list[str]:
    """Detect a blank vertical band inside a page using the rendered previews."""
    try:
        from PIL import Image
    except ImportError:
        return []
    doc_id = cfg["id"]
    warnings = []
    page_paths = sorted(
        PREVIEWS.glob(f"{doc_id}-*.png"),
        key=lambda p: int(p.stem.rsplit("-", 1)[-1]),
    )
    for path in page_paths:
        index = int(path.stem.rsplit("-", 1)[-1])
        image = Image.open(path).convert("L")
        width, height = image.size
        # Ignore the outer 12 mm margins and the preview edges.
        top = int(height * 0.04)
        bottom = int(height * 0.96)
        band = max(8, int(height * 0.012))  # about 3.5 mm at 140 dpi
        blank_run = 0
        longest = 0
        longest_end = 0
        for y in range(top, bottom, band):
            crop = image.crop((0, y, width, min(y + band, bottom)))
            pixels = crop.getdata()
            ink = sum(1 for value in pixels if value < 200)
            ratio = ink / max(1, len(pixels))
            if ratio < 0.0008:
                blank_run += band
                if blank_run > longest:
                    longest = blank_run
                    longest_end = y + band
            else:
                blank_run = 0
        # Whitespace that runs to the bottom of the content area is the normal
        # page-break tail, not a mid-page gap.
        if longest_end >= bottom - band * 2:
            longest = 0
        longest_mm = longest / 140 * 25.4
        if longest_mm > 14:
            warnings.append(
                f"{doc_id} page {index}: {longest_mm:.0f} mm blank band"
            )
    return warnings


def main() -> int:
    manifest = yaml.safe_load((DATA / "manifest.yaml").read_text(encoding="utf-8"))
    rules = load_rules()
    all_failures: list[str] = []
    all_warnings: list[str] = []
    for cfg in manifest["documents"]:
        merged = {**manifest["defaults"], **cfg}
        doc = yaml.safe_load((DATA / merged["file"]).read_text(encoding="utf-8"))
        print(f"\n[{merged['id']}]")
        failures = check_pdf(merged, doc, rules)
        all_failures.extend(failures)
        all_warnings.extend(visual_gaps(merged))
        for failure in failures:
            print(f"  x {failure}")

    if all_warnings:
        print("\nVisual warnings:")
        for warning in all_warnings:
            print(f"  ! {warning}")

    if all_failures:
        print(f"\nFAIL: {len(all_failures)} issue(s)")
        return 1
    count = len(manifest["documents"])
    print(
        f"\nPASS: {count} CVs verified (ATS, page budget, fill, facts, "
        "bullets, fonts, no dashes)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
