# TASK 2 — Tracker contract + dashboard (Agent 2)

Read `PROTOCOL.md` first. Owns only files in the ownership map. Target: the
markdown-as-database data-loss and dashboard exposure bugs (FIX PLAN Phase 2).

## Fixes, in priority order

1. **New shared module `scripts/lib/tracker-rules.mjs`** — single source for
   canonical statuses, alias normalization, score parsing and company/role
   normalization. Export the same names used today by the scripts you are
   allowed to migrate; document exports in your status file so other agents
   know the contract.
2. **New shared module `scripts/lib/tracker-store.mjs`** — one parser and one
   writer for `data/applications.md`:
   - fixed-position cell split (no `.filter(Boolean)`), so empty cells keep column alignment;
   - skip only the exact header line and separator row (no `includes('Company')`/`includes('---')`);
   - escape `|` and newlines on write;
   - unwrapped `job_url` column support;
   - an advisory single-writer lockfile around writes.
   Keep a pure `parseApplications(text)` and a `serializeRow(row)` export for tests.
3. **Migrate `dashboard/server/api.mjs`** (`:65-96`, `:316-368`, `:234-368`) to
   the shared module; remove the local parser. Guard `JSON.parse` of
   session/knowledge-base (`:250,258`).
4. **Dashboard security** (`api.mjs:50-56,563-564`): bind `127.0.0.1`; replace
   wide `cors()` with an explicit origin allowlist; require a simple auth token
   for mutations and sensitive GETs (local token file, documented in your status
   file); stop blanket static mounts of `/output` and `/reports` — serve only
   via approved endpoints with the same auth. Keep the existing route shapes.
5. **SSRF** (`api.mjs:489-518`): allowlist/deny-private-IP the `company-research`
   URL, cap redirects, and return a real error status on failure.
6. **Dead CV UI**: `/api/generate-cv` is permanently 410 (`api.mjs:429-434`)
   but called from `ActionBar.tsx:78`, `GenerateCVPanel.tsx:62`,
   `ApplicationDetail.tsx:192`. Remove/hide those call sites (simplest) or wire
   them to the documented external workflow; leave the endpoint 410.
7. **Persist `job_url`**: add it to the client payload (`dashboard/src/data/api.ts:131-138`)
   and server POST serializer; stop folding the URL into `notes`
   (`NewApplicationModal.tsx:66`).
8. **Remove hard-coded environment**: six `http://localhost:3001` sites
   (`api.ts:12`, `App.tsx:59`, `ApplicationDetail.tsx:202,213`,
   `GenerateCVPanel.tsx:199`, `CoverLetterPanel.tsx:114`,
   `OutputFileList.tsx:105`) → import `BASE_URL`. Remove the fabricated
   "Berlin, Germany" at `ApplicationDetail.tsx:344`.
9. **If time remains**: wire `config` into `PipelineView` (`App.tsx:515-518`),
   remove/implement dead `viewMode`/`darkCharts`, deduplicate four `STATUS_META`
   copies, and add keyboard activation for table rows (`ApplicationTable.tsx:315-321`)
   + focus trap for modals + ARIA for the status menu.
10. **`scripts/merge-tracker.mjs:277-292`** — on a higher-score duplicate it
    keeps the stale status/PDF. Propagate the more advanced values (or warn) and
    add a regression test.

## Tests
```bash
node --test scripts/test-tracker-contract.mjs   # create: golden fixture, empty cells, pipes, multi-row TSV
cd dashboard && npx tsc --noEmit                # if available
cd dashboard && npx playwright test             # SANDBOX only; must not touch real data/applications.md
```
Do **not** run `npm run merge/dedup/normalize/verify` directly against the real tracker.

## Coordination
Agent 1 may change `workflow-orchestrator.mjs` to call integrity scripts with
`--dry-run`; keep your modules' existing CLI/export interfaces stable so that
change cannot break you. If you need a change in `scripts/verify-pipeline.mjs`,
`normalize-statuses.mjs` or `dedup-tracker.mjs` (not in your ownership), write a
REQUEST in your status file instead.

## Report
Write `docs/agent-handoff/agent-2-tracker-dashboard.md` continuously and finally.
