# TASK 1 — Core deterministic scripts (Agent 1)

Read `PROTOCOL.md` first. Owns only the files in the ownership map. Target: the
"success but did nothing" class of P0 bugs (FIX PLAN Phase 1).

## Fixes, in priority order

1. **`scripts/update-system.mjs:24`** — `ROOT` is `__dirname` (`scripts/`), so
   VERSION reads 0.0.0, dismiss flag lives under `scripts/`, and git pathspecs in
   `SYSTEM_PATHS` silently miss. Set `ROOT = resolve(__dirname, '..')`, verify
   `localVersion()` reads the real root `VERSION`, and that `check`/`dismiss`
   use root paths. Keep `apply` read-only-in-practice: do not run it.
2. **`scripts/workflow-orchestrator.mjs:247-251`** — `scanNewOffers` tests
   `/^https?:\/\//` on date-first digest TSV rows → always 0. Parse the URL
   column (index 5) from `data/daily-scans/<date>.tsv`, count rows, and keep
   backward compatibility with any legacy format. Add an assertion/test in
   `scripts/test-workflow.mjs` using a fixture digest.
3. **`scripts/generate-cover-letter-pdf.mjs:585`** — `--all` resolves `output/`
   under `scripts/`; resolve from repo root (`resolve(__dirname, '..', 'output')`).
   Add a regression test that a root `output/*.md` is seen (no PDF render needed).
4. **`scripts/career_ops_cli.py:100-113`** — `run_node()` uses `cwd=PROJECT_ROOT`
   with bare script names that only exist under `scripts/`. Prefix `scripts/`
   for bare names, remove the duplicated `"node"`/`sys.executable` args in
   `cmd_health` (~873) and `cmd_weekly` (~891), and stop masking module-not-found
   as "Try: npm install" (~432).
5. **`scripts/scan.mjs:118-121`** — `appendToPipeline()` returns silently when
   `data/pipeline.md` is missing. Either create it from a minimal template or
   throw a loud error; do not drop accepted jobs.
6. **`scripts/lib/scan-plan.mjs:87-96`** — scanner dedups on `company::title`
   only, so two distinct LinkedIn postings with the same title are rejected.
   Make the seen-key LinkedIn-`jobId`-aware (mirror the logic in
   `scripts/dedup-tracker.mjs:77-87` — read it, do not edit it).
7. **`scripts/lib/ats-providers.mjs:483-503`** — `catch { return [] }` makes a
   schema change look like an empty board. Log/surface the exception while
   keeping the non-throwing API; distinguish "empty" from "parse failed".
8. **`scripts/lib/digest.mjs:52`** — hardcodes "7-day window"; interpolate
   `windowDays`.
9. **If time remains:** `scripts/workflow-orchestrator.mjs:533-536,565,598-611`
   — integrity chain writes the canonical tracker without dry-run/rollback.
   Implement dry-run → diff → commit with restore-from-snapshot on failure, and
   initialize `verifyDeltaOk` to `false`. Coordinate with Agent 2 because the
   integrity scripts are its ownership: **report the intended change in your
   status file before editing**, and only edit `workflow-orchestrator.mjs`.

## Tests
Run only targeted tests you own:
```bash
node --test scripts/test-workflow.mjs
node --test scripts/test-scan-orchestration.mjs
node --test scripts/test-all.mjs
```
Do **not** run `npm run scan`, the integrity chain, or anything that writes `data/`.

## Report
Write `docs/agent-handoff/agent-1-core.md` continuously and finally, using the
PROTOCOL format. Include exact anchors changed and test results.
