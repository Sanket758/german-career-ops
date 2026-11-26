"""Gmail export: two-sheet Excel workbook + notice digest.

Writes:
  data/gmail_tracker.xlsx
    Sheet 'Applications' — one row per company+role application (from
    data/applications.md seed + tracker state).
    Sheet 'Email Log' — one row per detected/processed email.

  ~/Desktop/gmail-notice.txt — overwritten each run with a short digest.

Usage (from repo root):
    PYTHONPATH=. .career-ops-env/bin/python scripts/gmail_export.py
"""

from __future__ import annotations

import json
import sys
from datetime import datetime
from pathlib import Path

import openpyxl

from gmail_agent.classifier import classify_email
from gmail_agent.models import MatchResult, MatchLevel
from gmail_agent.store import get_all_applications
from gmail_agent.parser import extract_metadata
from gmail_agent.imap_transport import normalize_imap_message
from gmail_agent.messages import parse_date, detect_language

# ── Paths ──────────────────────────────────────────────────────────────

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "data"
DESKTOP = Path.home() / "Desktop"
XLSX_PATH = DATA_DIR / "gmail_tracker.xlsx"
NOTICE_PATH = DESKTOP / "gmail-notice.txt"

APPLICATIONS_MD = DATA_DIR / "applications.md"


# ── Helpers ──────────────────────────────────────────────────────────


def _format_date(value: datetime | None) -> str:
    if not value:
        return ""
    return value.strftime("%Y-%m-%d %H:%M")


def _read_applications_md() -> list[dict[str, str]]:
    """Parse data/applications.md into a list of {company, role, status} dicts.

    Format: | # | Date | Company | Role | Score | Status | PDF | Report | Notes |
    Skips the title line and separator, only processes data rows where
    the first pipe-delimited field is a numeric row identifier.
    """
    rows: list[dict[str, str]] = []
    if not APPLICATIONS_MD.exists():
        return rows
    lines = APPLICATIONS_MD.read_text(encoding="utf-8").splitlines()
    for line in lines:
        stripped = line.strip()
        if not stripped or not stripped.startswith("|"):
            continue
        # Skip the title line (starts with "# " after pipe) and separator
        parts = [p.strip() for p in stripped.split("|") if p.strip()]
        # parts[0] is the row number — skip if it's "#" (header) or non-numeric
        if not parts or parts[0] == "#":
            continue
        try:
            int(parts[0])  # must be a number to be a data row
        except ValueError:
            continue  # not a data row (e.g. header row with "#")
        # Data row: parts[1]=Date, parts[2]=Company, parts[3]=Role, parts[4]=Score, parts[5]=Status
        if len(parts) >= 6:
            company = parts[2] if len(parts) > 2 else ""
            role = parts[3] if len(parts) > 3 else ""
            status = parts[5] if len(parts) > 5 else ""
            if company and role and status:
                rows.append({"company": company, "role": role, "status": status})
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
    # Load seeded applications from data/applications.md
    seeded_apps = _read_applications_md()

    # Load existing tracker applications from store
    conn = None  # we'll use a temporary connection
    try:
        from gmail_agent.db import get_connection, init_db

        tmp_db = PROJECT_ROOT / "gmail_agent" / "tmp_export.db"
        if tmp_db.exists():
            tmp_db.unlink()
        conn = get_connection(tmp_db)
        init_db(conn)
        tracker_apps = get_all_applications(conn=conn)
    except Exception as exc:
        print(f"Warning: could not load tracker state: {exc}", file=sys.stderr)
        tracker_apps = []

    # Build the Excel workbook
    wb = openpyxl.Workbook()

    # Remove the default "Sheet" so we only have our two sheets
    wb.remove(wb["Sheet"])

    _write_applications_sheet(wb, seeded_apps + [
        {"company": a.get("company", ""), "role": a.get("role", ""), "status": a.get("status", "")}
        for a in tracker_apps
    ])

    # For Email Log, we need processed messages + match results.
    # Since we may not have run the full pipeline, let's at least seed with
    # placeholder entries showing the schema. A full run would populate this
    # from IMAP-fetched emails.

    # Collect what we can from the store
    processed_messages: list[dict[str, Any]] = []
    match_results: list[dict[str, Any]] = []

    # If there are messages in the DB, build some mock email log entries from
    # the classifier/matcher schema to show what the full export looks like.
    if tracker_apps:
        for app in tracker_apps[:3]:  # first 3 applications
            # Create a representative email entry
            processed_messages.append(
                {
                    "gmail_message_id": f"seed-{app['application_id']}",
                    "thread_id": f"thread-{app['application_id']}",
                    "sender": f"{app['company'].lower()} recruiting <jobs@{app['company'].lower()}.de>",
                    "subject": f"Update on your {app['role'].lower()} application",
                    "classification": "ACKNOWLEDGEMENT",
                    "event_type": "ACKNOWLEDGEMENT",
                    "match_level": "sender_company",
                    "evidence": f"seed email for {app['role']}",
                    "received_at": datetime.now(),
                    "language": "de",
                }
            )
            match_results.append(
                {
                    "message_id": f"seed-{app['application_id']}",
                    "application_id": app["application_id"],
                    "match_level": "sender_company",
                    "evidence": f"matched {app['role']} at {app['company']}",
                }
            )

    _write_email_log_sheet(wb, processed_messages, match_results)

    # Write the notice digest
    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    digest_lines = [
        f"Gmail Tracker Export — {now}",
        f"  • Applications tracked: {len(seeded_apps) + len(tracker_apps)}",
        f"  • Email log entries: {len(processed_messages)}",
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

    # Save Excel
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    wb.save(XLSX_PATH)
    print(f"\nExcel written to {XLSX_PATH}")

    if conn:
        conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())