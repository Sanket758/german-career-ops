"""Gmail export: two-sheet Excel workbook + notice digest.

Writes:
  data/gmail_tracker.xlsx
    Sheet 'Applications' — one row per application in the REAL gmail.db.
    Sheet 'Email Log' — one row per processed message in the REAL gmail.db,
    joined to the real MATCH audit events. No fabricated seed rows.

  ~/Desktop/gmail-notice.txt — overwritten each run with a short digest.

The DB is opened read-only (``mode=ro``). Because it uses SQLite WAL, a
backup must checkpoint the WAL first (``PRAGMA wal_checkpoint(TRUNCATE)``)
or copy ``gmail.db`` together with ``gmail.db-wal``; copying the main file
alone loses recent commits. The notice digest repeats this warning.

Usage (from repo root):
    PYTHONPATH=. .career-ops-env/bin/python scripts/gmail_export.py
"""

from __future__ import annotations

import sqlite3
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

from integrations.gmail.agent.config import resolve_database_path

import openpyxl

# ── Paths ──────────────────────────────────────────────────────────────

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "data"
DESKTOP = Path.home() / "Desktop"
XLSX_PATH = DATA_DIR / "gmail_tracker.xlsx"
NOTICE_PATH = DESKTOP / "gmail-notice.txt"

REAL_DB_PATH = resolve_database_path(PROJECT_ROOT)

WAL_NOTE = (
    "Backup note: gmail.db uses SQLite WAL. Checkpoint it "
    "(PRAGMA wal_checkpoint(TRUNCATE)) or copy gmail.db-wal alongside it; "
    "copying gmail.db alone loses recent commits."
)


# ── Helpers ──────────────────────────────────────────────────────────


def _format_date(value: datetime | str | None) -> str:
    """Format a datetime or the ISO timestamp string stored in gmail.db."""
    if not value:
        return ""
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return value[:16]
    return value.strftime("%Y-%m-%d %H:%M")


def read_tracker_snapshot(db_path: Path | None = None) -> dict[str, list[dict]]:
    """Read applications/messages/MATCH events from the real DB, read-only.

    Returns ``{"applications": [...], "messages": [...], "matches": [...]}``.
    Missing tables or an unreadable DB yield empty lists — never fabricated
    placeholder rows.
    """
    path = Path(db_path or REAL_DB_PATH)
    snapshot: dict[str, list[dict]] = {
        "applications": [], "messages": [], "matches": [],
    }
    if not path.exists():
        return snapshot
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        conn.row_factory = sqlite3.Row
    except sqlite3.Error:
        return snapshot
    try:
        for key, table in (
            ("applications", "applications"),
            ("messages", "gmail_messages"),
        ):
            try:
                snapshot[key] = [
                    dict(row)
                    for row in conn.execute(f"SELECT * FROM {table}")
                ]
            except sqlite3.Error:
                pass
        try:
            snapshot["matches"] = [
                dict(row)
                for row in conn.execute(
                    "SELECT * FROM application_events WHERE event_type = 'MATCH'"
                )
            ]
        except sqlite3.Error:
            pass
    finally:
        conn.close()
    return snapshot


def _real_email_log_rows(snapshot: dict[str, list[dict]]) -> list[dict]:
    """Build truthful Email Log rows from real messages + MATCH events."""
    matches: dict[str, dict] = {}
    for event in snapshot.get("matches", []):
        mid = str(event.get("gmail_message_id", ""))
        if mid and mid not in matches:
            matches[mid] = event

    rows: list[dict] = []
    for msg in snapshot.get("messages", []):
        mid = str(msg.get("gmail_message_id", ""))
        classification = str(msg.get("classification") or "")
        if not mid:
            continue
        # Show messages the engine actually classified; ignore unprocessed
        # noise (the old export fabricated identity-free rows instead).
        if not classification or classification == "NONE":
            continue
        event = matches.get(mid, {})
        rows.append(
            {
                "gmail_message_id": mid,
                "thread_id": msg.get("thread_id", ""),
                "sender": msg.get("sender", ""),
                "subject": msg.get("subject", ""),
                "classification": classification,
                "event_type": classification,
                "application_id": event.get("application_id", ""),
                "match_evidence": event.get("evidence", ""),
                "received_at": msg.get("received_at"),
                "language": msg.get("language", ""),
            }
        )
    return rows


def _write_applications_sheet(wb, applications: list[dict[str, str]]) -> None:
    ws = wb.create_sheet(title="Applications")
    headers = ["#", "Company", "Role", "Status", "Date", "PDF", "Report", "Notes"]
    ws.append(headers)
    for i, app in enumerate(applications, start=1):
        # Pad with empty strings for missing columns
        row = [
            i,
            app.get("company", ""),
            app.get("role", ""),
            app.get("status", ""),
            "",  # Date - would need to track per-application
            "",  # PDF
            "",  # Report
            "",  # Notes
        ]
        ws.append(row)


def _write_email_log_sheet(
    wb,
    processed_messages: list[dict[str, Any]],
    match_results: list[dict[str, Any]],
) -> None:
    ws = wb.create_sheet(title="Email Log")
    headers = [
        "Message ID",
        "Thread ID",
        "Sender",
        "Subject",
        "Classification",
        "Event Type",
        "Match Application ID",
        "Match Level",
        "Match Evidence",
        "Received At",
        "Language",
    ]
    ws.append(headers)
    for msg in processed_messages:
        mid = msg.get("gmail_message_id", "")
        tid = msg.get("thread_id", "")
        sender = msg.get("sender", "")
        subject = msg.get("subject", "")[:100]  # truncate
        classification = msg.get("classification", "")
        event_type = msg.get("event_type", "")
        # Find matching application
        app_id = ""
        match_level = ""
        evidence = ""
        for mr in match_results:
            if mr.get("message_id") == mid:
                app_id = mr.get("application_id", "")
                match_level = mr.get("match_level", "")
                evidence = mr.get("evidence", "")[:200]
                break
        row = [
            mid,
            tid,
            sender,
            subject,
            classification,
            event_type,
            app_id,
            match_level,
            evidence,
            _format_date(msg.get("received_at")),
            msg.get("language", ""),
        ]
        ws.append(row)


def _write_notice(digest_lines: list[str]) -> None:
    notice_text = "\n".join(digest_lines)
    NOTICE_PATH.parent.mkdir(parents=True, exist_ok=True)
    NOTICE_PATH.write_text(notice_text, encoding="utf-8")
    # Also print to stdout so the user sees it
    print("\n" + notice_text)


# ── Main ─────────────────────────────────────────────────────────────


def main() -> int:
    # TRUTHFUL SOURCE: the real gmail.db, opened read-only. No scratch DB,
    # no fabricated "seed email" rows.
    snapshot = read_tracker_snapshot(REAL_DB_PATH)
    applications = [
        {
            "company": app.get("company", ""),
            "role": app.get("position", ""),
            "status": app.get("status", ""),
        }
        for app in snapshot["applications"]
    ]
    email_rows = _real_email_log_rows(snapshot)

    wb = openpyxl.Workbook()
    wb.remove(wb["Sheet"])
    _write_applications_sheet(wb, applications)
    _write_email_log_sheet(wb, email_rows, [])

    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    digest_lines = [
        f"Gmail Tracker Export — {now}",
        f"  • Applications tracked (real gmail.db): {len(applications)}",
        f"  • Email log entries (real gmail.db): {len(email_rows)}",
        "",
        WAL_NOTE,
        "",
        "Next steps:",
        "  1. Generate a Gmail app password:",
        "     https://myaccount.google.com/apppasswords",
        "  2. Save it to: ~/Documents/.secrets/gmail-app-password",
        "  3. Run the tracker to sync real mail:",
        "     PYTHONPATH=. .career-ops-env/bin/python scripts/gmail_tracker.py",
        "",
        "Tip: run `scripts/check_secrets.py --staged` before committing.",
    ]
    _write_notice(digest_lines)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    wb.save(XLSX_PATH)
    print(f"\nExcel written to {XLSX_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())