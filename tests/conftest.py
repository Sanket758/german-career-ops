"""Test-wide isolation for Gmail runtime logs.

Production defaults point at ``<repo>/logs/*.jsonl``; tests must not leave
runtime artifacts in the worktree. Redirect the default log paths to each
test's ``tmp_path`` unless a test passes explicit paths.
"""

from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def isolated_gmail_logs(tmp_path, monkeypatch):
    import integrations.gmail.agent.sync as sync_mod

    def _paths(events_log, dead_letter_log):
        return (
            events_log or tmp_path / "events.jsonl",
            dead_letter_log or tmp_path / "dead-letter.jsonl",
        )

    monkeypatch.setattr(sync_mod, "_log_paths", _paths)
