# Agent 4 — Modes/config status

Updated: final
State: DONE

## Files changed
- `modes/de/apply-de.md` — full rewrite as German-process checklist (PDF / B1 / location / no-submit / TSV)
- `modes/de/angebot.md` — EN rubric delegation, Block G + Machine Summary, 9-column TSV + merge
- `modes/oferta.md` — tracker section → 9-column TSV + `merge-tracker.mjs`
- `modes/apply.md` — two tracker lines via TSV; OpenCode + Brave CDP `:9222` tool names
- `modes/de/bewerben.md` — two tracker lines via TSV; Brave/CDP wording
- `modes/_shared.md` — tool rows routed to TSV; browser config updated to Brave CDP (no `opencode-browser` plugin)
- `modes/de/_shared.md` — reconciled with EN `_shared.md` + `_profile.md`
- `modes/de/pipeline.md` — sequential-only execution
- `modes/pipeline.md` — sequential-only execution (contradictory parallel bullets removed)
- `modes/tracker.md` — 9 columns, canonical statuses, read-only TSV route
- `modes/followup.md` — Notes update routed through TSV + merge
- `modes/auto-pipeline.md` — integrity order unified
- `modes/_core.md` — Werkstudent rule replaced by full-time hard gate
- `modes/_reference.md` — removed stale Werkstudent/outside-DE scoring and hardcoded metric
- `modes/DIR_INDEX.md` — full index of all modes
- `.claude/skills/career-ops/SKILL.md` — always-load `_core.md`; 5 missing routing rows/menu entries
- `.opencode/skills/career-ops/SKILL.md` — mirrored load order
- `config/resume-source.yml` — master text `cv.md`; targeted PDFs → v6 suite (NOTE: gitignored, not in git diff)
- `scripts/cv-sync-check.mjs` — YAML-aware profile field check matching the real schema
- `config/profile.example.yml`, `config/resume-source.example.yml`, `templates/portals.example.yml` — regenerated from live schemas
- `templates/DIR_INDEX.md` — removed nonexistent `cv-template.tex`, listed real templates
- `docs/DATA_CONTRACT.md`, `docs/ARCHITECTURE.md` — corrected ownership, modes and harness/tool facts

## Fixes applied
- 4.1 — `modes/de/apply-de.md` rewritten (new `:10-13`, `:35`, `:59-73`): removed combined PDF, B1 auto-reject, international Tier-3 targets and SUBMIT. Defers to `workflow.md:9,109-112`, `_shared.md:86`, `profile.yml:154,160-162`, `_core.md:31`; German checklist keeps DACH vocabulary and the TSV merge path.
- 4.2 — `modes/de/angebot.md:5-25` delegates scoring to EN `_shared.md` (pre-score, hard gates, holistic score, Block G, confidence, Machine Summary); `:162-176` report template gained Block G + Machine Summary; `:178-198` deleted "Match-Durchschnitt" and the direct tracker edit.
- 4.3 — direct tracker edits removed: `oferta.md:222-241`, `apply.md:71-74,125-128`, `de/bewerben.md:46-49,107-111`, `de/angebot.md:178-198`, `de/_shared.md:173,183`, plus `tracker.md:16-19` and `followup.md:148` (found during sweep). All now 9-column TSV + `merge-tracker.mjs`.
- 4.4 — `modes/de/_shared.md:14-23` adds `_profile.md` as ALWAYS truth source + override rule; `:29-63` replaces generic "no primary" archetypes with real `profile.yml`/`_profile.md` priorities and the declared-primary tie-breaker; `:29-62` adds pre-score/hard gates/holistic score/Block G/confidence/Machine Summary/Germany gate/B1; `:181-191` replaces stale "Score 3.0 outside country" with the Germany-only hard gate; `:240-242` routes tools to TSV + merge.
- 4.5 — `config/resume-source.yml:1-13` → `project_root: "."`, `master.text: cv.md`, five targeted v6 PDFs (all resolve and exist). `scripts/cv-sync-check.mjs:16,44-67` parses YAML and checks fields that actually exist in `config/profile.yml`.
- 4.6 — `.claude/skills/career-ops/SKILL.md:11-17` always loads `_core.md`; routing table `:42-46` and menu `:79-83` add `vocab`, `research`, `interview-prep`, `pdf`, `update` (update = `node scripts/update-system.mjs check`, ask before apply); `:96-113` injects `_core.md` into subagents. Mirrored in `.opencode/skills/career-ops/SKILL.md:9-17`.
- 4.7 — `portals.yml`: removed `- "Backend"` / `- "Backend Engineer"` from `title_filter.negative`, corrected the stale comment, deleted the dead `location_priority` block. Only the positive LinkedIn query still mentions "Backend Engineer".
- 4.8 — examples regenerated (`config/profile.example.yml` now carries `declared_primary`, `hard_skips`, `blue_card`, `visa`, `culture_screen`, `master_profile`; `templates/portals.example.yml` has the live four-key schema and Germany-only filters). Integrity order unified to `verify → normalize → dedup → merge → verify` in `auto-pipeline.md:78` and `de/angebot.md:190-194`; tracker count unified to 9 in `tracker.md:7`; parallel-agent contradiction removed in `pipeline.md:14-18` and `de/pipeline.md:14`.
- 4.9 — `apply.md:1-8,23-50` and `de/bewerben.md:1-8,13,25` name OpenCode + Brave CDP `:9222` and `scripts/linkedin_apply_new_ui.mjs`; `modes/DIR_INDEX.md` and `templates/DIR_INDEX.md` refreshed.
- Extra consistency: `_core.md:26` Werkstudent rule → hard gate; `_reference.md` outside-DE row → HARD GATE, 90-day posting → legitimacy-only, stale Werkstudent rows removed; `_shared.md:189-196,206-207` tool/browser rows now describe Brave CDP + TSV route, not `applications.md` writes.

## Tests run
- `grep -rn "in applications.md\|in data/applications.md\|eintragen" modes/` — PASS, **no output** (baseline had 6 hits: `de/apply-de.md:85,125`, `de/angebot.md:149,151`, `de/_shared.md:183`, `apply.md:71`).
- `grep -rniE "edit (the )?(corresponding )?row|directly (into|in) .?data/applications|register in .?data/applications|Status in .?applications" modes/` — only negation sentences ("Never write directly into `data/applications.md`") in `full.md:21`, `auto-pipeline.md:70`, `oferta.md:224`. No affirmative direct edit.
- `node scripts/cv-sync-check.mjs` — PASS, exit 0, output: `=== career-ops sync check ===` / `All checks passed.` (baseline: exit 1 with `Resume master text not found: .../designer_cvs_v3/tests/extracted/master.txt` + `date_of_birth` placeholder warning).
- `node scripts/resume-source.mjs` — PASS: `textExists: true`, `pdfExists: true`; all five targeted v6 PDFs verified non-empty on disk.
- `grep -n "Backend" portals.yml` — only explanatory comment (`:147-148`) + positive LinkedIn search query (`:343`); js-yaml parse confirms `title_filter.negative.some(/backend/i) === false`.
- `node -e "...js-yaml parse..."` on `config/profile.example.yml`, `config/resume-source.yml`, `config/resume-source.example.yml`, `portals.yml`, `templates/portals.example.yml` — PASS, all parse; `portals.yml` top-level keys: `title_filter, location_filter, search_queries, tracked_companies` (no `location_priority`).
- `node --check scripts/cv-sync-check.mjs` — PASS.
- `grep -niE "combined|single pdf|auto-reject|Tier 3|London|Zurich|Paris|Amsterdam|SUBMIT via|submit via" modes/de/apply-de.md` — PASS, no matches.
- `grep -rn "_core.md" .claude/skills/career-ops/SKILL.md .opencode/skills/career-ops/SKILL.md` — PASS, always-load references present.
- NOT run (per protocol): `npm run scan`, the full integrity chain, any script writing `data/applications.md`, any vault write, git add/commit/checkout/stash.

## Decisions / contracts
- `config/resume-source.yml` is **gitignored** (`git check-ignore` confirms `.gitignore:25`), so the repoint will not appear in the coordinator's git diff/commit. It is applied on disk and verified by `cv-sync-check.mjs` / `resume-source.mjs`.
- Master CV truth = in-repo `cv.md`; PDF truth = `~/Mission - Job/sanket/designer_cvs_v6/pdfs`. The old v3 path was removed, not deleted from disk.
- Canonical tracker row = 9 columns: `num/date/company/role/status/score/pdf/report/notes`; status values from `_core.md:42-53` (no `Contacted`).
- `update` in the skill router is not a mode: it calls `node scripts/update-system.mjs check` (Agent 1 owns that script) and requires user confirmation before `apply`/`rollback`.
- Sequential-only browser work is the single rule across `pipeline.md`, `de/pipeline.md`, `_shared.md:204`, `workflow.md:146`.

## Requests to other agents / coordinator
- `COORDINATOR` — `modes/_profile.md:19-28` still calls Computer Vision "priority 2" while `:191-195` and `config/profile.yml` make it the declared primary but keep Python/software execution-first. I could not edit it (user-owned). Also note `config/resume-source.yml` is gitignored — confirm the change should be preserved in the delivered worktree.
- `AGENT 1` — router `update` now calls `node scripts/update-system.mjs check`; your ROOT fix must make that check report correctly from the repo root.

## Blockers
- None.
