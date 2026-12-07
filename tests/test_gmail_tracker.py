"""Regression tests for scripts/gmail_tracker.py checkpoint accounting.

The IMAP driver must NOT advance ``save_imap_state`` when any UID in the
window failed. Before the fix, ``result.messages_failed`` was never
incremented, so the guard at the checkpoint always saw zero failures and
silently skipped failed mail on subsequent runs.
"""

import importlib.util
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

import integrations.gmail.agent.sync as sync_mod
from integrations.gmail.agent.models import ImapState

_TRACKER_PATH = Path(__file__).resolve().parent.parent / "scripts" / "gmail_tracker.py"


def _load_tracker():
    spec = importlib.util.spec_from_file_location("gmail_tracker_under_test", _TRACKER_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class _FakeImapClient:
    def __init__(self, uids=(1, 2, 3)):
        self.uids = uids

    def connect(self):
        return None

    def select(self):
        return 7  # matches ImapState.uidvalidity → no reset

    def search_since(self, since):
        return list(self.uids)

    def fetch(self, uids):
        return [
            SimpleNamespace(email=SimpleNamespace(gmail_message_id=f"uid-{uid}"))
            for uid in uids
        ]

    def close(self):
        return None


def _patch_common(monkeypatch, tracker, state, tmp_path, *, saved):
    conn = sqlite3.connect(tmp_path / "tracker-test.db")
    monkeypatch.setattr(tracker, "get_connection", lambda path: conn)
    monkeypatch.setattr(tracker, "init_db", lambda c: None)
    monkeypatch.setattr(tracker, "load_imap_state", lambda account, conn: state)
    monkeypatch.setattr(tracker, "_init_imap_client", lambda: object())
    monkeypatch.setattr(tracker, "ImapClient", lambda config: _FakeImapClient())
    monkeypatch.setattr(tracker, "save_imap_state", lambda s, conn: saved.append(s))
    monkeypatch.setattr(tracker, "DATA_DIR", tmp_path)
    monkeypatch.setattr(
        tracker.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=0)
    )
    return conn


def _fake_process(failed_id):
    def process(email, conn, events_log, dead_letter_log, outcome):
        if email.gmail_message_id == failed_id:
            outcome.status = "failed"
            outcome.reason = "forced test failure"
        return outcome

    return process


def test_failed_uid_does_not_advance_imap_checkpoint(monkeypatch, tmp_path):
    tracker = _load_tracker()
    state = ImapState(
        account="me",
        uidvalidity=7,
        last_uid=10,
        last_sync_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    saved = []
    conn = _patch_common(monkeypatch, tracker, state, tmp_path, saved=saved)
    monkeypatch.setattr(sync_mod, "_process_normalized", _fake_process("uid-2"))
    try:
        assert tracker.main() == 0
        # One UID failed → no checkpoint write at all.
        assert saved == [], "checkpoint advanced despite a failed UID"
        assert state.last_uid == 10
        assert state.last_successful_sync is None
    finally:
        conn.close()


def test_all_uids_succeed_advances_imap_checkpoint(monkeypatch, tmp_path):
    tracker = _load_tracker()
    state = ImapState(
        account="me",
        uidvalidity=7,
        last_uid=10,
        last_sync_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    saved = []
    conn = _patch_common(monkeypatch, tracker, state, tmp_path, saved=saved)
    monkeypatch.setattr(sync_mod, "_process_normalized", _fake_process("no-such-uid"))
    try:
        assert tracker.main() == 0
        assert len(saved) == 1
        assert saved[0].last_uid == 3
        assert saved[0].last_successful_sync is not None
    finally:
        conn.close()
