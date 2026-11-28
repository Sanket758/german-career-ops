# Architecture

## System Overview

```
                    ┌─────────────────────────────────┐
                    │      OpenCode agent (primary)    │
                    │  reads AGENTS.md + modes/*.md    │
                    └──────────┬──────────────────────┘
                               │
            ┌──────────────────┼──────────────────────┐
            │                  │                       │
     ┌──────▼──────┐   ┌──────▼──────┐   ┌───────────▼────────┐
     │ Single Eval  │   │ Portal Scan │   │   Workflow /       │
     │ (oferta /    │   │  (scan.md)  │   │   Pipeline inbox   │
     │  auto-pipe)  │   │             │   │  (orchestrator)    │
     └──────┬──────┘   └──────┬──────┘   └───────────┬────────┘
            │                  │                       │
            │           ┌──────▼──────┐          ┌────▼──────┐
            │           │ pre-score + │          │ sequential │
            │           │ hard gates  │          │ URL queue  │
            │           └─────────────┘          └────┬──────┘
            │                                          │
     ┌──────▼──────────────────────────────────────────▼──────┐
     │                    Output Pipeline                      │
     │  ┌──────────┐  ┌────────────┐  ┌───────────────────┐  │
     │  │ Report.md│  │ 2 separate │  │ 9-column TSV      │  │
     │  │ (A–F + G) │  │ PDFs (CV + │  │ (merge-tracker)   │  │
     │  │  + YAML  │  │  letter)   │  │                   │  │
     │  └──────────┘  └────────────┘  └───────────────────┘  │
     └────────────────────────────────────────────────────────┘
                               │
                    ┌──────────▼──────────┐
                    │  data/applications.md │
                    │  (canonical tracker)  │
                    └──────────────────────┘
```

Browser work uses the logged-in Brave window over CDP `127.0.0.1:9222` (current
LinkedIn driver: `scripts/linkedin_apply_new_ui.mjs`). Browser steps are sequential:
the browser instance is shared and 2+ agents must never use it in parallel.

## Evaluation Flow (Single Offer)

1. **Input**: User pastes JD text or URL
2. **Extract**: browser snapshot → WebFetch → WebSearch (LinkedIn is browser-only)
3. **Pre-score**: `npm run score:jd -- --jd=<file> --json` or orchestrator `prescore`;
   hard gates from `config/profile.yml → hard_skips` run before Block A
4. **Classify**: detect archetype from `modes/_profile.md` / `config/profile.yml`
5. **Evaluate**: blocks A–F + Block G (posting legitimacy), plus a Machine Summary
   YAML block (score evidence, confidence, prescore, work auth, Blue Card)
6. **Score**: one holistic 1–5 judgment — never an average of report blocks, the
   requirement table, or the advisory `triageScore`
7. **Report**: save as `reports/{next}-<company>-<date>.md` with `**Score:** N/5`
8. **PDFs**: two separate files — `output/cv-<company>-<date>.pdf` and
   `output/cover-letter-<company>-<date>.pdf`. Cover-letter bodies get a local
   de-AI pass by the agent (no humanizeai.pro) and are linted before rendering. CVs come from the
   configured v6 ATS-gated variants; never merge them with the letter
9. **Track**: write a 9-column TSV to `batch/tracker-additions/`, then run the
   integrity order (`verify → normalize → dedup → merge → verify`). Never hand-edit
   `data/applications.md`; never auto-submit.

## Batch Processing

```
batch-input.tsv    →  batch-runner.sh  →  sequential workers
(id, url, source)     (orchestrator)       (self-contained prompt)
                           │
                    batch-state.tsv
                    (tracks progress)
```

Workers receive `batch/batch-prompt.md` as context and produce a report, separate
PDFs and a tracker TSV line. Browser work is never parallelized; non-browser
analysis may be batched by the orchestrator with state, retries and resume.

## Data Flow

```
cv.md                    →  Evaluation context + lint/render truth
config/resume-source.yml →  Master text + targeted PDF resolution
article-digest.md        →  Proof points for matching
config/profile.yml       →  Candidate identity, gates, location policy
modes/_profile.md        →  User archetypes, narrative, negotiation
portals.yml              →  Scanner configuration (Germany-only filters)
templates/states.yml     →  Canonical status values
templates/cv-template.html → Legacy layout reference (not the production renderer)
```

## File Naming Conventions

- Reports: `{###}-{company-slug}-{YYYY-MM-DD}.md` (3-digit zero-padded)
- PDFs: `cv-<company>-<date>.pdf` and `cover-letter-<company>-<date>.pdf`
- Tracker TSVs: `batch/tracker-additions/{###}-{company-slug}-{YYYY-MM-DD}.tsv`

## Pipeline Integrity

Scripts maintain data consistency (run in this order):

| Script | Purpose |
|--------|---------|
| `verify-pipeline.mjs` | Health check: statuses, duplicates, links |
| `normalize-statuses.mjs` | Maps status aliases to canonical values |
| `dedup-tracker.mjs` | Removes duplicate entries by company+role |
| `merge-tracker.mjs` | Merges batch TSV additions into `applications.md` |
| `verify-pipeline.mjs` | Final health check |
| `cv-sync-check.mjs` | Read-only setup consistency check |

## Dashboard

The `dashboard/` directory is a React (Vite) front end with an Express API that
visualizes the pipeline. It reads `data/applications.md` and the reports; it is not
a Go TUI and does not write the tracker directly.
