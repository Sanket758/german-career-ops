#!/usr/bin/env python3
"""Check extracted CV text against configurable German CV review rules.

Works on extracted text, so it can be pointed at any CV layout:

    python3 resume/cv_rules/check_cv.py --text tests/extracted/resume.txt

Optional:
    --metrics resume/data/metrics_evidence.yaml
    --config resume/data/cv_rules.local.yaml
    --strict   treat MAJOR failures as fatal (default: blockers only)

The script prints one line per rule group and exits non-zero when a fatal rule
fails. It is imported by the bundled resume verifier.
"""

from __future__ import annotations

import argparse
import re
import sys
import unicodedata
from pathlib import Path

import yaml

RULES_PATH = Path(__file__).resolve().parent / "german_cv_rules.yml"
LOCAL_RULES_PATH = Path(__file__).resolve().parents[1] / "data" / "cv_rules.local.yaml"

HEADINGS = [
    "PROFILE SUMMARY",
    "CORE COMPETENCIES",
    "PROFESSIONAL EXPERIENCE",
    "PROJECTS",
    "ADDITIONAL PROJECTS",
    "TECHNICAL SKILLS",
    "EDUCATION",
    "LANGUAGES",
]


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text))
    text = text.replace("\u2019", "'").replace("\u2018", "'")
    text = text.replace("\u201c", '"').replace("\u201d", '"')
    return re.sub(r"\s+", " ", text).strip()


def merge_rules(base: dict, override: dict) -> dict:
    """Recursively merge user settings while replacing scalar and list values."""
    merged = dict(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = merge_rules(merged[key], value)
        else:
            merged[key] = value
    return merged


def load_rules(path: Path = RULES_PATH, override_path: Path | None = None) -> dict:
    rules = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    selected_override = override_path if override_path is not None else LOCAL_RULES_PATH
    if selected_override.exists():
        override = yaml.safe_load(selected_override.read_text(encoding="utf-8")) or {}
        rules = merge_rules(rules, override)
    return rules


def split_sections(text: str) -> dict[str, str]:
    """Split extracted CV text on the known uppercase section headings."""
    lines = [line.strip() for line in text.splitlines()]
    indices: list[tuple[int, str]] = []
    for index, line in enumerate(lines):
        compact = re.sub(r"\s+", " ", line).upper()
        for heading in HEADINGS:
            if compact == heading:
                indices.append((index, heading))
                break
    sections: dict[str, str] = {}
    for offset, (index, heading) in enumerate(indices):
        end = indices[offset + 1][0] if offset + 1 < len(indices) else len(lines)
        sections[heading] = "\n".join(lines[index + 1:end]).strip()
    return sections


def bullets(section: str) -> list[str]:
    """Join wrapped PDF lines back into complete bullets.

    Chrome wraps a long bullet over several text lines. A bullet starts at the
    real bullet glyph and continues until the next bullet or a job-header date.
    """
    found: list[str] = []
    current: str | None = None
    date_line = re.compile(
        r"\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}"
        r"\s*-\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\b"
    )
    for line in section.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if stripped[0] in "•●▪◦-*":
            if current:
                found.append(current)
            current = stripped.lstrip("•●▪◦-* ").strip() or None
            continue
        if date_line.search(stripped):
            if current:
                found.append(current)
                current = None
            continue
        if current:
            current = f"{current} {stripped}"
    if current:
        found.append(current)
    return found


def metric_tokens(text: str, pattern: str) -> list[str]:
    return [normalize(m) for m in re.findall(pattern, text, flags=re.I)]


class Result:
    def __init__(self, rules: dict):
        self.rules = rules
        self.failures: list[tuple[str, str]] = []
        self.warnings: list[tuple[str, str]] = []

    def fail(self, rule: str, message: str) -> None:
        self.failures.append((rule, message))

    def warn(self, rule: str, message: str) -> None:
        self.warnings.append((rule, message))

    def summary(self, title: str) -> None:
        status = "PASS" if not self.failures else "FAIL"
        print(f"[{status}] {title}")
        for rule, message in self.failures:
            print(f"  x {rule}: {message}")
        for rule, message in self.warnings:
            print(f"  ! {rule}: {message}")


def check_ats(result: Result, text: str, lines: list[str]) -> None:
    rules = result.rules["ats"]
    flat = normalize(text)
    if not lines:
        result.fail("E-02", "no extractable text")
        return
    if rules.get("name") and normalize(lines[0]) != rules["name"]:
        result.fail("E-02", f"first extracted line is {lines[0]!r}, expected the name")
    for token in rules["contact_tokens"]:
        if token not in flat:
            result.fail("E-05", f"contact token missing: {token}")
    if "\u2014" in text or "\u2013" in text:
        result.fail("E-07", "em dash or en dash present")


def check_sections(result: Result, text: str, required: list[str]) -> None:
    upper = text.upper()
    missing = [section for section in required if section not in upper]
    for section in missing:
        result.fail("E-03", f"missing section heading: {section}")


def check_summary(result: Result, sections: dict[str, str]) -> None:
    policy = result.rules["summary"]
    raw = sections.get("PROFILE SUMMARY", "")
    if not raw:
        result.fail("E-10", "PROFILE SUMMARY section not found")
        return
    flat = normalize(raw)
    words = re.findall(r"[A-Za-z][A-Za-z'+-]*", flat)
    if not policy["min_words"] <= len(words) <= policy["max_words"]:
        result.fail(
            "E-10",
            f"summary is {len(words)} words, expected {policy['min_words']}-{policy['max_words']}",
        )
    lower = flat.lower()
    projects = sorted({p for p in policy["projects"] if p.lower() in lower})
    if len(projects) < policy["min_projects"]:
        result.fail(
            "E-12",
            f"summary names {len(projects)} key projects, expected {policy['min_projects']}",
        )
    domains = sorted({d for d in policy["domains"] if d.lower() in lower})
    if len(domains) < policy["min_domains"]:
        result.fail(
            "E-13",
            f"summary names {len(domains)} domain areas, expected {policy['min_domains']}",
        )
    if policy.get("require_leadership") and not any(
        term.lower() in lower for term in policy.get("leadership", [])
    ):
        result.fail("E-14", "summary has no leadership or cross-functional signal")
    metrics = metric_tokens(flat, result.rules["metric_regex"])
    if len(metrics) < policy["min_metrics"]:
        result.fail("E-15", "summary has no quantified outcome")
    for phrase in policy["forbidden_phrases"]:
        if phrase in lower:
            result.warn("E-16", f"generic phrase in summary: {phrase}")
    if re.search(r"\b(I|me|my)\b", flat):
        result.warn("E-18", "first-person pronoun in summary")


def check_competencies(result: Result, text: str, profile: str, experience_and_projects: str) -> None:
    policy = result.rules["competencies"]
    profile_rules = result.rules["profiles"][profile]
    flat = normalize(text).lower()
    bullet_text = normalize(experience_and_projects).lower()
    covered_in_bullets = 0
    for key in profile_rules["required"]:
        group = policy[key]
        hits = sorted({kw for kw in group["keywords"] if kw.lower() in flat})
        if len(hits) < group["min_keywords"]:
            result.fail(
                "E-20",
                f"{group['label']}: only {len(hits)} keyword(s) "
                f"({', '.join(hits) or 'none'}), needs {group['min_keywords']}",
            )
            continue
        if any(kw.lower() in bullet_text for kw in group["keywords"]):
            covered_in_bullets += 1
        print(f"  + {group['label']}: {', '.join(hits[:4])}")
    required_count = len(profile_rules["required"])
    ratio = covered_in_bullets / required_count if required_count else 0
    if required_count and ratio < 0.5:
        result.fail(
            "E-22",
            f"only {covered_in_bullets}/{required_count} competencies appear in "
            "experience or project bullets",
        )


def check_bullets(result: Result, experience: str) -> None:
    policy = result.rules["bullet"]
    items = bullets(experience)
    if not items:
        result.fail("E-30", "no experience bullets extracted")
        return
    verbs = {v.lower() for v in policy["action_verbs"]}
    tools = [t.lower() for t in policy["tool_terms"]]
    techniques = [t.lower() for t in policy["technique_terms"]]
    metric_re = result.rules["metric_regex"]

    verbose = 0
    tool_thin = 0
    with_metric = 0
    with_technique = 0
    bad_openers = []
    too_long = []
    too_short = []

    for body in items:
        clean = normalize(body)
        if len(clean) > policy["max_chars"]:
            too_long.append(clean[:50])
        if len(clean) < policy["min_chars"]:
            too_short.append(clean[:50])
        first = re.findall(r"[A-Za-z]+", clean)
        if not first or first[0].lower() not in verbs:
            bad_openers.append(clean[:50])
        hits = {t for t in tools if t in clean.lower()}
        if len(hits) < policy["min_tool_hits"]:
            tool_thin += 1
        if any(t in clean.lower() for t in techniques):
            with_technique += 1
        if re.search(metric_re, clean, flags=re.I):
            with_metric += 1
        if len(clean) > policy["max_chars"]:
            verbose += 1

    total = len(items)
    if bad_openers:
        result.fail("E-30", f"{len(bad_openers)} bullet(s) do not open with an action verb")
    for opener in bad_openers[:3]:
        result.warn("E-30", f"opener: {opener}")
    if tool_thin / total > 0.2:
        result.fail(
            "E-31",
            f"{tool_thin}/{total} bullets name fewer than {policy['min_tool_hits']} tools",
        )
    technique_ratio = with_technique / total
    if technique_ratio < policy["min_technique_ratio"]:
        result.fail(
            "E-32",
            f"only {technique_ratio:.0%} of bullets name a technique, "
            f"expected {policy['min_technique_ratio']:.0%}",
        )
    metric_ratio = with_metric / total
    if metric_ratio < policy["min_metric_ratio"]:
        result.fail(
            "E-33",
            f"only {metric_ratio:.0%} of bullets carry a metric, "
            f"expected {policy['min_metric_ratio']:.0%}",
        )
    if too_long:
        result.fail("E-34", f"{len(too_long)} bullet(s) exceed {policy['max_chars']} characters")
    if too_short:
        result.warn("E-34", f"{len(too_short)} bullet(s) under {policy['min_chars']} characters")
    print(
        f"  + bullets: {total}, metric density {metric_ratio:.0%}, "
        f"technique density {technique_ratio:.0%}, thin-tool {tool_thin}"
    )


def check_metrics(result: Result, text: str, evidence_path: Path | None) -> None:
    if evidence_path is None or not evidence_path.exists():
        return
    evidence = yaml.safe_load(evidence_path.read_text(encoding="utf-8"))
    allowed = {normalize(item).lower() for item in evidence.get("allowed", [])}
    found = [token.lower() for token in metric_tokens(text, result.rules["metric_regex"])]
    unknown = sorted({token for token in found if token not in allowed})
    for token in unknown:
        result.fail("E-40", f"metric not in evidence registry: {token}")
    print(f"  + metrics: {len(set(found))} distinct, {len(unknown)} unregistered")


def check_german(result: Result, text: str) -> None:
    policy = result.rules["german"]
    flat = normalize(text)
    if policy.get("relocation_phrase") and flat.count(policy["relocation_phrase"]) != 1:
        result.fail("E-52", f"relocation phrase appears {flat.count(policy['relocation_phrase'])} times")
    if policy.get("authorization_token") and flat.count(policy["authorization_token"]) != 1:
        token = policy["authorization_token"]
        result.fail("E-51", f"{token} appears {flat.count(token)} times")
    missing_language = [
        token for token in policy.get("languages_tokens", []) if token not in flat
    ]
    if missing_language:
        result.fail("E-53", f"language token missing: {', '.join(missing_language)}")
    if policy.get("grade_token") and policy["grade_token"] not in flat:
        result.warn("E-54", "German grade conversion missing")


def check_text(
    text: str,
    profile: str,
    rules: dict | None = None,
    evidence_path: Path | None = None,
    required_sections: list[str] | None = None,
) -> Result:
    rules = rules or load_rules()
    result = Result(rules)
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    sections = split_sections(text)
    required = required_sections or [
        "PROFILE SUMMARY",
        "CORE COMPETENCIES",
        "PROFESSIONAL EXPERIENCE",
        "PROJECTS",
        "TECHNICAL SKILLS",
        "EDUCATION",
        "LANGUAGES",
    ]

    check_ats(result, text, lines)
    check_sections(result, text, required)
    check_summary(result, sections)
    experience_and_projects = "\n".join(
        sections.get(name, "")
        for name in ("PROFESSIONAL EXPERIENCE", "PROJECTS", "ADDITIONAL PROJECTS")
    )
    check_competencies(result, text, profile, experience_and_projects)
    check_bullets(result, sections.get("PROFESSIONAL EXPERIENCE", ""))
    check_metrics(result, text, evidence_path)
    check_german(result, text)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--text", required=True, type=Path)
    parser.add_argument("--profile", default="default", help="profile ID configured in the rules YAML")
    parser.add_argument("--metrics", type=Path, default=None)
    parser.add_argument("--config", type=Path, default=None, help="user rules override YAML")
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args()

    text = args.text.read_text(encoding="utf-8")
    rules = load_rules(override_path=args.config)
    if args.profile not in rules.get("profiles", {}):
        parser.error(f"profile {args.profile!r} is not defined in the loaded rules")
    result = check_text(text, args.profile, rules=rules, evidence_path=args.metrics)
    result.summary(f"German CV rules: {args.text.name} ({args.profile})")

    fatal = list(result.failures)
    if args.strict:
        fatal.extend(result.warnings)
    return 1 if fatal else 0


if __name__ == "__main__":
    sys.exit(main())
