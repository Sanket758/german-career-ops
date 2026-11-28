# Career-Ops Dashboard

The working surface for the career-ops pipeline: a ranked queue of evaluated
postings, a triage desk for decisions, and a tracker view that reads the same
`data/applications.md` the rest of the system uses.

## Run it

```bash
# from the repo root
npm run dashboard            # API + Vite dev server (localhost:5173)

# production build served by the API
npm --prefix dashboard run build
node dashboard/server/api.mjs            # http://127.0.0.1:3100
```

If `<repo>/.dashboard-token` exists, the API requires it. Set
`VITE_DASHBOARD_API_TOKEN` for the dev server, or put the token in
`localStorage.dashboard-api-token` for the built app.

Test/automation overrides (all optional): `DASHBOARD_TRACKER_FILE`,
`DASHBOARD_LOG_DIR`, `DASHBOARD_JOBS_FILE`, `DASHBOARD_LIVENESS_FILE`,
`DASHBOARD_ALLOWED_ORIGINS`, `API_PORT`. They keep a smoke test away from your
real tracker, logs and job history.

## What it reads

Everything is derived on every request; there is no second database.

| Source | What it contributes |
| --- | --- |
| `reports/*.md` | Holistic score, band, archetype, legitimacy, TL;DR, gaps, pre-score dimensions, keywords |
| `data/applications.md` | Status, notes, applied date, report/PDF links — source of truth |
| `data/daily-scans/*.results.json` | Location, posting age, provider |
| `data/job-descriptions/*.md` + `*-scores.json` | JD body and deterministic pre-score for roles not evaluated yet |
| `output/*` | Generated CVs and cover letters for the selected company |

A posting is the join of those files. Report numbers are not unique across
time, so a tracker row is matched by report filename or URL first, and only
then by company + role similarity.

## The screens

- **Queue** — every evaluated role, ranked by holistic score. Pre-scored roles
  never outrank evaluated ones. The ladder above the list plots the batch on the
  1–5 axis with the 4.0 apply line; each dot opens its posting. Filters cover
  score band, untriaged state, search and sort. **Select** enters multi-select:
  mark a batch applied / not relevant / no longer available, check liveness, or
  generate packages in one pass; every destructive bulk action asks first.
- **Applications** — every tracker row, grouped by sent / responding / closed.
  Quiet days are shown; rows past 30 days without a reply are flagged.
- **Scans** — latest scan, provider coverage, scan history, roles that only
  have a deterministic pre-score, and a workflow panel for running orchestrator
  phases.
- **Profile** — the profile the scoring reads, and the folders the dashboard
  reads from.

Selecting a row opens the detail panel: score, pre-score breakdown, gaps,
keywords, generated files, the full evaluation/JD, notes, and the triage
controls.

## Triage writes

The status control offers the three frequent decisions first:

| UI action | Canonical status | Note written |
| --- | --- | --- |
| Mark applied | `Applied` | `Applied via dashboard YYYY-MM-DD` |
| No longer available | `Discarded` | `No longer available` |
| Not relevant | `SKIP` | `Not relevant` |
| Move to … | `Evaluated`, `Responded`, `Interview`, `Offer`, `Rejected`, `Discarded` | — |

Writes go through `scripts/lib/tracker-store.mjs` with its advisory lock, using
the next row id above the current maximum. The dashboard never edits
`applications.md` itself. The first status change creates the row; later
changes update it in place. Bulk triage runs the same writer per posting and
returns a per-row result, so one locked row cannot silently swallow the batch.

`DASHBOARD_TRACKER_FILE` overrides the tracker path — used by tests and the E2E
sandbox so the real tracker is never touched.

## Posting liveness

`Check liveness` opens each posting in headless Chromium and classifies it:

| Result | Evidence | What the dashboard does |
| --- | --- | --- |
| `active` | visible Apply control, HTTP 200 | records it; never changes status |
| `expired` | HTTP 404/410, redirect to an error URL, explicit “no longer available” copy | shows a `closed` tag and offers **Mark closed** |
| `uncertain` | 401/403/429 access wall, sign-in page, timeout, or no Apply control | records the reason; never calls it closed |

Results are cached in `data/liveness.json` with the checked time. They are
evidence for a human decision, not an automatic tracker write. One job checks
up to 40 URLs sequentially (`MAX_LIVENESS_URLS`), using one browser.

## Package generation

`Generate package` builds the two files separately and never merges them:

- `output/cv-<company>-<date>.pdf`, copied from the curated PDF selected by
  `config/resume-source.yml` (`computer_vision`, `ai_cv_agentic`,
  `software_engineer`, `python_software_ai`, `data_annotation`, or the master
  PDF). The dashboard never re-renders `cv.md`; a missing source PDF is an
  error with a `bash build_resume.sh` hint, not a substitute CV.
- `output/cover-letter-<company>-<date>.pdf` only when a matching, already
  humanized draft exists in `output/cover-letter-*.md`. The draft's company and
  `**Position:**` header must match the posting; the renderer then runs
  `lint-style-guide.mjs`. If no draft matches, the package is CV-only and says so
  — **the dashboard does not write candidate prose**.

After a successful CV copy, an existing tracker row's PDF cell is updated. An
untriaged posting never becomes a tracker row just because a PDF exists. A
package job accepts up to 10 postings (`MAX_PACKAGES`) and renders cover letters
sequentially to respect the one-Playwright-at-a-time rule.

## Workflow phases

The Scans panel can run one `workflow-orchestrator.mjs` phase at a time:
`init`, `preflight`, `scan`, `triage`, `liveness`, `readiness`, `status` or
`finalize`. `record` and `pdf` are intentionally not exposed — they need
agent-written prose and produce application artefacts. The run ID must match
`[A-Za-z0-9][A-Za-z0-9_-]{0,63}`; `init` may leave it blank to auto-generate one,
every other phase requires it.

Dry run is **on by default** and is set when `init` creates the run's manifest;
later phases inherit that setting, so toggling it afterwards does not rewrite
the manifest. A phase runs as a tracked job with live logs and can be cancelled
(kill signal to the child process). Workflow jobs share the serial queue, so
they never interleave their writes with other browser jobs.

## Local folders

The browser cannot open a local folder, so the server does it with
`xdg-open` / `open` / `explorer`. Only paths inside `reports/`, `output/`,
`data/job-descriptions/` and `data/daily-scans/` are eligible. Every action also
returns the relative path, which the UI copies when no desktop session is
available.

## Keyboard

`j` / `k` move the selection, `Enter` opens it, `a` marks applied, `x` marks
not relevant, `u` marks no longer available, `o` opens the posting, `r` reveals
the report, `/` focuses search, `Esc` closes the detail panel.

## Background jobs, logs and agent diagnostics

Portal scans (`Run scan`) and workflow phases run in the same serial queue as
browser work (`server/lib/jobs.mjs`), so they carry progress, logs, cancellation
and a status that survives an API restart. `POST /api/scan` keeps its
`{ status, message }` response and adds `job`.

Browser work runs in one serial queue (`server/lib/jobs.mjs`). The UI polls
`GET /api/jobs/:id`; the monitor shows progress, the last log lines, the exact
error code and hint, and copies a diagnostics block. The last 50 job summaries
survive an API restart; a job that was running when the process died is marked
`SERVER_RESTARTED` with a retry hint.

Every API request and job transition writes one JSON line to
`data/logs/dashboard-YYYY-MM-DD.jsonl` (override with `DASHBOARD_LOG_DIR`).
Secrets — anything whose key matches token/secret/password/authorization/api-key/
cookie/session — are redacted. Debug-level records stay in the file; warnings
and errors also print to the API terminal.

`GET /api/debug` returns the request id, runtime, file checks, counts, liveness
summary, recent jobs, last 50 log records and actionable hints. `GET
/api/debug/bundle` renders the same as a Markdown bundle; the Profile screen has
**Copy AI debug bundle** and **Download bundle** for pasting into an agent.

## Server

`server/api.mjs` is the entry point; `server/lib/` holds the readers, jobs and
the single writer:

```
server/
├── api.mjs              routes, CORS/auth, static build
└── lib/
    ├── reports.mjs      report → posting fields
    ├── postings.mjs     joins reports + tracker + scans + output + liveness
    ├── mutations.mjs    single/bulk status, notes, PDF cell writes
    ├── packages.mjs     separate CV + existing humanized cover-letter PDFs
    ├── liveness.mjs     conservative Playwright classifier + cache
    ├── jobs.mjs         one serial background queue, persisted summaries
    ├── log.mjs          JSONL logs, redaction, request ids, agent errors
    ├── reveal.mjs       whitelisted xdg-open / open / explorer
    ├── markdown.mjs     table/field helpers
    └── paths.mjs        project roots, tracker override
```

Endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/postings` | ranked postings + counts |
| GET | `/api/postings/:id/document` | evaluation or JD markdown |
| POST | `/api/postings/:id/status` · `/notes` · `/reveal` | single triage, notes, open file |
| POST | `/api/postings/bulk/status` | confirmed batch triage |
| POST | `/api/postings/:id/liveness` | check one posting |
| POST | `/api/liveness` | check up to 40 selected postings |
| POST | `/api/postings/:id/package` | build one CV (+ cover letter if a draft matches) |
| POST | `/api/packages` | build up to 10 packages |
| GET | `/api/jobs` · `/api/jobs/:id` · POST `/api/jobs/:id/cancel` | job queue |
| GET | `/api/debug` · `/api/debug/bundle` · `/api/logs` | agent diagnostics |
| GET | `/api/scans` · `/api/profile` · `/api/output-files`; POST `/api/scan` | existing reads/actions |

The server binds to `127.0.0.1`. CORS is an explicit origin allowlist; when a
token is configured every `/api` route except `/api/health` requires it.

## Checks

```bash
npm --prefix dashboard run typecheck
npm --prefix dashboard run test:api     # 35 parser, cache, mutation, package, workflow, liveness and log tests
npm --prefix dashboard run test:e2e     # 11 Playwright tests in a throwaway sandbox
```

Known limits: liveness needs network access and a signed-out browser context, so
LinkedIn/Cloudflare pages are often `uncertain` — that is deliberate. Package
generation does not author a cover letter; it only renders an existing humanized
draft. The CV is the current master CV (not rewritten per posting). If the
application photo policy changes, update the generator flags rather than this
module.

The design follows the `data-terminal` direction: true-neutral dark surfaces,
one accent line for selection, colour only on data and status, Public Sans with
JetBrains Mono for scores and dates.
