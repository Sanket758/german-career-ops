# Plan (final) — One-Go Application Workflow (`/career-ops workflow`)

Date: 2026-11-26
Status: ACCEPTED after planner critique — implementation follows

## Goal

One command that carries a job from discovery to an application-ready package:

`init → preflight → scan → triage → prescore → evaluate (agent) → skill-humanize → record → pdf → readiness → finalize`

Nothing is auto-submitted; no tracker file is edited by hand.

## Decisions after planner critique

1. **CV PDF source.** `generate-pdf.mjs --type=cv` is disabled (exits 2). The authoritative tailored resumes are pre-built ATS-gated variants. `config/resume-source.yml` points at a **missing** v3 directory; the live variants are `~/Mission - Job/sanket/designer_cvs_v6/pdfs/` (AI Engineer, Computer Vision, Data Annotation, Python Engineer, Software Engineer). The `pdf` phase selects a variant by role keywords (overridable via `record --cv-pdf`), verifies it with `pdfinfo`/`pdftotext`, and copies it to `output/cv-<company>-<date>.pdf`. No new CV renderer is invented.
2. **Readiness baseline.** `verify-pipeline.mjs` currently reports ~48 pre-existing errors. The gate is **baseline-delta**: no *new* errors attributable to this run, not global zero.
3. **URL contract (2026-11-26).** The scanner already holds the posting URL from the ATS payload. `planScan` rejects any job without a valid `http(s)` URL (`reason: 'url'`), `scan.mjs` prints the URL in the New-roles log, and a URL-bearing `data/daily-scans/<date>.results.json` is written for real runs. Triage discards URL-less items immediately. Downstream never reconstructs URLs from titles — that produced false links in the first test run. A posting must also be live (optional `check-liveness.mjs`) before evaluation.
4. **Posting age is a scoring factor.** `score-jd.mjs` parses `**Date:**`/`publishedAt`/`N days ago` (or `--posted=YYYY-MM-DD`) and adds a `freshness` dimension: ≤7d +0.3, ≤30d +0.1, ≤90d −0.3, >90d −1.0. Unknown dates add no adjustment and are reported as a gap.
5. **Humanizer is a skill, not an orchestrator phase.** The agent writes the body-only text, loads the `humanize-browser` skill, then reassembles the metadata header + `<!-- humanized: YYYY-MM-DD -->` and lints before `record`. Cloudflare `403` → item BLOCKED, no workaround. An explicitly approved hand-written pass is accepted via `record --hand-written-approved`.
6. **Finalize is mandatory.** `data/pipeline.md` uses `## Pendientes` (scanner) and `## Pending` (mode doc) — the parser handles both, plus `URL | Company | Role`, `URL | UNRESOLVED …`, and `[!]` lines. `finalize` moves processed URLs to `- [x] #NNN | URL | Company | Role | Score/5 | PDF ✅/❌` so the next run does not re-select them.
7. **Liveness is opt-in** (`--check-liveness`), parsing `check-liveness.mjs` stdout per URL; default triage uses dead-link/expired markers only. Uncertain liveness = `needs-review`, never a silent skip.
8. **Fit gates reuse** `buildTitleFilter` / `buildLocationFilter` / `buildTitleLocationFilter` from `scripts/lib/role-filter.mjs` with `portals.yml` config. No new keyword blacklist. Missing location → `needs-review`.
9. **Clearance/visa** is an explicit `record --clearance=required|clear` field judged by the agent from the JD; no heuristic parser. `required` → BLOCKED for human decision (§20 / Ü2/Ü3 rule).
10. **Tracker semantics.** New TSV rows use 9 columns with `[###](reports/###-….md)` markdown links so `verify-pipeline.mjs` validates them and `merge-tracker.mjs` dedups by report number. IDs allocated sequentially from max(existing rows, pending TSVs). `readiness` refuses to run when unrelated pending TSVs exist. Snapshot `applications.md` before/after and report any change outside the staged rows.
11. **Dry run honesty.** `scan` propagates `--dry-run` to `scan.mjs` and passes a pinned `--date=YYYY-MM-DD`; new-offer count comes from `data/daily-scans/<date>.tsv`. In dry-run, no tracker writes and no finalize.
12. **Lean v1 state.** One `manifest.json` + one `work-order.json` (atomic temp-write + rename) + one `run.log`. No events.jsonl.
13. **German letters.** Renderer hardcodes English salutation/closing. Add a surgical `--lang=de` flag to `generate-cover-letter-pdf.mjs` (4 string swaps + `html lang`), driven by `record --lang`; default `en` preserves current behavior.
14. **OpenCode discovery.** The repo skill lives at `.claude/skills/career-ops/`; add a thin in-repo `.opencode/skills/career-ops/SKILL.md` wrapper so `/career-ops workflow` is discoverable in OpenCode without duplicating the router.

## Files to add

| File | Purpose |
|---|---|
| `scripts/lib/workflow-core.mjs` | Pure helpers: inbox parser, fit gates, score parser, variant selection, artifact names, humanized marker, baseline diff, TSV builder, ID allocator, readiness verdict |
| `scripts/workflow-orchestrator.mjs` | Phase CLI, sequential child-process spawning, atomic state writes, snapshots |
| `scripts/test-workflow.mjs` | node:test fixtures for the pure helpers (no network/browser) |
| `modes/workflow.md` | Agent runbook for the LLM gaps + exact commands |
| `.opencode/skills/career-ops/SKILL.md` | Thin OpenCode wrapper |
| `docs/workflow-plan.md` | This plan |

## Files to edit (surgical only)

- `.claude/skills/career-ops/SKILL.md` — add `workflow` to argument-hint, routing table, discovery menu, context-loading list.
- `README.md` — one usage line.
- `package.json` — one `"workflow": "node scripts/workflow-orchestrator.mjs"` script.
- `modes/full.md` — one cross-link line (workflow is the one-go superset).
- `scripts/generate-cover-letter-pdf.mjs` — `--lang=de|en` support only.

**No changes** to `scan.mjs`, `generate-pdf.mjs`, `merge-tracker.mjs`, `verify-pipeline.mjs`, `data/applications.md`, or any other dirty user file.

## State contract

```
data/workflow-runs/<run-id>/
  manifest.json     # config, phase results, date, dryRun, baseline, snapshots
  work-order.json   # items: selected|skipped|needs-review|drafted|pdf-ready|READY|SKIP|BLOCKED
  run.log           # append-only phase log
  readiness.json / readiness.md
```

Canonical item fields: `id, url, company, role, sourceLine, fit, liveness, clearance, lang, report, letterMd, cvPdf, letterPdf, verdict, reasons[]`.

## Readiness gate (all reasons collected, first failure sets verdict)

report header + score ≥ `--min-score` (3.0) · not expired · fit gates · clearance != required · humanized marker + style tag · CV PDF ≤ `--max-cv-pages` (default 2 — all five production variants are 2 pages) & searchable · letter PDF exactly 1 page & searchable · distinct conventional filenames · one staged TSV row with sequential ID · merge succeeded · cv-sync-check has no *new* WARN/ERROR lines vs baseline · no new verify-pipeline errors vs baseline.

Verdicts: `READY`, `SKIP` (cheap filter), `BLOCKED` (human action). Exit 0 = no BLOCKED, 1 = BLOCKED, 2 = usage/config error.

## Verification

15. `node --test scripts/test-workflow.mjs` — pure helpers with real-file fixtures.
16. `init --dry-run`, `triage --dry-run` against real `data/pipeline.md`; hash `applications.md`, `pipeline.md`, `scan-history.tsv` before/after → unchanged.
17. `pdf`/`readiness`/`finalize` against temp-dir fixtures (stub variant dir via env) → two distinct PDFs, one TSV row, no new verify errors, pending URL finalized.
18. Negative fixtures: 403 → BLOCKED, low score → no package, missing poppler → BLOCKED, unrelated pending TSV → refusal.
19. Read-only smoke: `npm run doctor`, baseline verify unchanged, `git status` shows only additive files + surgical edits.
