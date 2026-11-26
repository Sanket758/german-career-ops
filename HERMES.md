# Career-Ops — Hermes Agent Guidelines

This file provides system instructions and high-signal operational guidance for Hermes agents running in `career-ops`.

## Setup & Health Check

Run on session start:
```bash
# 1. Update check
node scripts/update-system.mjs check

# 2. System diagnostics
npm run doctor

# 3. Compact session state refresh
node scripts/init-session.mjs --force
```

## Required User Files

- `config/profile.yml` — candidate details, target roles, narrative, comp targets (copied from `config/profile.example.yml`).
- `config/resume-source.yml` — points to the local or external resume source (copied from `config/resume-source.example.yml`).
- `portals.yml` — portal scanner configuration (copied from `templates/portals.example.yml`).
- `data/github-project-inventory.md` — private repository inventory.

## GitHub Inventory Onboarding

Before evaluating jobs or generating CV content, check if `data/github-project-inventory.md` exists.
If missing, follow [docs/agent-workflows/github-inventory.md](docs/agent-workflows/github-inventory.md):
1. Verify GitHub CLI is installed (`gh --version`). If not, guide user to install it.
2. Check authentication (`gh auth status`). If not authenticated, prompt user to run `gh auth login` in terminal. Never ask for credentials or tokens in chat.
3. Run `npm run github:inventory` to generate `data/github-project-inventory.md`.
4. Use the repository descriptions, topics, and metrics as verified project evidence.

## Pipeline Integrity Rules

1. **Never edit `applications.md` directly to add entries.** Write TSVs to `batch/tracker-additions/` and run `node scripts/merge-tracker.mjs`.
2. Pipeline order:
   `npm run doctor` → `node scripts/verify-pipeline.mjs` → `node scripts/normalize-statuses.mjs` → `node scripts/dedup-tracker.mjs` → `node scripts/merge-tracker.mjs`.
3. User customization belongs in `modes/_profile.md` or `config/profile.yml`. Never edit `modes/_shared.md` for user-specific data.

## Resume Building

Resume PDFs are built with `bash build_resume.sh` using the user's YAML data in `resume/data/resume.yaml`. Never commit personal CV data or generated PDFs.

