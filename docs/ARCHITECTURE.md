# Architecture

German Career Ops combines configurable job discovery, job-description review, application tracking, and optional document workflows.

```text
User configuration + job sources
              │
              ▼
     Scan and fetch descriptions
              │
              ▼
   Evaluate and prepare documents
              │
       ┌──────┴──────┐
       ▼             ▼
   Reports       Tracker inputs
                       │
                       ▼
               Integrity utilities
                       │
                       ▼
              Local dashboard
```

## Components

- `config/` and `templates/` provide examples for local profile, resume-source, portal, and status configuration.
- `scripts/` contains source scanners, job-description fetching, workflow orchestration, diagnostics, and tracker integrity utilities.
- `modes/` provides reusable instructions for evaluation and related workflows.
- `batch/` supports batch evaluation and tracker additions.
- `dashboard/` presents local scan, report, and tracker data.
- `resume/` contains an optional CV builder and German CV review checker.

## Data ownership

Profile settings, resume facts, scans, reports, tracker entries, and generated documents are user-owned local data. Shared code should use examples and avoid candidate-specific assumptions. See [Data Contract](DATA_CONTRACT.md).

## Tracker integrity

Never add tracker rows by directly editing the application table. Use the documented TSV addition flow and integrity scripts. The scripts normalize status values, detect duplicates, merge additions, and verify the resulting tracker.
