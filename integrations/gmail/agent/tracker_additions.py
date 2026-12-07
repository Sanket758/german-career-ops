"""Write canonical tracker additions as TSV files for ``merge-tracker.mjs``.

The canonical tracker is ``data/applications.md`` and the ONLY supported
write path is: write one 9-column TSV per addition into
``batch/tracker-additions/``, then run ``node scripts/merge-tracker.mjs``
(the coordinator runs the merge after all agents finish). This module never
writes ``applications.md`` and never invokes the merge — callers keep the
boundary explicit.

TSV columns (see ``scripts/merge-tracker.mjs``)::

    num  date  company  role  status  score  pdf  report  notes

``status`` is normalized to the exact labels in ``templates/states.yml`` so
the merge's status validator accepts it.
"""

from __future__ import annotations

import re
import uuid
from pathlib import Path
from typing import Any, Mapping

from integrations.gmail.agent.state_machine import normalize_state, to_tracker_status

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ADDITIONS_DIR = PROJECT_ROOT / "batch" / "tracker-additions"

FIELDS: tuple[str, ...] = (
    "num", "date", "company", "role", "status", "score", "pdf", "report", "notes",
)


def _clean(value: Any) -> str:
    """Flatten a cell so it cannot break the tab/newline-delimited format."""
    return re.sub(r"[\t\r\n]+", " ", str(value if value is not None else "")).strip()


def _validate_row(row: Mapping[str, Any]) -> dict[str, str]:
    missing = [field for field in FIELDS[:6] if field not in row]
    if missing:
        raise ValueError(f"tracker addition missing required field(s): {missing}")
    try:
        num = int(row["num"])
    except (TypeError, ValueError) as exc:
        raise ValueError(f"tracker addition num must be an integer: {row['num']!r}") from exc
    if num <= 0:
        raise ValueError(f"tracker addition num must be positive: {num}")

    status = to_tracker_status(normalize_state(str(row["status"])))
    return {
        "num": str(num),
        "date": _clean(row["date"]),
        "company": _clean(row["company"]),
        "role": _clean(row["role"]),
        "status": status,
        "score": _clean(row["score"]) or "0.0/5",
        "pdf": _clean(row.get("pdf", "N/A")) or "N/A",
        "report": _clean(row.get("report", "N/A")) or "N/A",
        "notes": _clean(row.get("notes", "")),
    }


def write_tracker_addition(
    row: Mapping[str, Any],
    *,
    additions_dir: Path | None = None,
    filename: str | None = None,
) -> Path:
    """Write exactly one validated TSV addition; return the file path.

    The destination directory is created when absent. No merge is run and
    ``data/applications.md`` is never touched.
    """
    target_dir = Path(additions_dir or DEFAULT_ADDITIONS_DIR)
    cells = _validate_row(row)
    target_dir.mkdir(parents=True, exist_ok=True)
    name = filename or f"gmail-{cells['num']}-{uuid.uuid4().hex[:8]}.tsv"
    if not name.endswith(".tsv"):
        name += ".tsv"
    path = target_dir / name
    line = "\t".join(cells[field] for field in FIELDS)
    path.write_text(line + "\n", encoding="utf-8")
    return path


def write_tracker_additions(
    rows: Mapping[str, Any] | list[Mapping[str, Any]],
    *,
    additions_dir: Path | None = None,
    filename_prefix: str = "gmail",
) -> list[Path]:
    """Write one TSV per row (accepts a single row or a list)."""
    if isinstance(rows, Mapping):
        rows = [rows]
    written: list[Path] = []
    for index, row in enumerate(rows, start=1):
        name = f"{filename_prefix}-{index:03d}-{uuid.uuid4().hex[:8]}.tsv"
        written.append(
            write_tracker_addition(row, additions_dir=additions_dir, filename=name)
        )
    return written


__all__ = [
    "DEFAULT_ADDITIONS_DIR",
    "FIELDS",
    "write_tracker_addition",
    "write_tracker_additions",
]
