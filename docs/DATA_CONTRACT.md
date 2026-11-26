# Data Contract

This document defines which files belong to the **system** (auto-updatable) and which belong to the **user** (never touched by updates).

## User Layer (NEVER auto-updated)

These files contain your personal data, customizations, and work product. Updates will NEVER modify them.

| File | Purpose |
|------|---------|
| `cv.md` | The in-repo master CV text — lint/render truth for candidate-facing prose |
| `config/resume-source.yml` | Link to the master CV text and the verified targeted PDF suite (currently the v6 PDFs) |
| `config/profile.yml` | Your identity, targets, comp range, hard gates and location policy |
| `modes/_profile.md` | Your archetypes, narrative, negotiation scripts |
| `article-digest.md` | Your proof points from portfolio |
| `interview-prep/story-bank.md` | Your accumulated STAR+R stories |
| `portals.yml` | Your customized portal config (filters, queries, company list) |
| `data/applications.md` | Your application tracker (only via TSV merge) |
| `data/pipeline.md` | Your URL inbox |
| `data/scan-history.tsv` | Your scan history |
| `data/follow-ups.md` | Your follow-up history |
| `reports/*` | Your evaluation reports |
| `output/*` | Your generated cover letters and application exports |
| `jds/*` | Your saved job descriptions |

## System Layer (safe to auto-update)

These files contain system logic, scripts, templates, and instructions that improve with each release.

| File | Purpose |
|------|---------|
| `modes/_core.md` | Always-load core rules, canonical states and command routing |
| `modes/_shared.md` | Scoring system, global rules, tools |
| `modes/oferta.md` | Evaluation mode instructions |
| `modes/pdf.md` | Resume artifact selection instructions |
| `modes/scan.md` | Portal scanner instructions |
| `modes/batch.md` | Batch processing instructions |
| `modes/apply.md` | Application assistant instructions |
| `modes/auto-pipeline.md` | Auto-pipeline instructions |
| `modes/contacto.md` | LinkedIn outreach instructions |
| `modes/deep.md` | Research prompt instructions |
| `modes/ofertas.md` | Comparison instructions |
| `modes/pipeline.md` | Pipeline processing instructions |
| `modes/project.md` | Project evaluation instructions |
| `modes/tracker.md` | Tracker instructions |
| `modes/training.md` | Training evaluation instructions |
| `modes/patterns.md` | Pattern analysis instructions |
| `modes/followup.md` | Follow-up cadence instructions |
| `modes/interview-prep.md`, `modes/research.md`, `modes/vocab.md` | Interview, company and vocabulary modes |
| `modes/workflow.md`, `modes/full.md` | One-go orchestrated workflows |
| `modes/de/*` | German language modes (except the user-owned `modes/de/_profile.md`, if present) |
| `config/*.example.yml` | Example configs for new users |
| `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `HERMES.md` | Harness instructions |
| `*.mjs` | Utility scripts |
| `scripts/**` | Pipeline, scanner and tracker scripts |
| `batch/batch-prompt.md`, `batch/batch-runner.sh` | Batch worker prompt/orchestrator |
| `dashboard/*` | React + Express dashboard (not a Go TUI) |
| `templates/*` | Base templates |
| `fonts/*` | Self-hosted fonts |
| `.claude/skills/*`, `.opencode/skills/*` | Skill definitions |
| `docs/*` | Documentation (including `docs/DATA_CONTRACT.md`) |
| `VERSION` | Current version number |

## The Rule

**If a file is in the User Layer, no update process may read, modify, or delete it.**

**If a file is in the System Layer, it can be safely replaced with the latest version from the upstream repo.**
