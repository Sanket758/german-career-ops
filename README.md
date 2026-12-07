# German Career Ops

German Career Ops is a local, configurable toolkit for organizing a job search in Germany. It combines job discovery, job-description review, application tracking, a dashboard, and optional CV build and review tools. AI-assisted evaluation is a decision aid; users remain responsible for reviewing materials and submitting applications.

## Quick start

Requirements: Node.js 18 or newer, npm, and Chromium through Playwright for browser workflows.

```bash
npm install
npx playwright install chromium
npm run doctor
```

Create private configuration from the examples and add your own information:

```bash
cp config/profile.example.yml config/profile.yml
cp templates/portals.example.yml portals.yml
```

Add your CV or configure a resume source when your workflow needs it. Keep candidate details, contact information, CVs, metrics, application history, and generated files in user-owned or ignored files. Review [the data contract](docs/DATA_CONTRACT.md) and [security guidance](docs/SECURITY.md) before connecting external services.

Enable the local pre-commit privacy check after cloning:

```bash
git config core.hooksPath .githooks
```

The hook blocks private file paths and checks staged text for the name, phone, and location in your ignored `config/profile.yml`. It never prints matched values. Email is intentionally not part of this check; add or remove markers by editing the local profile fields that the checker reads.

## Common commands

| Command | Purpose |
|---|---|
| `npm run doctor` | Check local prerequisites and configuration |
| `npm run scan` | Scan configured job sources |
| `npm run jds:fetch -- --results=data/daily-scans/YYYY-MM-DD.results.json` | Fetch descriptions for a scan results file |
| `npm run workflow -- --help` | Show workflow orchestrator options |
| `npm run dashboard` | Start the local dashboard |
| `npm run dashboard:build` | Build the dashboard |
| `npm run verify` | Check tracker integrity |
| `npm run cover-letter -- --all` | Render prepared cover-letter drafts in `output/` |
| `bash resume/build_resume.sh` | Build the bundled CV after creating user-owned resume data |

See [Setup](docs/SETUP.md) for configuration and [Architecture](docs/ARCHITECTURE.md) for how the components fit together. Each command's options are shown by its script's help output where available.

## Personal data and integrations

The repository provides templates and code; it does not provide a hosted account or receive your CV, profile, tracker, or application history. Local workflows may send data to services you configure, such as an AI provider, job board, browser session, or GitHub. Review each integration's behavior and terms before use. Store credentials in the appropriate local environment or provider login flow, never in source files or chat.

## Repository map

- `config/` — configuration examples and resume-source settings
- `templates/` — portal and status examples
- `modes/` — evaluation and workflow instructions
- `scripts/` — scanners, workflow orchestration, diagnostics, and tracker utilities
- `dashboard/` — local web dashboard
- `resume/` — bundled CV builder, verifier, and configurable German CV checker
- `docs/` — setup, architecture, data ownership, security, and workflow guidance
- `data/`, `reports/`, `output/` — user data and generated artifacts; keep private

## License

MIT. See [LICENSE](LICENSE).
