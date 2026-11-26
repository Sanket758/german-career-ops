# Mode: workflow — one-go scan → pipeline → PDFs → readiness

Load `_shared.md` + `_profile.md` + this file. This is the **one-command superset**
of `modes/full.md`: it groups scan, pipeline evaluation, tailored resume +
cover letter PDFs, and an application-readiness gate into a single resumable run.

Agent owns the LLM gaps; `scripts/workflow-orchestrator.mjs` owns every
deterministic step. Never hand-edit `data/applications.md`. Never submit an
application. Never merge the CV and cover letter into one PDF.

## 0. Start the run

```bash
node scripts/workflow-orchestrator.mjs init --max-items=5 --min-score=3.0
# capture the printed run id, then:
node scripts/workflow-orchestrator.mjs preflight --run=<id>
node scripts/workflow-orchestrator.mjs scan --run=<id>
node scripts/workflow-orchestrator.mjs triage --run=<id>
```

Optional (slower, sequential Playwright): `liveness --run=<id>`; to resume an
interrupted run: `init --resume=<id>`.

`triage` writes `data/workflow-runs/<id>/work-order.json`. Cheap filters run
first: expired/dead links, title/location gates from `portals.yml` via
`scripts/lib/role-filter.mjs`, already-in-tracker URLs. Germany-only is a hard
gate: non-German locations in `portals.yml` are commented out, and `prescore`
blocks any non-DE posting without explicit visa sponsorship or an approved
source in `config/profile.yml → visa_sponsorship_sources`. Items with missing
company/role or location are `needs-review`, never silently skipped. At most
`max-items` are selected; the rest are `deferred`.

## 1. Evaluate each selected item (agent)

For every item with status `selected`:

1. Extract the JD: Playwright browser navigate+snapshot → WebFetch → WebSearch.
   Save it to `jds/<slug>.md`. LinkedIn login walls → mark `needs-review` with a note.
1b. **Pre-score and hard gates (mandatory).** Run
   `node scripts/workflow-orchestrator.mjs prescore --run=<id> --item=<id> --jd=jds/<slug>.md`.
   A hard gate (Werkstudent/internship, freelance, sponsorship-required,
   annotation-core) marks the item BLOCKED — stop, do not evaluate or draft.
   Otherwise paste the advisory pre-score table into the report; the report's
   `**Score:**` remains the holistic Global Score.
2. Run the full A–F evaluation per `modes/auto-pipeline.md` and `modes/oferta.md`.
   Use `cv.md` and `modes/_profile.md` as truth sources. Apply standing gates:
   full-time only, Germany-wide, junior/mid, €50–65K, §20 (no sponsorship),
   German B1; defence/Ü2/Ü3 roles are BLOCKED for a human decision.
3. Save the report as `reports/<next>-<company>-<date>.md` with a
   `**Score:** N/5` header (next number = max existing + 1).
4. Score < `min-score` → do not draft a package; report as SKIP.

## 2. Cover letter → humanize with the skill → lint

Write the **letter body only** (no `#` title, no metadata) to
`data/workflow-runs/<id>/letter-<item>.body.md`. Then load the
**`humanize-browser` skill** (OpenCode skill, not a shell command) and follow it
to rewrite that body through the real Chrome window. Do **not** call
`humanize.mjs` from the orchestrator; the orchestrator has no `humanize` phase.

After the skill returns the rewritten text:

1. Reassemble the letter at `output/cover-letter-<company>-<date>.md`:
   `# Cover Letter — <company>`, `**Position:**`, `**Company:**`, `**Location:**`,
   `**Date:** YYYY-MM-DD`, `**Language:**`, `**Subject:**`, `---`, humanized body,
   then `<!-- humanized: YYYY-MM-DD -->`.
2. Run `node scripts/lint-style-guide.mjs output/cover-letter-<...>.md --cv=cv.md --tag`.
3. Only then call `record` with `--letter-md=<that file>`.

A Cloudflare **403** from the skill marks the item BLOCKED — do **not** retry
headless, replay cookies, or solve Turnstile. Tell the user they can clear the
challenge in their own browser and re-run, or explicitly accept a hand-written
de-AI pass. For an approved hand-written pass, include
`<!-- hand-written-approved -->` in the letter and use `record --hand-written-approved`.

Letters default to English (the renderer contract). For a German JD, write the
letter in German and pass `--lang=de` to `record`; the renderer supports German
salutation/closing.

## 3. Resume variant and package

Tailored CVs come from the pre-built ATS-gated variants (the configured `v3`
source in `config/resume-source.yml` does not exist on this machine). The
orchestrator selects one by role keywords from
`CAREER_OPS_CV_VARIANTS_DIR` or `~/Mission - Job/sanket/designer_cvs_v6/pdfs`.
If none matches, pass an explicit `--cv-pdf=PATH` to `record`. Never invent a
variant or use `generate-pdf.mjs --type=cv` (it is disabled).

```bash
node scripts/workflow-orchestrator.mjs record --run=<id> --item=<id> \
  --company="Acme" --role="AI Engineer" --score=3.8 \
  --report=reports/185-acme-2026-11-26.md \
  --letter-md=output/cover-letter-acme-2026-11-26.md \
  --location=Berlin --lang=en --clearance=clear
```

`--location` is mandatory when the inbox line had no location: the JD is
authoritative, and triage keeps such items selectable as a review flag.
`clearance=required` (defence/Ü2/Ü3) → BLOCKED, no auto-decision.

## 4. PDFs, readiness, finalize

```bash
node scripts/workflow-orchestrator.mjs pdf --run=<id>
node scripts/workflow-orchestrator.mjs readiness --run=<id>
node scripts/workflow-orchestrator.mjs status --run=<id>
```

`pdf` produces two separate files (`output/cv-<company>-<date>.pdf` and
`output/cover-letter-<company>-<date>.pdf`), verifies searchable text with
poppler (CV ≤ `--max-cv-pages`, default 2 for the production ATS variants;
letter exactly 1 page), and records a CV source provenance in the work order.

`readiness` refuses to run with unrelated pending tracker TSVs. It stages one
TSV per READY candidate into `batch/tracker-additions/`, then runs the standing
integrity order (`verify → normalize → dedup → merge → verify`) and uses a
**baseline-delta** check: pre-existing errors in `data/applications.md` are
recorded in preflight and allowed; *new* errors block the run. It writes
`readiness.md` / `readiness.json` with READY / BLOCKED + reasons, and exits 1
if any item is BLOCKED.

Only after readiness:

```bash
node scripts/workflow-orchestrator.mjs finalize --run=<id>
```

`finalize` moves processed URLs to `- [x] #NNN | URL | Company | Role | Score/5 | PDF ✅`
so the next run does not re-select them. In a dry run nothing outside
`data/workflow-runs/` is written.

## 5. Final answer to the user

Print the readiness table (Company | Role | Score | CV PDF | Letter PDF |
Verdict | Next action). List every BLOCKED item with its exact reason. Mention
`python3 scripts/gmail_sync.py` as an optional follow-up for status sync — do
not run it automatically. **Never click submit or contact an employer.**

## Gotchas

- `data/pipeline.md` uses `## Pendientes`; the parser also accepts `## Pending`.
- `generate-cover-letter-pdf.mjs` stamps the style tag into the input `.md` —
  fine for run-owned files under `output/`.
- `cv-sync-check.mjs` exits 0 on warnings — the orchestrator parses WARN lines.
- `scan.mjs` needs `--date <value>` (space-separated), not `--date=`.
- Playwright is sequential only; do not parallelize browser steps.
