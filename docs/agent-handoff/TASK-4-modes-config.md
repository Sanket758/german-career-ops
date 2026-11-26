# TASK 4 — Prompt/config rule violations (Agent 4)

Read `PROTOCOL.md` first. Owns only files in the ownership map. Target: active
instructions that violate standing rules (FIX PLAN Phase 4). **Do not edit
`config/profile.yml` or `modes/_profile.md` — user-owned.**

## Fixes, in priority order

1. **`modes/de/apply-de.md`** — delete or rewrite. It prescribes a combined
   CV+cover-letter PDF (`:48,83,123`), B1 auto-reject (`:63`), international
   Tier-3 targets (`:110-114`) and SUBMIT via portal/email (`:84`). All four
   contradict standing rules. Recommended: rewrite as a German-process checklist
   that explicitly defers to `modes/workflow.md:9,109-112` for PDFs,
   `_shared.md:86` for B1, `profile.yml:154,160-162` for location and
   `_core.md:31` for no auto-submit.
2. **`modes/de/angebot.md:151,156`** — "IMMER in applications.md eintragen"
   and "Match-Durchschnitt" score. Replace with the 9-column TSV + merge path
   and the EN rubric (pre-score, hard gates, holistic score, Block G, Machine
   Summary). Delegate to EN `_shared.md` rather than duplicating it.
3. **Direct tracker edits in EN modes** — `oferta.md:224`, `apply.md:71,123`,
   `de/bewerben.md:46,105` → 9-column TSV + `merge-tracker.mjs` only. Verify
   with `grep -rn "applications.md" modes/` at the end; no instruction may say
   to edit it directly.
4. **`config/resume-source.yml:2,5-10`** points at nonexistent `designer_cvs_v3`.
   Repoint to the existing v6 PDF suite path used in `modes/_profile.md:177-178`
   and `modes/workflow.md:82-85`, or to root `cv.md`. Then adjust
   `scripts/cv-sync-check.mjs:24-30,38-47` so it can exit 0 (required fields must
   match the real `config/profile.yml`).
5. **`modes/de/_shared.md`** — pre-2026-11-26 fork: no `_profile.md` truth
   source (`:14-20`), generic archetypes (`:29-38`), no hard gates/pre-score/
   confidence/Machine Summary, stale location rule (`:152-153`). Reconcile with
   EN `_shared.md` + `_profile.md` while keeping German DACH vocabulary.
6. **Skill router** — `.claude/skills/career-ops/SKILL.md:6,15-33,77-85` never
   loads `_core.md` (which declares "Always Load This" at `:1`) and omits
   `vocab`/`research`/`interview-prep`/`pdf`/`update` from the routing table.
   Add `_core.md` to always-load context and the missing modes, or remove them
   from `argument-hint`. Mirror in `.opencode/skills/career-ops/SKILL.md`.
7. **`portals.yml:177,183`** — `Backend`/`Backend Engineer` are in
   `title_filter.negative` but Backend Engineer (Python) is a priority-1 target
   (`config/profile.yml:40`, `modes/_profile.md:22-23` — read only). Remove them.
   Delete the dead `location_priority` block (`:23-44`) that contradicts the
   Germany-only gate (`:217-221`).
8. **Stale examples/indexes** — regenerate `config/profile.example.yml`,
   `config/resume-source.example.yml`, `templates/portals.example.yml` from the
   live schemas; fix `modes/DIR_INDEX.md`, `templates/DIR_INDEX.md`,
   `docs/DATA_CONTRACT.md`, `docs/ARCHITECTURE.md` (still describes a Go TUI and
   Puppeteer). Unify integrity step order (`auto-pipeline.md:78` vs
   `workflow.md:114-120`), tracker column count (8 vs 9), and parallel-agent
   contradiction (`pipeline.md:14-17`, `de/pipeline.md:14`).

## Verification (no tracker writes)
```bash
grep -rn "in applications.md\|in data/applications.md\|eintragen" modes/ || true
grep -n "Backend" portals.yml
node scripts/cv-sync-check.mjs    # read-only check; expect exit 0 after step 4
```
Do not run `npm run scan` or the integrity chain.

## Report
Write `docs/agent-handoff/agent-4-modes-config.md` continuously and finally.
Include the exact grep evidence that no mode instructs a direct tracker edit.
