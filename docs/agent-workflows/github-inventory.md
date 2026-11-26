# GitHub Inventory Onboarding

This workflow creates the user's private repository inventory at
`data/github-project-inventory.md`. It is intentionally generated at runtime;
the repository must not contain a maintainer's inventory or GitHub token.

## Agent procedure

1. Check whether `data/github-project-inventory.md` exists.
2. If it is missing:
   - Inform the user that career-ops needs their GitHub repository inventory to extract real project evidence, tech stack details, and quantifiable metrics for CV tailoring and offer matching.
   - Check if GitHub CLI (`gh`) is installed:
     ```bash
     gh --version
     ```
     If `gh` is not found, guide the user to install it for their system (e.g. `sudo apt install gh`, `brew install gh`, `winget install GitHub.cli`, or via https://cli.github.com/).
   - Check authentication status:
     ```bash
     gh auth status
     ```
     If unauthenticated, ask the user to run `gh auth login` interactively in their terminal (select **GitHub.com** -> **HTTPS** -> **Login with a web browser** or device code).
   - **Security mandate**: NEVER ask the user to paste a personal access token, password, or credentials into chat. All authentication must be handled directly by the user via `gh auth login`.
3. Once authenticated, run:
   ```bash
   npm run github:inventory
   ```
   (Alternatively: `node scripts/create-github-inventory.mjs`)
4. The script queries the GitHub API (`user/repos`), extracts descriptions and README summaries, and writes `data/github-project-inventory.md`.
5. Read `data/github-project-inventory.md` and use the real repository descriptions, topics, and metrics as factual ground truth for CV generation and job evaluation.
6. When the user adds new projects or requests an update, rerun `npm run github:inventory`.

## Supported agent hosts

This document is the canonical workflow across all agent environments:
- **Claude Code**: Referenced from `CLAUDE.md`.
- **OpenCode**: Referenced from `AGENTS.md`.
- **Gemini / Antigravity**: Referenced from `GEMINI.md`.
- **Hermes**: Referenced from `HERMES.md`.

All agent hosts should trigger this onboarding whenever `data/github-project-inventory.md` is absent before running pipeline evaluations.

## Privacy contract

`data/github-project-inventory.md` is private user data and is strictly gitignored. Never commit it to git, include its contents in public issues or PRs, or send it outside the user's workspace without explicit permission.