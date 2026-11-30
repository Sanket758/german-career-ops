# AGENTS — career-ops

For all agents no 1 thing to do on session start is to use /brain skill + vault-search mcp tool to gain the memory of previous sessions

This file captures high-signal guidance for future OpenCode sessions. Every line below answers: "Would an agent likely miss this without help?"

## Harness — OpenCode is the harness of record

- **OpenCode is the primary harness.** `CLAUDE.md` and `GEMINI.md` are the other
  harnesses' entry points; `AGENTS.md` is canonical and wins when they disagree.
- ECC is installed **trimmed** for this repo, not as the full bundle:
  `~/.config/opencode/skills/` holds the ~30 always-on skills,
  `~/.config/opencode/skills-library/` holds the remaining ~290 as **on-demand
  references** (read `<skill>/SKILL.md` when the domain comes up; they do not
  load by themselves). Restoring one: `mv ~/.config/opencode/skills-library/<skill> ~/.config/opencode/skills/`.
- The Claude Code copy of ECC was removed on 2026-10-20 so there is one surface
  to update, not two. The ECC **source** stays at `~/.claude/plugins/marketplaces/ecc`
  — that is where `install-apply.js` / `uninstall.js` live.
- Re-apply or update the surface with the pinned config in `ecc-install.json`
  (target `opencode`):

  ```bash
  node ~/.claude/plugins/marketplaces/ecc/scripts/install-apply.js \
    --target opencode --config ecc-install.json --enable-hooks
  ```

  The config pins the module list, so an update does **not** re-expand the
  always-on set. Do not run the installer without `--config` here: the default
  target is `claude` and the full profile would re-add all 300+ skills.

## Setup

```bash
# 1. Install
git clone https://github.com/santifer/career-ops.git
cd career-ops && npm install

# 2. Install Playwright (required for browser workflows and PDF generation)
npx playwright install chromium

# 3. Validate prerequisites
npm run doctor
# → must show all checks passing

# 4. Create your private project inventory
# The command checks for GitHub CLI, guides the user through installation and
# authentication, then writes data/github-project-inventory.md.
npm run github:inventory

# 5. Configure profile
cp config/profile.example.yml config/profile.yml
# → edit with your details (name, location, target roles, comp, visa)

# 6. Configure portals
cp templates/portals.example.yml portals.yml
# → customize companies/queries to scan
```

## Required Files

- `config/resume-source.yml` — user-owned resume source; the bundled example is used when no override exists
- `data/github-project-inventory.md` — generated user-owned GitHub project inventory
- `config/profile.yml` — must be filled in before running pipeline
- `portals.yml` — must exist before `npm run scan`

## GitHub Inventory Onboarding

If `data/github-project-inventory.md` is missing, follow [docs/agent-workflows/github-inventory.md](docs/agent-workflows/github-inventory.md). Check GitHub CLI status (`gh auth status`), guide the user through terminal authentication (`gh auth login`), and run `npm run github:inventory`. Never request or paste GitHub credentials into chat.

## Pipeline Integrity — Script Execution Order

Always run in this order (never skip or reorder):

1. **`npm run doctor`** — validate prerequisites
2. **`node scripts/verify-pipeline.mjs`** — health check (statuses, duplicates, report links, score format, row format)
3. **`node scripts/normalize-statuses.mjs`** — normalize all statuses to canonical values
4. **`node scripts/dedup-tracker.mjs`** — deduplicate entries
5. **`node scripts/merge-tracker.mjs`** — merge batch tracker additions

> **Never edit `applications.md` directly** to add new entries. Write TSV files in `batch/tracker-additions/` and run `merge-tracker.mjs` to handle the merge.

## Update Check

On first message of each session:

```bash
node scripts/update-system.mjs check
```

- `update-available` → tell the user and ask if they want to apply (`apply` rolls forward, `rollback` rolls back)
- `up-to-date` → say nothing
- `dismissed` → say nothing

## Key Directories

| Directory | Purpose |
|---|---|
| `data/` | User data (gitignored) — tracker, session state, and GitHub inventory |
| `reports/` | Evaluation reports (gitignored) |
| `output/` | Generated cover letters and application exports (gitignored) |
| `batch/tracker-additions/` | New entries TSVs — merged into applications.md via merge-tracker.mjs |
| `batch/merged/` | Processed TSVs moved after merge |
| `modes/` | Evaluation modes and archetypes; `_shared.md` = system, `_profile.md` = user customization |
| `config/` | profile.yml (user data), profile.example.yml (template) |
| `templates/` | portals.example.yml and states.yml |

## Playwright Location

Playwright is installed locally within the `.career-ops-env` virtual environment (UV Python) for browser workflows and cover letters. Resume PDFs are built externally.

## Resume PDFs

Resume PDFs are built with `bash build_resume.sh` after the user creates their own resume YAML data, or through an explicitly configured external source.

## Application Packages — separate PDFs, locally de-AI'd prose

Rules the user set on 2026-10-30, updated 2026-11-27: **humanizeai.pro is removed
from the workflow.** Do not load `humanize-browser`, do not call `humanize.mjs`,
do not visit humanizeai.pro, and do not use any external rewriting service.

1. **Never merge the CV and the cover letter into one `pkg-*.pdf`.** Deliver two
   separate files: `output/cv-<company>-<date>.pdf` and
   `output/cover-letter-<company>-<date>.pdf`. (The old
   `generate-application-package.mjs` merge step is legacy; do not reuse it.)
2. **The agent writes candidate-facing prose directly, in plain native English
   (or German for a German JD), then does a local de-AI pass.** No orchestrator
   `humanize` phase and no external site. Short sentences, specific evidence,
   no filler, no corporate-speak; at most two story sentences per letter.
   Reassemble the metadata header and add
   `<!-- hand-written-approved: YYYY-MM-DD -->`, then call `record` with
   `--hand-written-approved`.

   The letter must still pass
   `node scripts/lint-style-guide.mjs output/cover-letter-<...>.md --cv=cv.md --tag`
   (banned phrases, numerals traceable to `cv.md`, current header date) before it
   becomes a PDF.

## Code RED Status

The system is in "CODE RED" mode (per brain hot.md): full-time job search only, Masters ends 28 Aug 2026, full-time authorized Germany-wide, junior/mid level, €50-65K target. Any agent session should first run `node scripts/update-system.mjs check` and validate prerequisites with `npm run doctor`.

## Location Policy (2026-11-26 — Germany only)
The user holds a **German residence permit only**. Consider roles in Germany
only. Roles outside Germany (including "Remote, Global" / EMEA / APAC) are a
**hard gate**: consider them only when the JD/company explicitly states visa
sponsorship, or the posting comes from a source listed in
`config/profile.yml → visa_sponsorship_sources` (that list is for
visa-sponsorship-only websites). Non-German locations in `portals.yml` are
**commented out, not deleted**. Do not re-add them.

## Scan URL contract (2026-11-26)
The scanner owns the posting URL from the ATS payload. `planScan` rejects any job
without a valid `http(s)` URL (`reason: 'url'`); `scan.mjs` prints the URL on every
New-roles line and real runs write `data/daily-scans/<date>.results.json`.
**Never reconstruct URLs by matching titles** — that produced false apply links.
Workflow triage discards URL-less items immediately. Posting age is a scoring
factor (`freshness`: ≤7d +0.3, ≤30d +0.1, ≤90d −0.3, >90d −1.0).

## Discovery source — startupmap.one (2026-11-26)
`scripts/lib/startupmap.mjs` reads startupmap.one's unauthenticated `/api/jobs`
(~16.5k roles, ~3k tagged Germany) and feeds it through the same
`planScan`/digest/pipeline path as a career page. Opt out with
`--no-startupmap`; run it alone with `--source startupmap`. Payloads cache in
`data/cache/startupmap/` (`cache_hours`, `--refresh`). The source records a
`scrape_method` per row (`ats:ashby`, `ats:greenhouse`, `ats:personio`, `httpx`,
`playwright`); rows with no method and URLs shared by several titles are
dropped — those are careers landing pages, not postings. `boardRoot()` derives
a startup's careers URL from its posting host, so any digest row can be promoted
straight into `tracked_companies`.

## JD fetch — scan rows carry no body (2026-11-26)
The aggregator indexes titles and links only, so scoring must not start from
`results.json` alone. `npm run jds:fetch` (`scripts/fetch-jds.mjs`) reads a
daily-scan results file and writes `data/job-descriptions/<Company>_<Title>_<date>.md`
with the archive's YAML frontmatter plus the resolved body. `scripts/lib/jd-fetch.mjs`
prefers the ATS description field (greenhouse/ashby/workable APIs), then the page's
schema.org `JobPosting` JSON-LD, then `<main>` text; greenhouse `content` arrives
HTML-escaped and is decoded first. `--score` adds a deterministic pre-score and
writes `<date>-scores.json`. Files under `MIN_USEFUL_CHARS` (800) are flagged weak —
those are application forms or JS-only pages, and scoring them is low-confidence.

## Historical reports (2026-11-26 flush)
Reports, generated packages and daily scans dated before 2026-11-26 were moved
to `/home/sanket758/Projects/german-career-ops-archive-20261126/`. Only reports
from today onwards belong in `reports/`, `output/` and `data/daily-scans/`.

## CV Photo Policy (from brain)

- **Tech CVs**: Photo OFF — AGG/GDPR make it legal+optional; tech culture is photo-optional
- **Mittelstand/financial apps**: Photo can be kept for future use
- The 4 pending German CVs had photos removed and were regenerated photo-free into /tmp; PDFs need to be re-generated into output/

## LinkedIn Apply — current Easy Apply workflow

- **First read:** [the new UI operator runbook](docs/brain/runbooks/linkedin-uk-easyapply-new-ui.md). It is the operational source for the current LinkedIn UI, profile-derived answers, low-fit rules, CDP recovery, questionnaire, and tracker history.
- **Current driver:** `scripts/linkedin_apply_new_ui.mjs` attaches to the logged-in Brave session at CDP `127.0.0.1:9222`. Do not use `scripts/linkedin_batch_apply.mjs` for the current LinkedIn UI; it targets the retired DOM.
- Use `scripts/linkedin_apply_questionnaire.mjs` and `data/linkedin-apply-questions.html` for genuinely unknown required/personal questions. The driver opens the page after normal completion, dry run, attach failure, or Ctrl-C.
- Before answering, read `modes/_profile.md`, `config/profile.yml`, `data/Resume_Sanket_Gadge96.txt`, `data/Resume_Sanket_Gadge.txt`, and `data/linkedin-apply-answers.json`. Infer zero years for experience domains absent from the profile. Skip roles centered on unsupported specialties such as service engineering, outside broadcast/live production, and medical imaging/devices; do not ask the user obvious questions answered by these sources.
- Submission is authorized for the active UK campaign. Submit only by clicking a recognized **Submit application** button on the review page and verify LinkedIn's confirmation state. Never treat Exit/Close/Discard as a progression control. Do not withdraw or contact employers without the user's direction.
- Campaign checkpoint (2026-11-11): 37 confirmed submissions (17 UK prior + 20 multi-geo AI/CV submissions #165–#184). Current max row: #184.
- **Multi-Geo Search**: LinkedIn ignores comma-separated `geoId` parameters in URLs; the driver iterates over each target `geoId` individually.
- **CDP Timeout Recovery**: If `connectOverCDP` times out at 60s, a hung or crashed tab is blocking CDP. Inspect `http://127.0.0.1:9222/json/list` and close the hung tab target with `curl http://127.0.0.1:9222/json/close/<targetId>`. Do not kill the user's running Brave session unless all windows closed.

### Legacy Germany bot (historical; not the current UI)

`scripts/linkedin_batch_apply.mjs` and its Chrome-profile instructions were verified against an older LinkedIn DOM in August 2026. Do not use that bot for the current `jobs/search-results` / `[data-testid='dialog']` UI.

### Tracker pipeline (never edit applications.md directly)

After adding TSVs, run in order: `npm run doctor` → `node scripts/verify-pipeline.mjs` → `node scripts/normalize-statuses.mjs` → `node scripts/dedup-tracker.mjs` → `node scripts/merge-tracker.mjs`. Choose a TSV row ID above the current maximum; the merge script treats column 1 as a tracker row ID. Current max: #184. Dedup/merge preserve distinct LinkedIn postings when their job IDs differ.

## Dashboard (redesigned 2026-11-27)

The dashboard is a read-only view over the pipeline's artefacts plus one safe
writer. It does **not** keep a second database: reports, the tracker, daily
scans, JD archives and `output/` are joined on every request.

```bash
npm run dashboard            # API + Vite dev server
npm run dashboard:build      # production bundle; then node dashboard/server/api.mjs
```

- **Source of truth:** `reports/*.md` for evaluations, `data/applications.md`
  for status, `data/daily-scans/*.results.json` for location/age/provider,
  `data/job-descriptions/` for un-evaluated JDs, `output/` for packages.
- **Writes:** statuses and notes only through `scripts/lib/tracker-store.mjs`;
  the first triage creates the tracker row, later changes update it in place.
  Do not add a second writer.
- **Tests never touch the real tracker:** `DASHBOARD_TRACKER_FILE` overrides
  the path, and the Playwright suite boots from `/tmp/opencode/jobtrackr-e2e`.
- **Local folders:** `POST /api/postings/:id/reveal` is whitelisted to
  `reports/`, `output/`, `data/job-descriptions/` and `data/daily-scans/`; it
  uses `xdg-open`/`open`/`explorer` and returns the path as a fallback.
- **Bulk triage:** `POST /api/postings/bulk/status` runs the same per-row
  writer; the Queue's Select mode confirms before applying. Keep it that way —
  never batch-write the markdown table directly.
- **Liveness:** `POST /api/liveness` runs a serial headless-Chromium job and
  caches evidence in `data/liveness.json`. `active` / `expired` / `uncertain`;
  access walls and timeouts are always `uncertain`, never auto-"closed". It never
  changes a status by itself.
- **Packages:** `POST /api/packages` copies the curated PDF chosen from
  `config/resume-source.yml` to `output/cv-<company>-<date>.pdf`, plus
  `output/cover-letter-<company>-<date>.pdf` only when a matching, already
  humanized `output/cover-letter-*.md` draft exists (company + **Position:**
  must match). Never merge the two PDFs, never re-render `cv.md`, and never let
  the job generate prose.
- **Jobs + logs:** browser work runs one at a time (`server/lib/jobs.mjs`);
  structured JSONL logs live in `data/logs/`, secrets are redacted, and
  `GET /api/debug` / `/api/debug/bundle` are the agent-facing diagnosis path.
  Every API response carries `X-Request-Id`.
- **Workflow phases:** the Scans panel runs one `workflow-orchestrator.mjs`
  phase at a time (`init`, `preflight`, `scan`, `triage`, `liveness`,
  `readiness`, `status`, `finalize`) through `POST /api/workflow` as a tracked,
  cancellable job. `record` and `pdf` are deliberately not exposed. Dry-run is
  on by default and is fixed by `init`'s manifest; later phases inherit it.
- **Checks:** `npm --prefix dashboard run typecheck`, `test:api` (35 Node tests)
  and `test:e2e` (11 Playwright tests).
- **Design:** `data-terminal` direction; Public Sans + JetBrains Mono; colour
  only on scores/status. See `dashboard/README.md`.

## Visual QA — use `vqa` (2026-11-28)

Use the `vqa` CLI (`~/.local/bin/vqa`) for every screenshot/image review. Do
**not** use local vision models or vision QA subagents: they make the user's
laptop too hot. `vqa` supports two hosted providers with the same JSON output:

```bash
vqa --pretty <image> "<specific question>"          # Gemini (default)
vqa --provider nim --pretty <image> "<question>"    # NVIDIA NIM fallback
vqa --nim <image> "<question>"                      # shortcut
vqa <img1> <img2> "<comparison question>"           # multi-image
```

Gemini uses `GEMINI_API_KEY`; NIM uses `NVIDIA_API_KEY` (or
`NVIDIA_NIM_API_KEY`) with `nvidia/nemotron-3.5-super-vl-120b-a12b` via
`https://integrate.api.nvidia.com/v1/chat/completions`. Keys are read from the
environment and never printed. As of 2026-11-28 the Gemini key returned
`401 ACCOUNT_STATE_INVALID`, so prefer `--provider nim` until it is replaced.

Capture screenshots with Playwright first, then pass the file path to `vqa`.
Ask a specific question (layout, clipping, alignment, contrast, fidelity);
don't ask it to "check everything". Triage any flagged defect with DOM evidence
(`scrollWidth` vs `clientWidth`, bounding boxes vs the fixed rail) before
changing code — screenshot framing can create false positives.

## MCP Servers
- startupjobs.de (German DeepTech startup jobs): configured in `.mcp.json`, `.cursor/mcp.json`, and `opencode.json` (endpoint `https://mcp.startupjobs.de/sse`). See `startupjobs.md` for tools and usage.
