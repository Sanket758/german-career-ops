# Repository guidance

This file is the shared source of instructions for agents working in German Career Ops. Harness-specific entrypoints should defer here and add only their skill discovery locations.

## Project setup

Install dependencies and validate the checkout:

```bash
npm install
npx playwright install chromium
npm run doctor
```

Create user-owned configuration from the checked-in examples before running workflows:

```bash
cp config/profile.example.yml config/profile.yml
cp templates/portals.example.yml portals.yml
```

Add a user-owned CV source using `config/resume-source.example.yml` when the selected workflow needs it. Keep candidate identity, contact details, resume content, metrics, and targeting in ignored or otherwise user-owned files. Do not commit personal data, generated reports, or application artifacts.

## Integrity workflow

Before changing the application tracker, run the integrity steps in order:

1. `npm run doctor`
2. `node scripts/verify-pipeline.mjs`
3. `node scripts/normalize-statuses.mjs`
4. `node scripts/dedup-tracker.mjs`
5. `node scripts/merge-tracker.mjs`

Never add tracker entries by editing `data/applications.md` directly. Put additions in `batch/tracker-additions/` using the documented TSV format, then use the merge script.

## Data and privacy

- Treat profile, CV, tracker, scan, report, and output data as user-owned and sensitive.
- Prefer example configuration files for documentation and tests. Never copy real candidate facts into tracked examples.
- Do not require a private memory service, a local agent installation, or machine-specific paths to use this repository.
- Read `docs/DATA_CONTRACT.md` and `docs/SECURITY.md` before changing data ownership or secret handling.

## Workflow safety

- Confirm that a posting has a valid source URL before evaluating or tracking it. Do not reconstruct application URLs from job titles.
- Read the job description when a workflow decision depends on requirements that are not present in the scan listing.
- Keep CV and cover-letter PDFs as separate files.
- Do not submit applications, contact employers, or withdraw applications without the user's explicit direction.
- Use the relevant checked-in mode, configuration example, and script rather than creating a parallel workflow.

## Repository map

See [DIR_INDEX.md](DIR_INDEX.md) for the root map, [docs/DIR_INDEX.md](docs/DIR_INDEX.md) for durable documentation, and [resume/DIR_INDEX.md](resume/DIR_INDEX.md) for the resume tools.
