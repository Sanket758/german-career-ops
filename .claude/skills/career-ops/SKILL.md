---
name: career-ops
description: AI job search command center -- evaluate offers, generate CVs, scan portals, track applications
user_invocable: true
args: mode
argument-hint: "[workflow | scan | full | deep | pdf | oferta | ofertas | apply | batch | tracker | pipeline | contacto | training | project | interview-prep | update]"
---

# career-ops -- Router

## Always-load context

Before resolving or executing **any** mode, read `modes/_core.md` — its header
declares "Always Load This". It owns canonical states, command routing and the
critical invariants (no auto-submit, no fake visa/German fluency, no mass
applications). For a German-language JD also read `modes/de/_shared.md` after the
English one; the German file keeps DACH vocabulary but delegates scoring to it.

Portable, on-demand skills are canonical under `.agents/skills/`; Claude
discovery entries under `.claude/skills/` point to those shared definitions.
Use `target-market-research` for user-scoped, sourced market research,
`german-cv-review` for Germany-focused CV feedback, and
`linkedin-job-workflows` only when the user requests LinkedIn-specific help.

## Mode Routing

Determine the mode from `{{mode}}`:

| Input | Mode |
|-------|------|
| (empty / no args) | `discovery` -- Show command menu |
| JD text or URL (no sub-command) | **`auto-pipeline`** |
| `oferta` | `oferta` |
| `ofertas` | `ofertas` |
| `contacto` | `contacto` |
| `deep` | `deep` |
| `training` | `training` |
| `project` | `project` |
| `tracker` | `tracker` |
| `pipeline` | `pipeline` |
| `apply` | `apply` |
| `scan` | `scan` |
| `full` | `full` |
| `workflow` | `workflow` |
| `batch` | `batch` |
| `patterns` | `patterns` |
| `followup` | `followup` |
| `vocab` | `vocab` (German technical vocabulary flashcards) |
| `research` | `research` (company intelligence brief) |
| `interview-prep` | `interview-prep` |
| `pdf` | `pdf` (separate CV / cover-letter PDFs only) |
| `update` | no mode — run `node scripts/update-system.mjs check`; ask the user before `apply`/`rollback` |

**Auto-pipeline detection:** If `{{mode}}` is not a known sub-command AND contains JD text (keywords: "responsibilities", "requirements", "qualifications", "about the role", "we're looking for", company name + role) or a URL to a JD, execute `auto-pipeline`.

If `{{mode}}` is not a sub-command AND doesn't look like a JD, show discovery.

---

## Discovery Mode (no arguments)

Show this menu:

```
career-ops -- Command Center

Available commands:
  /career-ops {JD}      → AUTO-PIPELINE: evaluate + report + PDF + tracker (paste text or URL)
  /career-ops pipeline  → Process pending URLs from inbox (data/pipeline.md)
  /career-ops oferta    → Evaluation only A-F (no auto PDF)
  /career-ops ofertas   → Compare and rank multiple offers
  /career-ops contacto  → LinkedIn power move: find contacts + draft message
  /career-ops deep      → Deep research prompt about company
  Resume PDFs are built and verified by the bundled resume builder or the user's configured local source.
  /career-ops training  → Evaluate course/cert against North Star
  /career-ops project   → Evaluate portfolio project idea
  /career-ops tracker   → Application status overview
  /career-ops apply     → Live application assistant (reads form + generates answers)
  /career-ops scan      → Scan portals and discover new offers
  /career-ops full      → FULL WORKFLOW: scan → evaluate → pipeline → PDF → Gmail tracker (one command)
  /career-ops workflow  → ONE GO: scan → pipeline → tailored resume + cover letter PDFs → application readiness
  /career-ops batch     → Batch processing with parallel workers
  /career-ops patterns  → Analyze rejection patterns and improve targeting
  /career-ops followup  → Follow-up cadence tracker: flag overdue, generate drafts
  /career-ops vocab     → German technical vocabulary flashcards (B1 → B2)
  /career-ops research  → Company intelligence brief
  /career-ops interview-prep → Company-specific interview preparation
  /career-ops pdf       → Resume artifacts via the user-owned resume source
  /career-ops update    → Check for upstream updates (ask before applying)

Inbox: add URLs to data/pipeline.md → /career-ops pipeline
Or paste a JD directly to run the full pipeline.
```

---

## Context Loading by Mode

After determining the mode, load the necessary files before executing:

### Modes that require `_shared.md` + `_profile.md` + their mode file:
Read `modes/_core.md` (always) + `modes/_shared.md` + `modes/_profile.md` + `modes/{mode}.md`
(for German JDs also `modes/de/_shared.md`).

Applies to: `auto-pipeline`, `oferta`, `ofertas`, `pdf`, `contacto`, `apply`,
`pipeline`, `scan`, `full`, `workflow`, `batch`, `vocab`, `research`, `interview-prep`

### Standalone modes (`_core.md` + their mode file):
Read `modes/_core.md` + `modes/{mode}.md`

Applies to: `tracker`, `deep`, `training`, `project`, `patterns`, `followup`

### Modes delegated to subagent:
For `scan`, `apply` (with Brave/Playwright), and `pipeline` (3+ URLs): launch as Agent with the content of `_core.md` + `_shared.md` + `modes/{mode}.md` injected into the subagent prompt.

```
Agent(
  subagent_type="general-purpose",
  prompt="[content of modes/_core.md]\n\n[content of modes/_shared.md]\n\n[content of modes/{mode}.md]\n\n[invocation-specific data]",
  description="career-ops {mode}"
)
```

Execute the instructions from the loaded mode file.
