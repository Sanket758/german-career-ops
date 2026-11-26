"""Truthful export: read the real gmail.db, never fabricate seed rows."""

import importlib.util
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

import openpyxl

_EXPORT_PATH = Path(__file__).resolve().parent.parent / "scripts" / "gmail_export.py"


def _load_export():
    spec = importlib.util.spec_from_file_location("gmail_export_under_test", _EXPORT_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _seed_db(path: Path) -> None:
    conn = sqlite3.connect(path)
    conn.executescript(
        """
        CREATE TABLE applications (
            application_id TEXT, company TEXT, position TEXT, status TEXT,
            applied_at TEXT, last_updated TEXT
        );
        CREATE TABLE gmail_messages (
            gmail_message_id TEXT, thread_id TEXT, received_at TEXT, sender TEXT,
            subject TEXT, snippet TEXT, body_hash TEXT, language TEXT,
            processed_at TEXT, classification TEXT, classification_confidence REAL,
            processing_status TEXT
        );
        CREATE TABLE application_events (
            event_id TEXT, gmail_message_id TEXT, application_id TEXT,
            event_type TEXT, confidence REAL, evidence TEXT, created_at TEXT
        );
        """
    )
    conn.execute(
        "INSERT INTO applications VALUES (?,?,?,?,?,?)",
        ("app-1", "RealCo", "Data Engineer", "Applied", None, None),
    )
    conn.execute(
        "INSERT INTO gmail_messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            "imap:real-1", "thread-1", "2026-11-20T09:00:00Z",
            "RealCo Recruiting <jobs@realco.de>", "Your interview",
            "snippet", "hash", "en", "2026-11-20T09:01:00Z",
            "INTERVIEW", 0.95, "processed",
        ),
    )
    conn.execute(
        "INSERT INTO gmail_messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            "imap:noise", "thread-2", "2026-11-20T09:00:00Z",
            "News <n@example.com>", "Newsletter", "snippet", "hash", "en",
            None, "NONE", 0.0, "processed",
        ),
    )
    conn.execute(
        "INSERT INTO application_events VALUES (?,?,?,?,?,?,?)",
        ("MATCH:imap:real-1:app-1", "imap:real-1", "app-1", "MATCH", 0.9, "company match", None),
    )
    conn.commit()
    conn.close()


def test_snapshot_reads_real_rows_only(tmp_path):
    export = _load_export()
    db = tmp_path / "gmail.db"
    _seed_db(db)
    snapshot = export.read_tracker_snapshot(db)
    assert [a["company"] for a in snapshot["applications"]] == ["RealCo"]
    rows = export._real_email_log_rows(snapshot)
    assert len(rows) == 1
    assert rows[0]["gmail_message_id"] == "imap:real-1"
    assert rows[0]["application_id"] == "app-1"
    assert all(not r["gmail_message_id"].startswith("seed-") for r in rows)


def test_main_writes_workbook_without_fabricated_rows(tmp_path, monkeypatch):
    export = _load_export()
    db = tmp_path / "gmail.db"
    _seed_db(db)
    xlsx = tmp_path / "tracker.xlsx"
    notice = tmp_path / "notice.txt"
    monkeypatch.setattr(export, "REAL_DB_PATH", db)
    monkeypatch.setattr(export, "XLSX_PATH", xlsx)
    monkeypatch.setattr(export, "NOTICE_PATH", notice)
    monkeypatch.setattr(export, "DATA_DIR", tmp_path)

    assert export.main() == 0
    wb = openpyxl.load_workbook(xlsx)
    assert wb.sheetnames == ["Applications", "Email Log"]
    apps = list(wb["Applications"].values)
    emails = list(wb["Email Log"].values)
    assert len(apps) == 2  # header + one real application
    assert apps[1][1] == "RealCo"
    assert len(emails) == 2  # header + one real classified message
    assert emails[1][0] == "imap:real-1"
    assert "WAL" in notice.read_text(encoding="utf-8")
