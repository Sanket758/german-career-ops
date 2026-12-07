"""TSV tracker-addition writer and shared burn-list helpers."""

import csv
from pathlib import Path

import pytest

from integrations.gmail.agent.burn_list import (
    get_burned_companies,
    is_company_burned,
    load_burn_list,
    make_burn_entry,
    normalize_company,
    save_burn_list,
)
from integrations.gmail.agent.tracker_additions import (
    FIELDS,
    write_tracker_addition,
    write_tracker_additions,
)

_ROW = {
    "num": 42,
    "date": "2026-11-26",
    "company": "Acme GmbH",
    "role": "Data Engineer",
    "status": "REJECTED",
    "score": "3.5/5",
    "notes": "Synced from Gmail",
}


def test_writer_produces_nine_canonical_columns(tmp_path):
    additions = tmp_path / "tracker-additions"
    path = write_tracker_addition(
        _ROW, additions_dir=additions, filename="gmail-test.tsv"
    )
    assert path.exists()
    line = path.read_text(encoding="utf-8").strip()
    cells = line.split("\t")
    assert len(cells) == len(FIELDS) == 9
    assert cells[0] == "42"
    assert cells[4] == "Rejected"  # canonical states.yml label, not REJECTED
    assert cells[5] == "3.5/5"
    # No direct tracker write: only the TSV exists.
    assert not (tmp_path / "applications.md").exists()


def test_writer_rejects_bad_rows(tmp_path):
    with pytest.raises(ValueError):
        write_tracker_addition(
            {k: v for k, v in _ROW.items() if k != "role"},
            additions_dir=tmp_path,
        )
    with pytest.raises(ValueError):
        write_tracker_addition({**_ROW, "num": 0}, additions_dir=tmp_path)


def test_writer_accepts_single_row_or_list(tmp_path):
    one = write_tracker_additions(_ROW, additions_dir=tmp_path)
    assert len(one) == 1
    many = write_tracker_additions([_ROW, {**_ROW, "num": 43}], additions_dir=tmp_path)
    assert len(many) == 2
    assert len(list(tmp_path.glob("*.tsv"))) == 3


def test_burn_helpers_round_trip_and_dedupe(tmp_path):
    burn_path = tmp_path / "burn-list.tsv"
    assert load_burn_list(burn_path) == []
    entry = make_burn_entry("Acme GmbH", "Engineer", "2026-11-26", "Rejected")
    assert entry["earliest_reapply"] == "2027-05-25"
    save_burn_list([entry], burn_path)

    loaded = load_burn_list(burn_path)
    assert len(loaded) == 1
    assert is_company_burned("Acme", loaded)
    assert get_burned_companies(loaded) == {"acme"}
    with open(burn_path, encoding="utf-8") as fh:
        assert fh.readline().strip().split("\t") == [
            "company", "rejection_date", "role", "reason", "earliest_reapply",
        ]


def test_bridge_queues_tsv_instead_of_writing_tracker(monkeypatch, tmp_path):
    import integrations.gmail_bridge as bridge

    upstream = tmp_path / "applications.csv"
    tracker = tmp_path / "applications.md"
    tracker.write_text(
        "| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n"
        "|---|---|---|---|---|---|---|---|---|\n"
        "| 1 | 2026-01-01 | Existing | Engineer | 3.0/5 | Applied | ❌ | N/A | old |\n",
        encoding="utf-8",
    )
    with open(upstream, "w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(
            fh,
            fieldnames=["Date", "Role", "Company", "Status", "Notes"],
        )
        writer.writeheader()
        writer.writerow(
            {
                "Date": "2026-11-26",
                "Role": "Data Engineer",
                "Company": "NewCo GmbH",
                "Status": "Applied",
                "Notes": "Gmail",
            }
        )

    monkeypatch.setattr(bridge, "UPSTREAM_APPS_CSV", upstream)
    monkeypatch.setattr(bridge, "DE_APPS_MD", tracker)
    captured = []

    def _record(rows, **kwargs):
        captured.extend(rows)
        return [tmp_path / "queued.tsv"]

    monkeypatch.setattr(bridge, "write_tracker_additions", _record)
    before = tracker.read_text(encoding="utf-8")

    assert bridge.sync_upstream_to_de_tracker() == 1
    assert len(captured) == 1
    assert captured[0]["company"] == "NewCo GmbH"
    assert captured[0]["status"] == "Applied"
    assert tracker.read_text(encoding="utf-8") == before
