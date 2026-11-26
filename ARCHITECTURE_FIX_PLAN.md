# Remediation Plan — Architecture Review Findings

Generated 2026-11-26. Inputs: `ARCHITECTURE_MAP.md` (Tier 1),
`ARCHITECTURE_REVIEW.md` (Tiers 2–3), `AGENTS.md`, and the brain vault notes.
This is a **plan only** — no source code is changed here. Each phase lists exact
anchors, exit criteria and verification commands; work proceeds in small,
module-scoped commits (user preference: meaningful split commits, never one giant
commit).

---

## 0. Ground rules (apply to every phase)

1. **Never reorder the integrity chain:** `npm run doctor` → `node scripts/verify-pipeline.mjs` → `normalize` → `dedup` → `merge`.
2. **Never edit `data/applications.md` by hand.** All writes go through TSV → `merge-tracker.mjs`.
3. **User layer stays user-owned:** `cv.md`, `config/profile.yml`, `modes/_profile.md`, `portals.yml`, `data/*`, `reports/*`, `output/*`.
4. **No big-bang refactor.** Each phase lands behind a regression test and can be reverted independently.
5. **Pre-existing dirty tree:** the review found many uncommitted modifications/deletions before this work. Do **not** commit them as part of remediation. Record a baseline (`git status --short`, `git diff > /tmp/opencode/baseline.diff`) and keep remediation commits scoped to the files listed in each phase.
6. **Verification gate after each phase** (run all, not just the touched area):
   ```bash
   npm run doctor
   node scripts/verify-pipeline.mjs
   python -m pytest tests/
   npm run linkedin:test
   node scripts/test-workflow.mjs
   cd dashboard && npx playwright test        # sandbox mode; must not touch real tracker
   ```
   Expected baseline: verify still reports ~48 pre-existing errors → use **baseline-delta** (no new errors), not global-zero, until Phase 5 cleans the data.

---

## Phase 0 — Baseline, branch, regression tests first

**Goal:** make every P0 bug observable as a failing test before fixing it.

| # | Action | Anchor / artifact |
|---:|---|---|
| 0.1 | Create branch `fix/architecture-review-20261126`; save baseline diff and test outputs under `/tmp/opencode/arch-baseline/`. Record current `verify-pipeline` error count and `gmail.db` table counts. | git, `scripts/verify-pipeline.mjs` |
| 0.2 | Add failing tests for the four "success but did nothing" paths: updater version/root, workflow scan count, `cover-letters --all`, Python CLI `run_node`. | `scripts/test-update-system.mjs` (new), `scripts/test-workflow.mjs`, `scripts/test-all.mjs`, `career_ops_cli.py:100-113` |
| 0.3 | Add failing tracker-contract tests: empty-cell parsing, row containing "Company"/`---`, pipe in a field, higher-score duplicate with newer status, multi-row TSV merge. | `scripts/test-tracker-contract.mjs` (new), `dashboard/e2e/specs/09-tracker-integrity.spec.ts:48-52` |
| 0.4 | Add failing Gmail tests: transition with tracker vocabulary `Applied/Evaluated/SKIP`, ambiguous-match routing, checkpoint not advanced when a UID fails. | `tests/test_state_machine.py`, `tests/test_sync.py`, `tests/test_history.py` |
| 0.5 | Add a `doctor` check that warns/fails when a retired script is invoked (list from Phase 6). | `scripts/doctor.mjs:134` |

**Exit criteria:** all new tests fail for the expected reason; baseline evidence archived.
**Risk:** low — tests only. **Effort:** ½–1 day.

---

## Phase 1 — Stop silent data loss in the deterministic core (P0)

**Depends on:** Phase 0. **Effort:** 3–4 days.

| # | Fix | Anchor |
|---:|---|---|
| 1.1 | `ROOT = resolve(__dirname, '..')` in the updater; make `VERSION`, `.update-dismissed` and git pathspecs resolve from repo root; assert in test. Keep `update:check` read-only until validated. | `scripts/update-system.mjs:24,87-90,209-216` |
| 1.2 | Parse the digest TSV's URL column (index 5) for `scanNewOffers`; assert count matches rows. | `scripts/workflow-orchestrator.mjs:247-251`; `scripts/lib/digest.mjs:105,120` |
| 1.3 | Resolve `--all` cover letters from repo root `output/`; regression test. | `scripts/generate-cover-letter-pdf.mjs:585`; `package.json:22` |
| 1.4 | Prefix `scripts/` for bare script names in `run_node`; remove duplicated `"node"`/`sys.executable` args; surface "module not found" instead of masking as npm hint. | `scripts/career_ops_cli.py:100-113,425,432-433,622,660,782,873-881,891-892` |
| 1.5 | Create `data/pipeline.md` from a template or fail loudly when the inbox is missing. | `scripts/scan.mjs:118-121` |
| 1.6 | Propagate the addition's more advanced `status`/`pdf` on higher-score duplicate (or warn); unit-test. | `scripts/merge-tracker.mjs:277-292` |
| 1.7 | Make the scanner's seen-key LinkedIn-`jobId`-aware, matching `dedup-tracker.mjs:77-87`. | `scripts/lib/scan-plan.mjs:87-96` |
| 1.8 | Log ATS parser exceptions instead of `catch { return [] }`; distinguish "empty board" from "parse failed". | `scripts/lib/ats-providers.mjs:483-503`; `scripts/scan.mjs:180-183` |
| 1.9 | Interpolate `windowDays` into digest text; fix `learn`/`check`/`explore` one-off scripts or move to `archive/`. | `scripts/lib/digest.mjs:52` |
| 1.10 | Run integrity chain in workflow with `--dry-run`, verify the delta, then commit; initialize `verifyDeltaOk` to `false`; restore `applications.before.md` on failure. | `scripts/workflow-orchestrator.mjs:533-536,565,598-611` |

**Exit criteria:** all Phase 0 tests pass; `npm run doctor`, `verify`, workflow tests green; no new verify errors.
**Risk:** changing dedup/scan semantics can alter which roles enter the inbox → keep the previous `pipeline.md` backup and compare digests for one run before/after.

---

## Phase 2 — Single tracker reader/writer + dashboard hardening (P0)

**Depends on:** Phase 1 test harness. **Effort:** 4–5 days.

| # | Fix | Anchor |
|---:|---|---|
| 2.1 | Extract `scripts/lib/tracker-store.mjs`: fixed-position markdown cell split (no `filter(Boolean)`), proper `\|`/newline escaping on write, exact header/separator detection, status normalization from one `tracker-rules.mjs`. | New module; migrate `dashboard/server/api.mjs:65-96,316-368` first |
| 2.2 | Migrate remaining readers in waves: `verify`/`normalize`/`dedup`/`merge` → `workflow-core.mjs` → analytics (`analyze-patterns`, `followup-cadence`, `init-session`) → Python (`career_ops_cli.py`, `gmail_export.py`). Keep each commit to one wave. | `*.mjs` + `career_ops_cli.py:52` (20+ callers found) |
| 2.3 | Add advisory file lock around tracker writes (single-writer mutex or lockfile) to stop concurrent dashboard/Gmail/workflow writes. | `tracker-store.mjs` |
| 2.4 | Dashboard: bind `127.0.0.1`, explicit CORS origin allowlist, auth token for mutations and sensitive GETs, stop blanket static `/output` + `/reports`, serve approved routes only. | `dashboard/server/api.mjs:50-56,563-564` |
| 2.5 | Close SSRF: allowlist/private-IP deny-list and redirect cap for `company-research`; align error status codes. | `dashboard/server/api.mjs:489-518` |
| 2.6 | Remove/hide the three dead `/api/generate-cv` UI call sites, or wire them to the external v6 CV workflow. | `ActionBar.tsx:78`, `GenerateCVPanel.tsx:62`, `ApplicationDetail.tsx:192` |
| 2.7 | Persist `job_url` as a real column; remove `NewApplicationModal.tsx:66` notes folding; client/server payload updates. | `api.ts:131-138`, `api.mjs:317,326` |
| 2.8 | Replace six hardcoded `http://localhost:3001` with `BASE_URL`; remove fabricated "Berlin, Germany"; fix unguarded `JSON.parse`, add `AbortController`, clean up timers. | `api.ts:12`, `App.tsx:59`, `ApplicationDetail.tsx:202,213,344`, `api.mjs:250,258`, `ActionBar.tsx:29-88` |
| 2.9 | Wire `config` into PipelineView; remove or implement `viewMode`/`darkCharts`; deduplicate four copies of `STATUS_META`. | `App.tsx:515-518`, `types/index.ts:58,61`, component status maps |
| 2.10 | A11y: keyboard-activatable rows, modal focus trap + restore, ARIA for status menu/chips, raise `#475569` contrast, correct `lang`. | `ApplicationTable.tsx:315-321`, `ApplicationDetail.tsx:222-307`, `index.css:34`, `index.html:2` |
| 2.11 | Add dashboard unit tests for parsers/normalizers and E2E for pipe-containing writes, settings/generate panels, keyboard flows, `API_PORT` override. | new files under `dashboard/src/` + `e2e/specs/` |

**Exit criteria:** contract tests green; dashboard E2E green in sandbox; verify errors unchanged or lower; no direct tracker write outside `tracker-store.mjs`.
**Risk:** parser migration changes displayed counts → keep golden fixture comparing old vs new output for one full tracker; PII exposure fix may require users to set an auth token (document in `docs/SETUP.md`).

---

## Phase 3 — Make Gmail orchestration honest (P0)

**Depends on:** Phase 2 (writer boundary). **Effort:** 4–5 days.

| # | Fix | Anchor |
|---:|---|---|
| 3.1 | Adopt `templates/states.yml` vocabulary in the state machine with aliases and case-insensitive normalization; add `Evaluated→Applied` and `SKIP` semantics; test against the real 68-row status distribution. Unblocks 24 REVIEW events. | `gmail_agent/state_machine.py:39-49,86-93,105-139` |
| 3.2 | Add a REVIEW consumer or explicitly report the queue in `get_status` (decide: human review page vs auto-resolution — recommended: human review, no auto-transition). | `gmail_agent/sync.py:376,549-577` |
| 3.3 | Fix failure accounting: call `sync._merge_outcome` in the IMAP driver before the checkpoint guard; regression test that a failed UID does not call `save_imap_state`. | `scripts/gmail_tracker.py:192,206-219,228` |
| 3.4 | Honor `match.ambiguous` → REVIEW event; repair classifier phrase matching (lowercase phrases, dedup OFFER tuple, explicit tie-break); re-verify threshold math. | `sync.py:286-315`, `matcher.py:100-123`, `classifier.py:59-152,164-169,192` |
| 3.5 | Separate OAuth tokens (`token-compose.json`) and scope startup checks; de-hardcode `gmail_compose` body/From/CV; fix `__all__`, fetch failure, `write_summary` "To". | `gmail_compose/config.py:35`, `subagent.py:262-330,394,411`, `message_builder.py:50,100`, `cli.py:90-100` |
| 3.6 | Route `gmail_sync.py` and `gmail_bridge.py` tracker writes through TSV → merge; extract shared burn-list helpers out of the duplicated bridge/parser code. | `scripts/gmail_sync.py:490-493`, `integrations/gmail_bridge.py:310-321`, `rejection_parser.py:32-79` |
| 3.7 | Make export truthful: read real `gmail_agent/gmail.db` read-only; delete fabricated "seed email" rows. | `scripts/gmail_export.py:177-233` |
| 3.8 | Pass shared `conn` into event writers; WAL checkpoint maintenance; `last_error` from `dead-letter.jsonl` instead of a message ID. | `sync.py:294,302,350,376,571`; `gmail.db-wal` |
| 3.9 | Repair/delete dead artifacts: `gmail_tracker.py.bak`, `_init_applications()` typo + `len(int)`, unused `MatchLevel`/`ImapConfig.folders`/`ollama_url`. | `scripts/gmail_tracker.py:47-96`; `models.py:42,47`; `imap_transport.py:71` |

**Exit criteria:** pytest green (≥204 tests + new); `gmail.db` shows transitions for previously stuck cases after a **reviewed** replay of one message; no direct tracker writes remain.
**Risk:** replaying 24 REVIEW cases can change tracker statuses → replay **one** message first and require human sign-off before batch replay.

---

## Phase 4 — Remove active rule violations from prompts/config (P0)

**Depends on:** none (can run parallel with Phase 2/3 by a separate agent, but do not edit the same files). **Effort:** 2–3 days.

| # | Fix | Anchor |
|---:|---|---|
| 4.1 | Delete or rewrite `modes/de/apply-de.md`: remove combined PDF, B1 auto-reject, international Tier-3 targets, SUBMIT instruction. | `de/apply-de.md:48,63,83-84,110-114,123` |
| 4.2 | Rewrite `de/angebot.md` to delegate to the EN rubric (pre-score, hard gates, holistic score, Block G, Machine Summary) and TSV tracker path. | `de/angebot.md:151,156` |
| 4.3 | Replace every "edit `applications.md`" instruction with the 9-column TSV + merge path. | `oferta.md:224`, `apply.md:71,123`, `de/angebot.md:151`, `de/bewerben.md:46,105` |
| 4.4 | Reconcile `de/_shared.md` with EN `_shared.md` + `_profile.md`: add `_profile.md` as truth source, hard gates, scoring/confidence contract, Germany-only gate, real target roles. | `de/_shared.md:14-20,29-38,49-58,143-153` |
| 4.5 | Repoint `config/resume-source.yml` to existing v6 PDF suite or root `cv.md`; make `cv-sync-check.mjs` green. | `resume-source.yml:2,5-10`, `cv-sync-check.mjs:24-30,38-47` |
| 4.6 | Router: always load `_core.md`; add `vocab`/`research`/`interview-prep`/`pdf`/`update` to the routing table or remove from `argument-hint`. | `.claude/skills/career-ops/SKILL.md:6,15-33,77-85` |
| 4.7 | Remove `Backend`/`Backend Engineer` from `title_filter.negative`; delete dead `location_priority`. | `portals.yml:177,183,23-44` |
| 4.8 | Regenerate `profile.example.yml`, `resume-source.example.yml`, `templates/portals.example.yml` from live schemas; align `_profile.md` priority table with `profile.yml`; unify integrity order, status set, tracker columns and parallel-agent guidance across EN/DE. | `profile.example.yml`, `templates/portals.example.yml`, `_profile.md:19-28,191-195`, `auto-pipeline.md:78`, `pipeline.md:14-17` |
| 4.9 | Update `apply.md` tool names to OpenCode + Brave CDP `:9222`; refresh `modes/DIR_INDEX.md`, `templates/DIR_INDEX.md`. | `apply.md:7-8,30-42` |

**Exit criteria:** a dry-run German evaluation follows all hard invariants; `cv-sync-check.mjs` exits 0; no mode file contains a direct tracker-edit instruction (grep gate).
**Risk:** prompt changes alter evaluation behavior → run one representative DE and EN JD through the mode before/after and diff the reports.

---

## Phase 5 — One source of truth for identity and scoring (P1)

**Depends on:** Phase 4 (profile alignment). **Effort:** 4–5 days.

| # | Fix | Anchor |
|---:|---|---|
| 5.1 | Declare `config/profile.yml` the only identity source; generate `_profile.md` sections and `data/session-state.json` via `init-session.mjs`; add drift check to `doctor`. Migrate narrative/negotiation-only sections into `profile.yml` rather than deleting them. | `profile.yml:18-197`, `_profile.md:13-228`, `init-session.mjs:273-282` |
| 5.2 | Replace hardcoded CODE RED/visa facts in generators and extension with profile-derived values. | `career_ops_cli.py:363-366,401`, `init-session.mjs:273-282`, `german-cv-renderer.mjs:55-56`, `generate-application-package.mjs:539-541`, `extension/content/content.js:30-52,416-424` |
| 5.3 | Make `scripts/lib/jd-scoring.mjs:276` the single scorer; extract separate `locationGate`/`visaGate`/`seniorityGate`/`clearanceGate`; have all drivers import it. Retire `scoreRole`/`yearsFor` in LinkedIn drivers and the Python scanners, keeping advisory `triageScore` distinct from report Global Score. | `jd-scoring.mjs`, `linkedin_apply_new_ui.mjs`, `linkedin_batch_apply.mjs`, `advanced_linkedin_scan.py`, `job_background_scanner.py`, `linkedin_scan.py`, `career_ops_cli.py:346` |
| 5.4 | Clean the tracker data to zero verify errors (baseline-delta gate can then be replaced with global-zero). | `scripts/verify-pipeline.mjs` output |
| 5.5 | Split/validate `portals.yml` schema in `doctor`; add artifact retention script (archive merged TSVs, scans, reports older than 30 days, WAL checkpoint). | `portals.yml`, `scripts/doctor.mjs:103`, new `scripts/archive-artifacts.mjs` |

**Exit criteria:** `doctor` drift check passes; verify reports 0 errors; all scores from drivers are traceable to one scorer.
**Risk:** profile migration is sensitive personal data → back up `profile.yml` and `_profile.md` before editing; review generated artifacts manually.

---

## Phase 6 — Durable workflow state machine + legacy retirement (P1)

**Depends on:** Phases 1, 2, 5. **Effort:** 4–5 days.

| # | Fix | Anchor |
|---:|---|---|
| 6.1 | Introduce a phase enum + transition table + append-only event log shared by `workflow-orchestrator.mjs` and `modes/workflow.md`; `--resume` derives position from the log, not just directory existence. | `workflow-orchestrator.mjs:169-713`, `modes/workflow.md` |
| 6.2 | Fix verdict/status divergence for SKIP/BLOCKED items. | `workflow-orchestrator.mjs:648-650` |
| 6.3 | Add `doctor` gates that warn/fail on retired paths, then delete after one clean cycle: `generate-application-package.mjs` + `batch-generate-packages.mjs`, `linkedin_batch_apply.mjs`, `*.bak`, `learn_*.mjs`, duplicate `explore-fraunhofer`/`agentscope_delegate`, stale extension, self-referential bridge (or rewrite it). | listed files; `doctor.mjs:134` |
| 6.4 | Decide and document: finish `linkedin-scan` (implement `cli.mjs`, `browser.mjs`, prescore/deepscore/store/report per `SPEC.md:227-268`) or park it as Phase-0a-only; wire `research/french-robotics/portals-block.yml` into `apply-tracked-companies.mjs:31`. | `integrations/linkedin-scan/SPEC.md:3`, `scripts/apply-tracked-companies.mjs:31` |
| 6.5 | Optional: implement the extension's resilient selectors from `linkedin-scan/lib/selectors.mjs` or retire the extension. | `extension/content/content.js:86-147` |

**Exit criteria:** resume from any phase works; no retired script reachable from npm/CLI; verify still 0 errors.
**Risk:** deleting legacy code may break muscle-memory workflows → announce in `README.md` and keep the doctor warning for one cycle before deletion.

---

## Phase 7 — Tests, docs and hygiene (P2)

**Depends on:** all above. **Effort:** 3–4 days.

| # | Fix | Anchor |
|---:|---|---|
| 7.1 | Contract tests: one golden markdown fixture parsed identically by every consumer; multi-row TSV merge; scan→pipeline→merge E2E in a temp repo copy. | `scripts/test-tracker-contract.mjs` (from 0.3) |
| 7.2 | Add minimal smoke tests + CI: `gmail_bridge`, `gmail_compose` dry-run, `verify_resume.check_pdf`, extension `evaluateJob`; wire `python -m pytest`, `npm run linkedin:test`, `node scripts/test-workflow.mjs` into a workflow (none exists today). | new `.github/workflows/ci.yml` |
| 7.3 | Refresh all documentation from Tier 1/3: root `DIR_INDEX.md`, `docs/ARCHITECTURE.md` (still Go TUI/Puppeteer), `docs/DATA_CONTRACT.md`, `modes/DIR_INDEX.md`, `templates/DIR_INDEX.md`, `gmail_agent/DIR_INDEX.md`, `integrations/DIR_INDEX.md`, `resume/DIR_INDEX.md`, `batch/DIR_INDEX.md`, `extension/README.md`, `README.md`. | listed files |
| 7.4 | Confirm `.gitignore` excludes `e2e/artifacts/**`, temp DBs and cookies/storage state; keep `check_secrets.py` wired to a real pre-push hook (currently no hook config found). | `.gitignore`, `check_secrets.py:145,304-305` |

**Exit criteria:** full verification gate green; docs match code; no secrets in tracked paths.

---

## Dependency graph

```
Phase 0 (tests + baseline)
   ├── Phase 1 (core no-op fixes) ──┬── Phase 2 (tracker store + dashboard) ──┐
   │                                └────────────────────────────────────────┼── Phase 6 (FSM + retire)
   ├── Phase 3 (Gmail) ───────────────────────────────────────────────────────┤
   └── Phase 4 (modes/config) ── Phase 5 (profile + scoring) ─────────────────┘
                                                                               └── Phase 7 (tests/docs)
```

Phases 2, 3 and 4 touch disjoint files and can run in parallel by separate agents,
but **only one writer to `data/applications.md` at a time** until Phase 2.3 lands.

---

## Risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Pre-existing dirty tree gets mixed into remediation commits | High | High | Baseline diff + scoped commits; never `git add -A` |
| Tracker migration corrupts the canonical table | Medium | Critical | Golden fixture, `.bak` retention, dry-run, baseline-delta verify after every wave |
| Gmail replay rewrites curated statuses | Medium | High | One-message replay + human sign-off before batch; REVIEW stays human-only |
| Prompt rewrite changes evaluation outcomes | Medium | Medium | Run one DE + one EN JD before/after, diff reports |
| Updater fix applies upstream changes over customizations | Medium | High | Keep `update:check` read-only; validate `apply` in a worktree first |
| Dashboard auth change breaks local workflow | Low | Medium | Document token setup; default localhost-only |
| Profile migration loses narrative/negotiation content | Low | High | Back up both files; move (not delete) user-specific sections |

---

## Decision points to confirm before executing (flagged, not blocking the plan)

1. **Gmail engine:** make `gmail_agent` the single production writer (recommended) or retire it in favor of the legacy sync script?
2. **linkedin-scan:** finish the spec or park it as Phase 0a?
3. **Extension:** rehabilitate selectors for the current LinkedIn UI or retire the extension?
4. **Baseline dirty state:** stash, commit separately with your approval, or leave untouched while remediation commits are scoped around it?
5. **Dashboard auth token:** local token file vs no auth but strict localhost bind?

---

## Definition of done (whole program)

- [ ] All Phase 0 regression tests pass.
- [ ] `npm run doctor` exits 0; `verify-pipeline.mjs` reports 0 errors/warnings.
- [ ] `python -m pytest tests/`, `npm run linkedin:test`, `node scripts/test-workflow.mjs`, dashboard E2E (sandbox) all green.
- [ ] Every tracker write flows through TSV → `merge-tracker.mjs`; no direct writes remain (grep gate).
- [ ] No mode file instructs combined PDFs, auto-reject, non-DE targets, direct tracker edits, or auto-submit.
- [ ] One profile source; one scorer; one workflow state machine; legacy paths gated/removed.
- [ ] Docs and DIR indexes match the code; CI runs the verification gate.
- [ ] Brain note `architecture-three-tier-review` updated with the as-built outcome.
