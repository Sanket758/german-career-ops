"""Shared burn-list helpers for the Gmail bridge and rejection parser.

Both integrations previously carried byte-for-byte copies of ``normalize_company``,
``load_burn_list`` and ``save_burn_list``. This module is the single source of
truth; the integrations import from here and re-export thin aliases so their
existing call sites keep working.
"""

from __future__ import annotations

import csv
import re
from datetime import datetime, timedelta
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BURN_LIST = PROJECT_ROOT / "data" / "burn-list.tsv"
BURN_COOLDOWN_MONTHS = 6
FIELDNAMES: tuple[str, ...] = (
    "company", "rejection_date", "role", "reason", "earliest_reapply",
)


def normalize_company(name: str) -> str:
    """Strip legal suffixes and trailing punctuation for fuzzy matching."""
    name = re.sub(
        r"(?i)\b(gmbh|inc\.?|llc|corp|group|ag|ltd\.?|se|kg|e\.v\.)\b",
        "",
        str(name or ""),
    )
    return re.sub(r"[,.()\-]+$", "", name).strip().lower()


def load_burn_list(path: Path | None = None) -> list[dict]:
    """Load burn list rows (empty list when the file is absent)."""
    target = Path(path or DEFAULT_BURN_LIST)
    if not target.exists():
        return []
    with open(target, "r", encoding="utf-8") as fh:
        return list(csv.DictReader(fh, delimiter="\t"))


def save_burn_list(entries: list[dict], path: Path | None = None) -> None:
    """Write burn list rows back as a TSV with a stable header."""
    target = Path(path or DEFAULT_BURN_LIST)
    target.parent.mkdir(parents=True, exist_ok=True)
    with open(target, "w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(
            fh, fieldnames=list(FIELDNAMES), delimiter="\t", extrasaction="ignore"
        )
        writer.writeheader()
        for entry in entries:
            writer.writerow(entry)


def is_company_burned(company: str, burn_list: list[dict]) -> bool:
    """Whether ``company`` is already tracked (normalized comparison)."""
    normalized = normalize_company(company)
    return any(
        normalize_company(entry.get("company", "")) == normalized
        for entry in burn_list
    )


def get_burned_companies(burn_list: list[dict]) -> set[str]:
    """Set of normalized burned company names."""
    return {normalize_company(e.get("company", "")) for e in burn_list}


def reapply_date(rejection_date: str) -> str:
    """Return the earliest reapply date (6-month cooldown) as YYYY-MM-DD."""
    try:
        parsed = datetime.strptime(rejection_date, "%Y-%m-%d")
    except (ValueError, TypeError):
        parsed = datetime.now()
    return (parsed + timedelta(days=BURN_COOLDOWN_MONTHS * 30)).strftime("%Y-%m-%d")


def make_burn_entry(
    company: str,
    role: str,
    rejection_date: str,
    reason: str,
) -> dict:
    """Build a canonical burn-list row."""
    return {
        "company": company,
        "rejection_date": rejection_date,
        "role": role,
        "reason": reason,
        "earliest_reapply": reapply_date(rejection_date),
    }


__all__ = [
    "BURN_COOLDOWN_MONTHS",
    "FIELDNAMES",
    "get_burned_companies",
    "is_company_burned",
    "load_burn_list",
    "make_burn_entry",
    "normalize_company",
    "reapply_date",
    "save_burn_list",
]
