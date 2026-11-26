# Multi-agent remediation handoff protocol (2026-11-26)

Four agents work **in parallel** on the P0 fixes from `ARCHITECTURE_FIX_PLAN.md`.
Git is clean at baseline commits `efd03cd` + `2810cc2`. This directory is the
**only** message bus between agents.

## Rules (mandatory)

1. **Read first:** `PROTOCOL.md`, your `TASK-<n>-*.md`, the matching phase in
   `ARCHITECTURE_REVIEW.md` and `ARCHITECTURE_FIX_PLAN.md`, then any existing
   `docs/agent-handoff/<other-agent>.md` status files.
2. **Write continuously:** update your own status file
   (`docs/agent-handoff/agent-<n>-<name>.md`) as you work and once more before
   finishing. Never edit another agent's status file.
3. **Strict file ownership:** only edit files listed as YOURS in your task file.
   If you need a change in someone else's file, write a `REQUEST TO` line in your
   status file; do not edit it.
4. **No git operations:** do not `git add`, `git commit`, `git checkout`, stash,
   or change branches. The coordinator commits at the end.
5. **No tracker writes while testing:** do not run the full integrity chain
   (doctor → verify → normalize → dedup → merge) or any script that writes
   `data/applications.md`. Run only your own targeted tests. The coordinator runs
   the full gate sequentially after all agents finish.
6. **No vault writes:** do not touch `docs/brain/` (Obsidian vault symlink) or
   the vault MCP. The coordinator owns knowledge persistence.
7. **No fabricated validation:** if a test cannot run, say so explicitly in the
   status file. Never claim a fix you did not apply.
8. **Prioritize:** work top-to-bottom in your task list; if time runs short,
   stop after the highest-value completed item and report what remains.

## Status file format

```markdown
# Agent <n> — <name> status

Updated: <ISO timestamp or "final">
State: IN_PROGRESS | DONE | BLOCKED

## Files changed
- `path` — one-line change

## Fixes applied
- P0.x — what changed, with `file:line` anchor

## Tests run
- `<command>` — PASS/FAIL + brief output

## Decisions / contracts
- Decisions other agents must know (e.g. new module exports)

## Requests to other agents / coordinator
- `AGENT n` — what you need and why

## Blockers
- None, or explicit blocker
```

## Ownership map (quick)

| Agent | Owns (exclusively) |
|---|---|
| 1 core | `scripts/update-system.mjs`, `scripts/workflow-orchestrator.mjs`, `scripts/lib/digest.mjs`, `scripts/generate-cover-letter-pdf.mjs`, `scripts/career_ops_cli.py`, `scripts/scan.mjs`, `scripts/lib/scan-plan.mjs`, `scripts/lib/ats-providers.mjs`, `scripts/test-*.mjs` |
| 2 tracker/dashboard | `scripts/lib/tracker-rules.mjs` (new), `scripts/lib/tracker-store.mjs` (new), `scripts/merge-tracker.mjs`, `dashboard/server/api.mjs`, `dashboard/src/**`, `dashboard/e2e/**`, `scripts/test-tracker-contract.mjs` (new) |
| 3 gmail | `gmail_agent/**`, `tests/**`, `scripts/gmail_sync.py`, `scripts/gmail_tracker.py`, `scripts/gmail_export.py`, `integrations/gmail_bridge.py`, `integrations/rejection_parser.py` |
| 4 modes/config | `modes/**`, `config/resume-source.yml`, `config/*.example.yml`, `portals.yml`, `templates/**`, `.claude/skills/career-ops/SKILL.md`, `.opencode/skills/career-ops/SKILL.md`, `scripts/cv-sync-check.mjs`, `docs/*.md` (except this handoff dir) |

Shared/no-go for all: `data/**`, `cv.md`, `config/profile.yml`, `modes/_profile.md`,
`reports/**`, `output/**`, `package.json`, `AGENTS.md`, `docs/brain/**`,
`docs/agent-handoff/**` (only your own status file).
