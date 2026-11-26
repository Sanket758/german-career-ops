# Coordinator checklist (main agent, after all four agents report)

Baseline: `efd03cd` (analysis docs) + `2810cc2` (pre-remediation snapshot). No agent
may commit; the coordinator integrates sequentially.

1. **Collect handoffs** — read `agent-1-core.md`, `agent-2-tracker-dashboard.md`,
   `agent-3-gmail.md`, `agent-4-modes-config.md`. Record State, files changed,
   test results, decisions/contracts and cross-agent REQUESTs.
2. **Check for conflicts / overlap** — `git status --short`, `git diff --stat`.
   Any file edited by more than one agent must be manually reconciled before tests.
3. **Resolve REQUESTs** — apply small cross-ownership edits myself only if they are
   unambiguous; otherwise note them as remaining work in the final report.
4. **Run the verification gate sequentially** (never in parallel — it writes state):
   ```bash
   npm run doctor
   node scripts/verify-pipeline.mjs
   node --test scripts/test-workflow.mjs scripts/test-scan-orchestration.mjs scripts/test-all.mjs scripts/test-tracker-contract.mjs
   .career-ops-env/bin/python -m pytest tests/
   npm run linkedin:test
   cd dashboard && npx playwright test     # sandbox; must not touch real tracker
   ```
   Compare `verify-pipeline` output to the pre-remediation baseline (~48 errors):
   require **no new errors**, not global zero yet.
5. **Fix integration regressions** caused by interface changes (especially
   `tracker-store.mjs` exports and `workflow-core.mjs` stability). Re-run the gate.
6. **Commit in module-scoped commits**, one per agent domain:
   - `fix(core): eliminate silent no-op paths`
   - `fix(dashboard): shared tracker parser, secure API, restore dead UI paths`
   - `fix(gmail): tracker vocabulary, failure accounting, review routing`
   - `docs(modes): remove rule-violating instructions and stale config`
   - `docs: multi-agent remediation handoff` (protocol, tasks, status files)
   Never use `git add -A` for these commits.
7. **Persist knowledge** — update `docs/brain/findings/architecture-three-tier-review.md`
   with an `## Updated 2026-11-26` section listing as-built fixes + remaining P1/P2;
   append one line to `docs/brain/hot.md`; vault_store the outcome; reindex.
8. **Final report** — concise summary of what shipped, what is intentionally left
   for P1/P2, verification evidence, and the commit list.
