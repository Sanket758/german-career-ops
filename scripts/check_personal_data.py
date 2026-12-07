#!/usr/bin/env python3
"""Reject staged candidate documents and candidate-specific files."""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

BLOCKED_NAME = re.compile(
    r"(^|/)(cv\.md|resume\.docx|resume\.odt|resume\.pdf|"
    r".*resume review.*|.*resume-review.*)$",
    re.IGNORECASE,
)
BLOCKED_DIRS = ("output/", "reports/", "data/", "resume/High_ATS/")
PROFILE = Path(__import__("os").environ.get("CAREER_OPS_PRIVATE_PROFILE", "config/profile.yml"))


def private_markers() -> list[tuple[str, str]]:
    """Load exact identity/contact/location markers locally; never print values."""
    if not PROFILE.exists():
        return []
    text = PROFILE.read_text(encoding="utf-8", errors="ignore")
    candidate = re.search(r"(?ms)^candidate:\s*\n(.*?)(?=^[A-Za-z_][\w-]*:|\Z)", text)
    if not candidate:
        return []
    markers = []
    for key, label in (("full_name", "identity"), ("phone", "phone"), ("location", "location")):
        found = re.search(rf"(?m)^\s+{key}:\s*[\"']?(.+?)[\"']?\s*$", candidate.group(1))
        if found:
            value = found.group(1).strip().strip('\"\'')
            if len(value) >= 5 and not value.startswith("["):
                markers.append((value.casefold(), label))
    return markers


def staged_text(path: str) -> str:
    result = subprocess.run(["git", "show", f":{path}"], capture_output=True, check=False)
    if result.returncode or b"\0" in result.stdout:
        return ""
    return result.stdout.decode("utf-8", "ignore").casefold()


def staged_paths() -> list[str]:
    result = subprocess.run(
        ["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"],
        check=True, capture_output=True,
    )
    return [p.decode("utf-8", "replace") for p in result.stdout.split(b"\0") if p]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--staged", action="store_true", help="scan staged paths")
    args = parser.parse_args()
    if not args.staged:
        parser.error("use --staged")
    paths = staged_paths()
    blocked = [p for p in paths if (BLOCKED_NAME.search(p) or p.startswith(BLOCKED_DIRS)) and p not in {"reports/.gitkeep", "output/.gitkeep", "data/.gitkeep"}]
    markers = private_markers()
    content_hits = []
    for path in paths:
        if path in blocked:
            continue
        content = staged_text(path)
        categories = sorted({category for value, category in markers if value in content})
        if categories:
            content_hits.append((path, categories))
    if blocked or content_hits:
        print("Blocked candidate-specific files from commit:")
        for path in blocked:
            print(f"  {path}")
        for path, categories in content_hits:
            print(f"  {path}: staged content contains local profile {', '.join(categories)}")
        print("Use fictional examples and keep personal files in ignored local paths.")
        return 1
    print("Personal-data path and staged-content checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
