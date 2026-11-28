# Security Policy

## Reporting a Vulnerability

**Do NOT open a public issue for security vulnerabilities.**

Instead, please email **hi@santifer.io** with:

1. Description of the vulnerability
2. Steps to reproduce
3. Potential impact
4. Suggested fix (if any)

You will receive a response within 72 hours. We will work with you to understand and address the issue before any public disclosure.

## Scope

Security issues in the following are in scope:

- **Scripts** (`*.mjs`) — command injection, path traversal, SSRF
- **Dashboard** (`dashboard/`) — any Go binary vulnerabilities
- **Templates** (`templates/`) — XSS in generated HTML/PDF
- **Configuration** — secrets exposure, unsafe defaults

## Secret scanning in git hooks

This machine uses `core.hooksPath=/home/sanket758/.git-hooks` (set in the
user-level git config). Its `pre-commit` hook runs `secret-scan.py --staged`,
which scans only **added lines in staged files** for API keys, tokens, private
keys and credential assignments. A match exits non-zero and blocks the commit.
The same rules are kept in `scripts/check_secrets.py`, which also supports
`--pre-push`, `--range BASE HEAD` and `--files PATH...` for manual checks.

Verified 2026-11-28: a staged fake GitHub token was blocked by both the repo
checker and the global pre-commit hook. The documented escape hatch is
`git commit --no-verify`; use it only for a confirmed false positive, after
adding a narrow allowlist entry in the checker.

This is a **machine-level** hook, not a tracked repo file. A fresh clone needs
the same global `core.hooksPath` (or an equivalent hook) for the gate to apply.

## Out of Scope

- Issues in third-party dependencies (report upstream)
- Issues requiring physical access to the user's machine
- Social engineering attacks
- career-ops is a local tool — there is no hosted service to attack

## Disclosure Policy

We follow coordinated disclosure. Once a fix is released, we will credit the reporter (unless they prefer anonymity) in the release notes.
