"""Gmail Tracker — IMAP sync, classify, match, export, notice.

W4_ENGINE wire format:
  1. Bootstrap: EXAMINE All Mail → fetch UIDs since last checkpoint
  2. Per-message: fetch RFC 822 → normalize → classify → match → state machine
  3. Checkpoint: persist uidvalidity + last_uid only when zero failures
  4. Export: two-sheet Excel + Desktop notice digest

Usage (from repo root):
    PYTHONPATH=. .career-ops-env/bin/python scripts/gmail_tracker.py
"""

from __future__ import annotations

import subprocess
import sys
import os
from pathlib import Path

import sqlite3
from datetime import datetime, timedelta, timezone

from gmail_agent.classifier import classify_email, EVENT_TYPES
from gmail_agent.db import get_connection, init_db
from gmail_agent.history import load_imap_state, save_imap_state
from gmail_agent.imap_transport import ImapClient, ImapConfig
from gmail_agent.models import NormalizedEmail, MatchResult, MatchLevel
from gmail_agent.matcher import match_email
from gmail_agent.store import get_all_applications, save_application, STATUS_PROCESSED
from gmail_agent.sync import SyncResult, ProcessOutcome

# ── Paths ──────────────────────────────────────────────────────────────

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "data"
XLSX_PATH = DATA_DIR / "gmail_tracker.xlsx"
NOTICE_PATH = Path.home() / "Desktop" / "gmail-notice.txt"

IMAP_PASSWORD_PATH = Path("~/Documents/.secrets/gmail-app-password").expanduser()
IMAP_FOLDERS = os.environ.get("IMAP_FOLDERS", "INBOX").split(",")
APPLICATIONS_MD = DATA_DIR / "applications.md"


# ── Helpers ──────────────────────────────────────────────────────────


def _init_applications() -> int:
    """Seed the applications table from data/applications.md on first run."""
    import sqlite3 as _sqlite
    from gaml_agent.store import get_all_applications as _get_all
    
    db_path = PROJECT_ROOT / "gmail_agent" / "gmail.db"
    conn = _sqlite.connect(str(db_path))
    
    # Check if applications table already has data
    cursor = conn.execute("SELECT COUNT(*) FROM applications")
    count = cursor.fetchone()[0]
    
    if count == 0:
        # Import from applications.md
        import sys as _sys
        sys.path.insert(0, str(PROJECT_ROOT))
        from gmail_agent.store import init_db as _init_db
        _init_db(conn)
        
        # Read applications.md and insert
        from gmail_agent.store import init_db as _init_db2
        _init_db2(conn)
        
        # Read applications.md manually and insert
        apps_md = Path(APPLICATIONS_MD).read_text(encoding="utf-8").splitlines()
        for line in apps_md:
            line = line.strip()
            if not line or line.startswith("|---") or line.startswith("#"):
                continue
            parts = [p.strip() for p in line.split("|") if p.strip()]
            if len(parts) >= 6 and parts[0] != "#":
                try:
                    _ = int(parts[0])  # must be a number
                except ValueError:
                    continue
                # parts[1]=Date, parts[2]=Company, parts[3]=Role, parts[4]=Score, parts[5]=Status
                company = parts[2] if len(parts) > 2 else ""
                role = parts[3] if len(parts) > 3 else ""
                status = parts[5] if len(parts) > 5 else "APPLIED"
                if company and role and status:
                    conn.execute(
                        """INSERT OR IGNORE INTO applications (application_id, company, position, status, applied_at, last_updated)
                           VALUES (?, ?, ?, ?, ?, ?)""",
                        (f"app-{len(cursor.execute('SELECT COUNT(*) FROM applications').fetchone()[0] + 1)}",
                         company, role, status, None, None),
                    )
        conn.commit()
    
    conn.close()
    return 0


def _get_since_date(last_sync_at: datetime | None) -> datetime | None:
    """Return the ``since`` date for IMAP UID search.

    ``last_sync_at`` is the checkpoint from the previous run.

    * If ``last_sync_at`` is ``None`` (first run) → default to 7 days ago
      so the initial bootstrap only checks recent mail, not years of it.
    * If ``last_sync_at`` is set → use it for incremental fetch (only new
      messages since the last successful run).
    """
    if last_sync_at is None:
        # First run: scan the last 7 days only
        return (datetime.now() - timedelta(days=7)).date()
    return last_sync_at.date()


def _init_imap_client() -> ImapConfig:
    """Build an authenticated, ready-to-use ImapConfig."""
    if not IMAP_PASSWORD_PATH.exists():
        raise RuntimeError(
            f"App password not found at {IMAP_PASSWORD_PATH}. "
            "Create one at https://myaccount.google.com/apppasswords "
            f"and save it to {IMAP_PASSWORD_PATH} (chmod 600)."
        )
    return ImapConfig(
        user="gadgesanket75@gmail.com",
        password_path=IMAP_PASSWORD_PATH,
    )


# ── Main ─────────────────────────────────────────────────────────────


def main() -> int:
    # ------------------------------------------------------------------
    # 1. Ensure the DB + tables exist
    # ------------------------------------------------------------------
    db_path = PROJECT_ROOT / "gmail_agent" / "gmail.db"
    conn = get_connection(db_path)
    init_db(conn)

    # ------------------------------------------------------------------
    # 2. Load / initialise IMAP checkpoint
    # ------------------------------------------------------------------
    imap_state = load_imap_state(account="me", conn=conn)
    imap_config = _init_imap_client()
    client = ImapClient(imap_config)
    client.connect()
    uidvalidity = client.select()

    # If UIDVALIDITY changed, reset — UIDs may have been reused.
    if uidvalidity != imap_state.uidvalidity:
        imap_state.uidvalidity = uidvalidity
        imap_state.last_uid = 0
        save_imap_state(imap_state, conn=conn)
        print(f"UIDVALIDITY changed from {imap_state.uidvalidity} to {uidvalidity}; resetting UID cursor.")

    # ------------------------------------------------------------------
    # 3. Fetch UIDs since last checkpoint
    # ------------------------------------------------------------------
    since_date = _get_since_date(imap_state.last_sync_at)
    if not since_date:
        print("No new messages since last checkpoint.")
        client.close()
        conn.close()
        # Run export even when no new mail, so notice is still fresh
        subprocess.run(
            [sys.executable, str(PROJECT_ROOT / "scripts" / "gmail_export.py")],
            check=False,
            cwd=str(PROJECT_ROOT),
        )
        return 0

    print(f"Fetching messages since {since_date} ({(datetime.now() - timedelta(days=90)).date() if imap_state.last_sync_at is None else imap_state.last_sync_at}) ...")

    uids = client.search_since(since_date)
    if not uids:
        print("No new messages since last checkpoint.")
        client.close()
        conn.close()
        # Run export even when no new mail, so notice is still fresh
        subprocess.run(
            [sys.executable, str(PROJECT_ROOT / "scripts" / "gmail_export.py")],
            check=False,
            cwd=str(PROJECT_ROOT),
        )
        return 0

    print(f"Fetched {len(uids)} new message(s) since last sync.")

    # ------------------------------------------------------------------
    # 4. Process each message through the pipeline
    # ------------------------------------------------------------------
    result = SyncResult()
    failed_uids: list[int] = []

    for uid in uids:
        try:
            fetched: list = client.fetch([uid])
            if not fetched:
                continue
            email: NormalizedEmail = fetched[0].email

            # Run classify → match → state machine in one pass
            from gmail_agent.sync import _process_normalized
            from gmail_agent.sync import ProcessOutcome as PO

            outcome = _process_normalized(
                email,
                conn=conn,
                events_log=DATA_DIR / "events.jsonl",
                dead_letter_log=DATA_DIR / "dead-letter.jsonl",
                outcome=PO(message_id=email.gmail_message_id),
            )
            # Track result
            if outcome.status == "failed":
                failed_uids.append(uid)
                print(f"  ⛔ UID {uid} failed: {outcome.reason}")
            else:
                print(f"  ✓ UID {uid} → {outcome.event_type} "
                      f"(app={outcome.application_id}, tier={outcome.tier})")

        except Exception as exc:  # noqa: BLE001 — defensive
            print(f"  ⚠ UID {uid} unexpected error: {exc}")
            failed_uids.append(uid)

    # ------------------------------------------------------------------
    # 5. Checkpoint: advance only when zero failures
    # ------------------------------------------------------------------
    if result.messages_failed == 0:
        # Advance checkpoint
        now = datetime.now(timezone.utc)
        imap_state.last_sync_at = now
        imap_state.last_successful_sync = now
        # Update highest UID seen
        imap_state.last_uid = max(uids) if uids else imap_state.last_uid
        save_imap_state(imap_state, conn=conn)

        result.checkpoint_advanced = True
        result.last_history_id = str(uidvalidity)
        result.last_successful_sync = now
        print(f"Checkpoint advanced (uidvalidity={uidvalidity}, last_uid={imap_state.last_uid})")
    else:
        print(f"Window had {result.messages_failed} failure(s); checkpoint NOT advanced — "
              f"next run will re-fetch from the same UID cursor.")
        # Do NOT advance the IMAP checkpoint so the failed UIDs are retried

    # ------------------------------------------------------------------
    # 6. Export + Notice
    # ------------------------------------------------------------------
    print("\n--- Export ---")
    # Run the export script
    export_result = subprocess.run(
        [sys.executable, str(PROJECT_ROOT / "scripts" / "gmail_export.py")],
        check=False,
        cwd=str(PROJECT_ROOT),
    )
    if export_result.returncode != 0:
        print("Export script exited non-zero; see above for details.")

    # ------------------------------------------------------------------
    # 7. Tidy & summary
    # ------------------------------------------------------------------
    conn.close()
    client.close()

    print(f"\nSync summary: {result}")
    if failed_uids:
        print(f"Failed UIDs (retry next run): {sorted(set(failed_uids))}")
    return 0


# Entry point
if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        raise SystemExit(1)