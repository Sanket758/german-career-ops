---
name: linkedin-job-workflows
description: Help users plan and carry out optional LinkedIn job-search workflows while keeping account access, automation, and applications under user control.
---

# Optional LinkedIn job workflows

Use this skill only when the user asks for LinkedIn-specific help. First clarify the requested outcome: search strategy, evaluating a posting, preparing profile text, organizing saved jobs, or help with an application. LinkedIn workflows are optional and must not become the default job-search route.

## User-controlled workflow

- Prefer a search plan, review, or draft that the user can inspect. Use only the LinkedIn access method and integration that the user has configured and requested.
- Treat LinkedIn's interface, labels, and available actions as changeable. Inspect the live interface and current integration instructions before describing or automating a specific sequence; do not rely on remembered selectors or undocumented UI behavior.
- Keep account credentials, cookies, browser storage, profile data, and application answers private. Never ask the user to paste credentials into chat or expose stored session data in output.
- Do not automate account creation, connection requests, messaging, or application submission by default. For any consequential action, obtain the user's explicit direction for that action and verify the resulting state before reporting completion.
- Do not invent profile facts, qualifications, salary expectations, or answers. Ask about information that cannot be established from material the user supplied.
- Record job-search notes only in a user-owned location chosen for that workflow. Do not copy account-specific history, private targets, or session traces into this reusable skill.

## Repository integrations

If the user asks to use this repository's LinkedIn integration, inspect the relevant maintained integration documentation and source first, then explain its actual capabilities and limits. The optional scanner under `integrations/linkedin-scan/` is separate from application workflows; do not infer that a read-only scanner can apply, message, or alter the account. Follow any current, user-provided runbook for interactive work.
