# Agent 2 — tracker/dashboard status

Updated: final
State: DONE

## Files changed
- `scripts/lib/tracker-rules.mjs` (new) — canonical statuses/rank, aliases, score/company/role helpers.
- `scripts/lib/tracker-store.mjs` (new) — fixed-position parser, escaping writer, advisory lock, append/update helpers.
- `scripts/test-tracker-contract.mjs` (new) — 11 pure contract tests (incl. Gmail equal-score status advancement).
- `scripts/merge-tracker.mjs` — imports shared rules, exported pure `mergeDuplicate`, CLI guarded; status-only merges now land.
- `dashboard/server/api.mjs` — migrated to shared store, auth/CORS/bind/SSRF/artifact routes, JSON.parse guards, job_url writes.
- `dashboard/src/data/api.ts` — configurable BASE_URL, token header, `artifactUrl`, `job_url` in payload.
- `dashboard/src/vite-env.d.ts` (new) — VITE_* env typings.
- `dashboard/src/App.tsx` — artifact URL routing, PipelineView config wiring.
- `dashboard/src/components/ActionBar.tsx`, `ApplicationDetail.tsx`, `ApplicationTable.tsx`, `NewApplicationModal.tsx` — dead CV UI removed, A11Y, job_url, Berlin removed.
- `dashboard/src/components/panels/GenerateCVPanel.tsx` — retired notice (no 410 call).
- `dashboard/src/components/panels/CoverLetterPanel.tsx`, `OutputFileList.tsx` — BASE_URL via `artifactUrl`.
- `dashboard/index.html` — `lang="de"`.
- `dashboard/playwright.config.ts`, `dashboard/e2e/helpers/sandbox.ts`, `dashboard/e2e/scripts/sandbox.mjs` — sandbox copies shared modules; E2E API port overridable.
- `dashboard/e2e/specs/03/04/05/09-*.spec.ts` — regex escaping, job_url/pipe regression expectations, pipeline config wiring.

## Fixes applied
- 2.1 — `scripts/lib/tracker-rules.mjs:13,25,62,90,117,126,135,144,154,165,184,194,203`: exports `CANONICAL_STATUSES`, `STATUS_ALIASES`, `STATUS_RANK`, `classifyStatus`, `normalizeStatus`, `validateStatus`, `isCanonicalStatus`, `parseScore`, `normalizeCompany`, `roleFuzzyMatch`, `extractReportNum`, `extractLinkedInJobId`, `extractFirstUrl`. Names mirror the scripts being migrated; CLI interfaces unchanged.
- 2.1 — `scripts/lib/tracker-store.mjs:55` splits on UNESCAPED pipes keeping empty interior cells (no `.filter(Boolean)`); `:124` skips only the exact `#` header and all-dash separator (no `includes('Company')`/`includes('---')`); `:181` escapes `|`/newlines and writes the 10th unwrapped `job_url` column; legacy URL-in-notes still reads.
- 2.3 — `scripts/lib/tracker-store.mjs:233` `withTrackerLock` advisory `<tracker>.lock` (5s timeout, 30s stale break); `:288`/`:316` wrap append/update read-modify-write in it.
- 2.2/3 — `dashboard/server/api.mjs:26-29` imports the shared modules; local parser deleted; `:362`/`:395` POST/PUT use `appendApplication`/`updateApplication`, canonicalise status via `normalizeStatus`, persist `job_url`, escape fields. `:282` guarded JSON.parse for session/KB.
- 2.4 — `dashboard/server/api.mjs:67` explicit CORS origin allowlist (`DASHBOARD_ALLOWED_ORIGINS`); `:92` token loaded from `DASHBOARD_API_TOKEN` or `<project>/.dashboard-token` (`DASHBOARD_TOKEN_FILE` override), all `/api` routes except `/api/health` require it when configured; `:121,662,664` basename-validated artifact endpoints replace blanket `/output` + `/reports` static mounts; `:692` binds `127.0.0.1`.
- 2.5 — `dashboard/server/api.mjs:542-660`: http(s) only, literal + DNS private/loopback denial, optional `DASHBOARD_RESEARCH_HOSTS` allowlist, 3-hop redirect cap re-validated each hop, response size cap; 400/502/504/413 errors instead of 200 `{success:false}`.
- 2.6 — `/api/generate-cv` left 410; call sites removed: `ActionBar.tsx` (button+handler), `ApplicationDetail.tsx` (button+state), `GenerateCVPanel.tsx` now a static "external workflow" notice.
- 2.7 — `NewApplicationModal.tsx:62-68` sends `job_url` separately, no longer folds URL into notes; `api.ts:131` payload type updated; server serializes the column.
- 2.8 — `api.ts:12` `BASE_URL` from `VITE_DASHBOARD_API_URL`; `artifactUrl()` used by `App.tsx`, `CoverLetterPanel`, `OutputFileList`, `ApplicationDetail`; hardcoded "Berlin, Germany" removed; `ActionBar` timers tracked and cleared on unmount; `src/vite-env.d.ts` added.
- 2.9 (partial) — `App.tsx:515` passes `config` to `PipelineView`; status trigger has `aria-haspopup`/`aria-expanded`, menu has `role="menu"`.
- 2.10 (partial) — `ApplicationTable.tsx:315` rows `tabIndex=0` + Enter/Space activation, filter chips `aria-pressed`; `index.html:2` `lang="de"`.
- 2.11 — `scripts/test-tracker-contract.mjs` (11 tests) + E2E regressions: empty-score row (`09`), `job_url` persistence and no URL in notes (`04`), regex-safe dialog names (`03`,`05`).
- 2.10/COORDINATOR FOLLOW-UP — `scripts/merge-tracker.mjs:56-88`: `mergeDuplicate` now updates when `newScore > oldScore` OR `STATUS_RANK` advances (equal/lower score), preserves the higher score and curated date/company/role, promotes a real PDF and keeps a real report, and emits a `Status update …` note. `:344` guards CLI execution so tests can import the helper; `:346` keeps `node scripts/merge-tracker.mjs` behaviour unchanged. Regression test `test-tracker-contract.mjs` "Gmail status-only TSV at equal score …" covers equal-score advancement and lower-score advancement.

## Tests run
- `node --test scripts/test-tracker-contract.mjs` — **PASS 11/11** (golden fixture, empty cells, "Company"/"---" cells, escaped pipes/newlines, unwrapped job_url, legacy notes URL, temp-file append/update, meta line numbers, higher-score duplicate, Gmail equal/lower-score status-only duplicates, rules helpers).
- `node scripts/merge-tracker.mjs --dry-run` — PASS, read-only (`📊 Existing: 123 entries, max #184`; no pending additions). No tracker writes were performed.
- `cd dashboard && npx tsc --noEmit` — PASS (no errors).
- `node --check` on `dashboard/server/api.mjs`, `scripts/merge-tracker.mjs`, both new lib modules — PASS.
- Sandbox boot (`node e2e/scripts/sandbox.mjs prepare` + `sandbox-api.mjs` on port 3999) — PASS; `/api/health` and `/api/applications` returned real tracker rows from the sandbox root only.
- `E2E_API_PORT=3998 E2E_API_BASE=http://127.0.0.1:3998 npx playwright test` (SANDBOX ONLY) — **PASS 44/44**. Port 3001 was occupied by an unrelated service (`node server/dist/index.js`), so E2E was run on 3998 via the new env overrides; no real `data/applications.md` was touched.
- Targeted re-runs after final a11y edits: `02 + 03` had one transient poll timeout on the status-change test (29.4s), followed by a clean rerun of `03` — **5/5 PASS**. Full-suite run before those edits was 44/44; final targeted table/detail re-run was 11/12 with the same transient, then clean. Treat that one poll timeout as a flake, not a fixed failure (no stale `.lock` present; sandbox tracker verified).

## Decisions / contracts
- `tracker-store.mjs` exports: `parseApplications(text,{withMeta?})`, `parseApplicationsWithMeta(text)`, `serializeRow(row)`, `escapeCell`, `unescapeCell`, `splitCells`, `nextId(rows)`, `readApplications(file)`, `appendApplication(file,row)`, `updateApplication(file,id,changes)`, `withTrackerLock(file,fn)`.
- Public row shape: `{id,date,company,role,score,status,pdf,report,notes,job_url}`. `job_url` falls back to the first URL in `notes` for legacy rows. `serializeRow` emits 10 columns when `job_url` is present (including `''`), 9 otherwise — so `verify-pipeline.mjs`'s `>=9 columns` check still passes.
- Lock file is `<tracker>.lock`, advisory, created/removed only during writes. All dashboard writes now go through this module.
- `tracker-rules.mjs` `validateStatus` warns on unknown and defaults to `Evaluated` (merge-tracker-compatible); `normalizeStatus` is silent. `STATUS_RANK` is the canonical progression order for duplicate merges.
- `mergeDuplicate(...)` contract: `{num,date,company,role,score,status,pdf,report,notes,oldScore,newScore,shouldUpdate}`. Equal/lower score + advanced status ⇒ `shouldUpdate:true`, higher score retained, identity/date retained, status/PDF promoted, existing report link preserved.
- Auth setup (document in `docs/SETUP.md` if Agent 4/coordinator wants it user-facing): server reads `DASHBOARD_API_TOKEN` env var or first line of `<project>/.dashboard-token` (override path with `DASHBOARD_TOKEN_FILE`). When set, every `/api` route except `/api/health` requires `Authorization: Bearer <token>` or `X-Dashboard-Token: <token>`. Client must receive the same value as `VITE_DASHBOARD_API_TOKEN` at build time or in `localStorage['dashboard-api-token']`. When unset, the server logs a warning and runs unauthenticated on `127.0.0.1` only (E2E relies on this).
- Other env: `DASHBOARD_ALLOWED_ORIGINS` (comma list), `DASHBOARD_RESEARCH_HOSTS` (comma list, empty = any public host), `VITE_DASHBOARD_API_URL`, `E2E_API_PORT` / `E2E_API_BASE` for sandbox tests.
- The sandbox copies both `scripts/lib/tracker-*.mjs` into `<sandbox>/scripts/lib/` because `api.mjs` imports them relative to its own path.

## Requests to other agents / coordinator
- `AGENT 1` / coordinator — `scripts/verify-pipeline.mjs`, `normalize-statuses.mjs`, `dedup-tracker.mjs` still use naive `split('|')` and `includes('Company')`/`includes('---')` row filters. Migrate them to `tracker-store.mjs` in the Phase 2.2 wave (not in my ownership). No change needed for this task's tests.
- `COORDINATOR` — Agent 3's Gmail status-only TSVs are now handled by `mergeDuplicate`; you can run `node scripts/merge-tracker.mjs` once all agents finish. Do not enable REVIEW auto-consumption.
- `AGENT 4` / coordinator — if desired, add the auth token setup note (above) to `docs/SETUP.md` (owned by Agent 4, not edited by me).
- `COORDINATOR` — dashboard E2E must run with `E2E_API_PORT` override while port 3001 is occupied by an unrelated service; default config still works when 3001 is free.

## Remaining (out of assigned priority order, lower value)
- Not done: full `STATUS_META` dedup into one module; implement/remove `viewMode` and `darkCharts` settings; modal focus trap/restore; `#475569` contrast bump. These are Phase 2.9/2.10 items and were skipped to finish the P0 items and all tests well.

## Blockers
- None.
