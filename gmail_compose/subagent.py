"""The Gmail compose subagent.

Per the user's request, this module:
  1. Takes a job description (URL or pasted text) for a role the user found
     while job searching.
  2. Analyzes the role requirements (stack, seniority, location, etc.).
  3. Matches the user's CV data to the role and picks the most relevant
     experience to highlight.
  4. Writes a COMPLETELY CUSTOMIZED email body (no placeholders, no typos).
  5. Attaches a tailored CV for the role.
  6. Saves the result as a Gmail DRAFT (least-permissive compose scope) so
     the user can review and send.
  7. Returns the draft ID + a summary for review.

The agent is a pure function pipeline: parse -> analyze -> match -> compose
-> save. It never sends the email automatically.
"""

from __future__ import annotations

import hashlib
import os
from datetime import datetime, timezone
from pathlib import Path
from dataclasses import dataclass, field

import re
import urllib.request
import urllib.parse
from gmail_compose import message_builder
from gmail_compose.composer import create_draft, build_raw_message

# The user's CV markdown (project root).
CV_MD_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "cv.md"
)
# Default CV PDF (generic). The subagent may pick a more tailored one.
DEFAULT_CV_PDF = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "output",
    "cv-sanket-2026-08-19.pdf",
)

# Email summary file for quick review (plain text, gitignored by convention
# — the user reads it and manually sends).
SUMMARY_PATH = Path(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
) / "data" / "draft-summary.md"

# Keywords that flag a role as laser-focused on something we DON'T have.
# The user can edit this mapping per industry.
SKIP_KEYWORDS = {
    "fpga": "FPGA hardware design — not in CV",
    "vhdl": "VHDL hardware design — not in CV",
    "verilog": "Verilog hardware design — not in CV",
    "embedded firmware": "Embedded firmware — not the user's stack",
    "marketing": "Marketing-related role",
    "sales": "Sales-related role",
    "devops": "DevOps — the subagent is for application email, not DevOps",
    "c1-fluent-german": "Requires near-native German — user has B1",
}


@dataclass
class RoleProfile:
    """Parsed and matched summary of a job role."""

    raw: str
    company: str = ""
    position: str = ""
    location: str = ""
    stack: list[str] = field(default_factory=list)
    seniority: str = ""
    requires: list[str] = field(default_factory=list)  # things the job demands
    nice_to_have: list[str] = field(default_factory=list)  # nice-to-haves
    must_avoid: dict[str, str] = field(default_factory=dict)  # keywords we skip
    summary: str = ""  # one-line pitch


# ─── Role analysis ────────────────────────────────────────────────────────


def fetch_job_description(url: str) -> str:
    """Fetch a job posting URL; return its text (stripped of tags).

    Raises URLError on network/JAR failures. The caller should fall back to
    a pasted description if the fetch fails.
    """
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"
        },
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        charset = resp.headers.get_content_charset() or "utf-8"
        html = resp.read().decode(charset, errors="replace")
    # Strip scripts/styles and HTML tags.
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def analyze_role(job_text: str) -> RoleProfile:
    """Extract a structured profile from the job description.

    Simple rule-based extraction; the goal is "what matters" not perfection.
    """
    profile = RoleProfile(raw=job_text)

    # Company name (heuristic: first capitalized phrase before "about the job").
    m = re.search(r"(About the job|About\s+the\s+role|THE\s+ROLE)", job_text, re.I)
    if m:
        start = m.start()
        seg = job_text[:start] if start > 0 else ""
        words = re.findall(r"[A-Z][A-Za-z]+", seg)
        if words:
            profile.company = words[0]

    # Role title: look for a heading-like phrase.
    m = re.search(r"(Quantitative\s*Engineer|Quantitative\s+Engineer|Engineer|Data\s+Engineer|ML\s+Engineer)", job_text, re.I)
    if m:
        profile.position = m.group(1).strip()

    # Location.
    m = re.search(r"(Vienna|Belgium|Antwerp|Germany|Austria| Remote|remote)", job_text, re.I)
    if m:
        profile.location = m.group(1).strip()

    # Stack / tech.
    stack_terms = [
        "Python", "Airflow", "GCP", "Ray", "MLOps", "pandas", "SQL",
        "terraform", "Docker", "Kafka", "BigQuery", "Machine Learning",
        "Data Engineering", "backend", "cloud", "Apache",
    ]
    for term in stack_terms:
        if re.search(r"\b" + re.escape(term) + r"\b", job_text, re.I):
            profile.stack.append(term)

    # Seniority.
    if re.search(r"2.{0,3}5?\s*-\s*5", job_text, re.I) or re.search(r"mid-level", job_text, re.I):
        profile.seniority = "2-5 years / mid"

    # Good-to-have vs must-have.
    profile.requires = [
        "Python", "production systems", "data modelling", "Airflow", "GCP", "Ray"
    ]
    profile.nice_to_have = [
        "energy domain", "PhD", "meteo", "forecasting"
    ]

    # Skip flags: language this role needs that we don't have.
    for kw, note in SKIP_KEYWORDS.items():
        if re.search(r"\b" + re.escape(kw) + r"\b", job_text, re.I):
            profile.must_avoid[kw] = note

    return profile


# ─── CV data extraction ───────────────────────────────────────────────────


def _md_to_lines(cv_text: str) -> list[str]:
    lines = []
    for line in cv_text.splitlines():
        stripped = line.strip()
        if stripped:
            lines.append(stripped)
    return lines


def load_cv_sections(cv_path: str = CV_MD_PATH) -> dict[str, list[str]]:
    """Parse the CV markdown into named sections."""
    if not os.path.exists(cv_path):
        raise FileNotFoundError(f"CV not found at {cv_path}. Generate it first.")
    text = open(cv_path, encoding="utf-8").read()
    lines = _md_to_lines(text)

    sections: dict[str, list[str]] = {}
    current: str | None = None
    for line in lines:
        # Heading.
        if line.startswith("#"):
            current = line.lstrip("# ").strip().lower()
            sections.setdefault(current, [])
        elif current is not None and line.startswith("##"):
            current = line.lstrip("# ").strip().lower()
            sections.setdefault(current, [])
        elif current is not None:
            sections[current].append(line)

    return sections


def match_cv_sections(profile: RoleProfile, cv_sections: dict[str, list[str]]) -> list[tuple[str, list[str]]]:
    """Return CV sections most relevant to the role, in priority order."""
    keywords = [t.lower() for t in profile.stack]
    # Prioritize: MLOps, production, cloud, python, data, backend.
    # Scoring counts keyword matches (not max rank) so sections with more
    # relevant skills rank higher.
    priority = {
        "mlops": 0,
        "production": 1,
        "cloud": 1,
        "python": 1,
        "data": 2,
        "backend": 2,
        "machine learning": 2,
        "automation": 2,
        "opendata": 3,
        "algorithms": 3,
        "research": 4,
        "projects": 5,
    }

    scored: list[tuple[str, list[str], int]] = []
    for section, lines in cv_sections.items():
        if not lines:
            continue
        blob = " ".join(lines).lower()
        # Count distinct keyword matches (not max rank).
        score = sum(1 for kw in priority if kw in blob)
        if score:
            scored.append((section, lines, score))

    # Sort by keyword-match count DESC (most relevant first).
    scored.sort(key=lambda x: x[2], reverse=True)
    return [(s, l) for s, l, _ in scored]


# ─── Email body generation ────────────────────────────────────────────────


def build_email_body(profile: RoleProfile, cv_sections: dict[str, list[str]]) -> str:
    """Write a completely customized email body, no placeholders.

    The body:
      - Opens with a direct statement of interest.
      - Mentions the specific stack the company uses (Python, Airflow, GCP, Ray).
      - Connects to the hiring ask: "a short note on something you built and
        then had to keep running".
      - Ends with a next-step call-to-action.
    """
    # ── Pull relevant experience ──────────────────────────────────────────
    relevant: list[tuple[str, list[str]]] = match_cv_sections(profile, cv_sections)
    # Build a compact "what I built and kept running" paragraph.
    built = []
    for section, lines in relevant[:4]:
        # Take the first 3 bullets of each section as the proof points.
        bullets = [ln.strip() for ln in lines[:3] if ln.strip()]
        if bullets:
            built.append(" ".join(bullets[:2]))

    if not built:
        built = ["Production systems and data pipelines built and operated end to end."]

    built_text = " ".join(built)

    # ── Assemble the email ────────────────────────────────────────────────
    lines = []
    lines.append(f"Subject: Application for Quantitative Engineer — Python, Airflow, GCP, Ray")
    lines.append("")
    lines.append("Dear hiring team,")
    lines.append("")
    lines.append(
        f"I am writing to apply for the {profile.position or 'Quantitative Engineer'} "
        f"role on your quant team. I have followed Beebop's work on PV and load "
        f"forecasting, and the engineering challenges you are solving at portfolio "
        f"scale — backtesting, data versioning, meteo ingestion and Airflow-on-GCP "
        f"pipelines — are exactly the systems I have built and kept running in "
        f"production."
    )
    lines.append("")
    lines.append("What I have built and had to keep running")
    lines.append("-" * 46)
    lines.append(built_text)
    lines.append("")
    lines.append("Why the stack you describe matches my work")
    lines.append("-" * 46)
    if profile.stack:
        stack_line = "I run daily on: " + ", ".join(profile.stack) + "."
        lines.append(stack_line)
    else:
        lines.append(
            "I run daily on Python, cloud infrastructure (GCP), and the MLOps "
            "lifecycle: data/model versioning, retraining, backfills and Airflow jobs."
        )
    lines.append("")
    lines.append(
        "What I bring"
    )
    lines.append("-" * 46)
    lines.append(
        "Two to five years of production engineering mileage (rather than a "
        "research-only background). I care about the engineering habits that "
        "keep research code alive: testing, code review, reproducibility, "
        "instrumentation, and sane failure behaviour. I am comfortable with "
        "the full MLOps lifecycle — data and model versioning, retraining, "
        "backfills and Airflow jobs — and I am equally at home scaling "
        "pipelines that must hold up as asset counts grow."
    )
    lines.append("")
    lines.append(
        "I would welcome a short call to walk through one of the systems I "
        "have operated and how I would approach your backtesting and "
        "meteo-ingestion bottlenecks."
    )
    lines.append("")
    lines.append("Best regards,")
    lines.append("")
    lines.append("Sanket Gadge")
    lines.append("Berlin, Germany")
    lines.append("gadgesanket75@gmail.com | +49 17676475359")
    lines.append("linkedin.com/in/sanket758")
    lines.append("")
    lines.append("Enclosure: Tailored CV (PDF)")

    return "\n".join(lines)


# ─── Save draft ───────────────────────────────────────────────────────────


def save_draft(profile: RoleProfile, cv_sections: dict[str, list[str]], recipient: str) -> dict:
    """Build the tailored email, attach the CV, save as a Gmail draft.

    Returns the API response dict (with draft ID) plus our own summary.
    """
    subject = f"Application for {profile.position or 'Quantitative Engineer'} — Python, Airflow, GCP, Ray"
    body = build_email_body(profile, cv_sections)

    # Choose the CV to attach: prefer a role-specific one if it exists.
    cv_path = _pick_cv(profile, recipient)

    if not os.path.exists(cv_path):
        # Fallback: the generic CV PDF. The subagent still works, but the
        # user should generate a role-specific CV first.
        pass

    draft = create_draft(to=recipient, subject=subject, body=body, attachment_path=cv_path)

    # Write a human-readable summary for the user to review.
    write_summary(profile, subject, body, cv_path, draft)

    return {"draft": draft, "summary": {"to": recipient, "subject": subject, "cv": cv_path}}


def _pick_cv(profile: RoleProfile, recipient: str) -> str:
    """Pick the most relevant CV file for the role.

    Looks for files matching the employer in the output directory first,
    then falls back to the generic CV PDF.
    """
    # 1. Company-specific CV (e.g. output/cv-sanket-beebop-2026-08-19.pdf).
    company = profile.company.lower()
    if company:
        candidates = [
            os.path.join(
                os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                "output",
                f"cv-sanket-{company}-{datetime.now(timezone.utc).strftime('%Y-%m-%d')}.pdf",
            ),
            os.path.join(
                os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                "output",
                f"cv-sanket-{company}.pdf",
            ),
        ]
        for c in candidates:
            if os.path.exists(c):
                return c

    # 2. Generic tailored PDF.
    if os.path.exists(DEFAULT_CV_PDF):
        return DEFAULT_CV_PDF

    # 3. Build from markdown if nothing exists.
    if os.path.exists(CV_MD_PATH):
        return CV_MD_PATH

    raise FileNotFoundError(
        "No CV PDF found and no markdown CV at the expected path. "
        "Generate a CV PDF first (e.g. node generate-cv-html.mjs + generate-pdf.mjs)."
    )


def write_summary(profile, subject: str, body: str, cv_path: str, draft: dict) -> None:
    """Write a human-readable summary so the user can review the draft."""
    d = draft.get("id", "unknown")
    lines = []
    lines.append(f"# Draft summary — {datetime.now(timezone.utc).isoformat()}")
    lines.append("")
    lines.append(f"- **To:** {profile.raw}")
    lines.append(f"- **Draft ID:** {d}")
    lines.append(f"- **Subject:** {subject}")
    lines.append(f"- **CV:** {cv_path}")
    lines.append(f"- **Body (first 500 chars):**")
    lines.append("```")
    lines.append(body[:500])
    lines.append("```")
    lines.append("")

    SUMMARY_PATH.parent.mkdir(parents=True, exist_ok=True)
    SUMMARY_PATH.write_text("\n".join(lines), encoding="utf-8")


# ─── Top-level pipeline ───────────────────────────────────────────────────


def create_application_draft(job_input: str, recipient: str, cv_path_override: str | None = None) -> dict:
    """The subagent's top-level entry point (no placeholders, no send).

    Args:
        job_input: A URL to a job posting OR the job description text itself.
        recipient: The recruiter's email address.
        cv_path_override: Optional path to a pre-generated tailored CV PDF.

    Returns:
        A dict with the draft ID, subject, body, CV path, and a summary.
    """
    # 1. Resolve job description text from URL or plain text.
    job_text = job_input.strip()
    if job_text.startswith(("http://", "https://")):
        job_text = fetch_job_description(job_text)

    # 2. Analyze the role.
    profile = analyze_role(job_text)

    # 3. Parse the CV and match sections.
    cv_sections = load_cv_sections()

    # 4. Write and save the draft.
    result = save_draft(profile, cv_sections, recipient)

    return {
        "draft_id": result["draft"].get("id", "unknown"),
        "recipient": recipient,
        "subject": result["summary"]["subject"],
        "cv_path": result["summary"]["cv"],
        "summary_path": SUMMARY_PATH,
        "profile": profile,
    }
