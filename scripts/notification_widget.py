#!/usr/bin/env python3
"""Desktop notification widget for Gmail Application Tracker.

Shows current application statuses and recent activity from the tracker DB.

Usage:
    python3 scripts/notification_widget.py     # Show once
    # Can be added to panel, conky, or run via cron

Displays:
- Current application statuses from the tracker DB
- Recent events (rejections, interviews, offers, assessments)
- Click to refresh, or run via cron hourly
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

from integrations.gmail.agent.config import resolve_database_path

DB_PATH = resolve_database_path(Path(__file__).resolve().parent.parent)


def get_status() -> dict[str, int]:
    """Return count of applications by status."""
    import sqlite3 as _sqlite
    conn = _sqlite.connect(str(DB_PATH))
    cursor = conn.execute(
        "SELECT status, COUNT(*) FROM applications GROUP BY status"
    )
    rows = cursor.fetchall()
    conn.close()
    return {row[0]: row[1] for row in rows}


def get_recent_events(limit: int = 5) -> list[dict[str, str]]:
    """Return recent events from the application_events table."""
    import sqlite3 as _sqlite
    conn = _sqlite.connect(str(DB_PATH))
    cursor = conn.execute(
        "SELECT event_type, evidence, created_at "
        "FROM application_events ORDER BY created_at DESC LIMIT ?",
        (limit,),
    )
    rows = cursor.fetchall()
    conn.close()
    return [
        {"event_type": row[0], "evidence": row[1][:60] if row[1] else "", "created_at": row[2]}
        for row in rows
    ]


def format_status(status: str, count: int) -> str:
    """Format a status count with pretty formatting."""
    emoji = {
        "APPLIED": "📝",
        "INTERVIEW": "📅",
        "ASSESSMENT": "🧪",
        "OFFER": "💼",
        "REJECTED": "❌",
        "WITHDRAWN": "🚪",
        "HIRED": "🤝",
    }.get(status, "•")
    return f"{emoji} {status}: {count}"


def main() -> None:
    """Show the notification widget display."""
    statuses = get_status()
    recent = get_recent_events(limit=5)

    lines = []
    lines.append("=" * 40)
    lines.append("GMAIL APPLICATION TRACKER")
    lines.append("=" * 40)
    lines.append("")

    # Status summary
    lines.append("Current Status:")
    for status in ["APPLIED", "INTERVIEW", "ASSESSMENT", "OFFER", "REJECTED", "WITHDRAWN", "HIRED"]:
        count = statuses.get(status, 0)
        if count > 0:
            lines.append(format_status(status, count))
    lines.append("")

    # Summary line
    total = sum(statuses.values())
    lines.append(f"Total applications: {total}")
    lines.append("")

    # Recent events
    lines.append("Recent Events:")
    if recent:
        for event in recent:
            event_emoji = {
                "REJECTION": "❌",
                "OFFER": "💼",
                "INTERVIEW": "📅",
                "ASSESSMENT": "🧪",
                "ACKNOWLEDGEMENT": "✉️",
            }.get(event["event_type"], "•")
            evidence_short = event["evidence"][:50] + "..." if len(event["evidence"]) > 50 else event["evidence"]
            lines.append(f"  {event_emoji} {event['event_type']}: {evidence_short} ({event['created_at'][:10]})")
    else:
        lines.append("  No events yet.")

    lines.append("")
    lines.append("---")
    lines.append("Refresh via: scripts/notification_widget.py")
    lines.append("Cron: systemctl --user timer start gmail-sync.timer")

    print("\n".join(lines))


if __name__ == "__main__":
    main()