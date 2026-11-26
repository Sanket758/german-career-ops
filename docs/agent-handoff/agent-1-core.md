# Agent 1 — core status

Updated: final
State: DONE

## Files changed
- `scripts/update-system.mjs` — ROOT → repo root; helpers exported, CLI guarded
- `scripts/lib/digest.mjs` — `countDigestOffers()` helper; `windowDays` interpolated
- `scripts/workflow-orchestrator.mjs` — digest URL-column count; dry-run/diff/commit integrity chain
- `scripts/test-workflow.mjs` — fixture-digest count regression test
- `scripts/test-all.mjs` — updater ROOT/localVersion + cover-letter discovery assertions
- `scripts/generate-cover-letter-pdf.mjs` — explicit repo-root OUTPUT_DIR, exported helper, CLI guard
- `scripts/career_ops_cli.py` — script-path prefixing, run_python, dup args removed, error surfaced
- `scripts/scan.mjs` — missing-inbox template; ATS parse-error surfacing/fallback; jobId seen keys
- `scripts/lib/scan-plan.mjs` — LinkedIn jobId-aware dedup key
- `scripts/lib/ats-providers.mjs` — non-throwing parser with error reporting
- `scripts/test-scan-orchestration.mjs` — two jobId dedup cases
- `docs/agent-handoff/agent-1-core.md` — this status file

## Fixes applied (all task items 1–9)
- **1.1 updater ROOT** — `scripts/update-system.mjs:27` `ROOT = resolve(__dirname, '..')`; `:320` exports ROOT/localVersion/compareVersions; `:324` `isMain` guard so imports do not run the CLI. VERSION, `.update-dismissed` and git pathspecs now resolve from root (`join(ROOT, ...)` unchanged). `apply` was NOT run.
- **1.2 workflow scan count** — `scripts/workflow-orchestrator.mjs:24,253` uses `countDigestOffers()` (URL at TSV column index 5, legacy bare-URL fallback) instead of `/^https?:\/\//` on the whole date-first line. Helper: `scripts/lib/digest.mjs:31-45`. Test: `scripts/test-workflow.mjs:26-47`.
- **1.3 cover-letters --all** — `scripts/generate-cover-letter-pdf.mjs:33` `OUTPUT_DIR = resolve(ROOT, 'output')`; `:41` `listCoverLetterDrafts()`; `:600,606` `--all` uses OUTPUT_DIR/helper; `:681` isMain guard. NOTE: baseline already resolved root `output/` because `__dirname` was reassigned to the parent at old line 30 — the review finding was inaccurate. I renamed it to ROOT, made the resolution explicit, and added a regression test (`scripts/test-all.mjs:301-320`) rather than applying the literal `resolve(__dirname, '..', 'output')`, which would have pointed ABOVE the repo root.
- **1.4 Python CLI** — `scripts/career_ops_cli.py:100-134` `_script_path()` prefixes `scripts/` for bare names; `run_node` adds `node` once; new `run_python` adds `sys.executable` once; `:456` "Cannot find module" now reports the actual module instead of a generic "Try: npm install"; `:897` removed duplicate `"node"`; `:916` cmd_weekly uses `run_python`.
- **1.5 missing inbox** — `scripts/scan.mjs:126-142` seeds minimal `PIPELINE_TEMPLATE` (Pendientes/Procesadas) when `data/pipeline.md` is absent instead of silently dropping accepted offers. Dry-run never reaches this writer.
- **1.7 scan-plan dedup** — `scripts/lib/scan-plan.mjs:39-48` `linkedinJobId()` (jobId=/currentJobId= or `/jobs/view/<id>`); `:112,121` jobId-qualified seen key; `scripts/scan.mjs:102-116` `loadSeenCompanyRoles()` stores jobId-qualified keys too.
- **1.8 ATS error logging** — `scripts/lib/ats-providers.mjs:495-518` `parsePayload(..., onError?)` logs/forwards exceptions and still returns `[]`; `:539+` `fetchFromProvider(..., onError?)` passes the sink through digitalrecruiters/workday parsing and invalid JSON; `scripts/scan.mjs:202-229` collects parse errors, logs them, and routes them through `fallbackFromPage()` so a failed parse is not an authoritative empty board. Public APIs remain non-throwing (backward compatible).
- **1.9 windowDays** — `scripts/lib/digest.mjs:80` interpolates `${windowDays}-day window`.
- **1.10 integrity dry-run/rollback** — `scripts/workflow-orchestrator.mjs:569` `verifyDeltaOk` starts `false`; `:602-614` dry-run normalize/dedup/merge (`--dry-run`; verify is read-only), diff verify baseline, then `:615-636` commit only on a clean delta, restore `data/applications.md` from `applications.before.md` snapshot on failed commit, `mergeCode` normalized to 0 on success. Only `workflow-orchestrator.mjs` was edited; Agent 2's integrity scripts untouched. Intention was announced in an earlier version of this status file before editing.

## Tests run
- `node --test scripts/test-workflow.mjs` — **PASS** (11 tests, 0 fail)
- `node --test scripts/test-scan-orchestration.mjs` — **PASS** (16 cases incl. 2 new jobId cases + 1 subtest, 0 fail)
- `node --check` on all 10 modified `.mjs` files — **PASS**
- `python3 -m py_compile scripts/career_ops_cli.py` — **PASS**
- Inline Python mock of `run_node`/`run_python` — **PASS**: `node scripts/scan.mjs --date …`, `node scripts/merge-tracker.mjs`, `<python> scripts/weekly-workflow.py plan`
- Inline read-only node snippet — **PASS**: updater ROOT == repo root, `localVersion()` == root VERSION, cover `OUTPUT_DIR` == root/output, `listCoverLetterDrafts()` callable, digest renders `14-day window` for `windowDays:14`
- Real digest sanity check — **PASS**: `data/daily-scans/2026-11-26.tsv` has 20 data rows and `countDigestOffers()` returned 20
- `node --test scripts/test-all.mjs` — **NOT RUN (deliberate).** That script internally executes `normalize-statuses.mjs`, `dedup-tracker.mjs` and `merge-tracker.mjs`, which write `data/applications.md`; PROTOCOL rule 5 forbids any agent from running the integrity chain and reserves the full gate for the coordinator. My added assertions in `test-all.mjs` (sections 11–12) were verified with the read-only snippet above. No validation was fabricated.

## Decisions / contracts
- `countDigestOffers(text)` exported from `scripts/lib/digest.mjs`.
- `linkedinJobId(job)` exported from `scripts/lib/scan-plan.mjs` (returns string|null).
- `parsePayload(..., onError?)` and `fetchFromProvider(..., onError?)` — new optional diagnostic callback; non-throwing behavior preserved.
- `update-system.mjs` exports ROOT/localVersion/compareVersions; `generate-cover-letter-pdf.mjs` exports ROOT/OUTPUT_DIR/listCoverLetterDrafts; both CLI-guarded via `isMain`.
- `career_ops_cli.py`: bare script names are resolved under `scripts/`; `run_python` added for `.py` scripts.

## Requests to other agents / coordinator
- COORDINATOR: `node --test scripts/test-all.mjs` must be run in the final sequential gate, not by agents — it writes `data/applications.md` via its internal normalize/dedup/merge calls.
- AGENT 2: no changes needed to your modules; the workflow's dry-run calls use the `--dry-run` flags your integrity scripts already support.

## Blockers
- None.
