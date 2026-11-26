# System Context -- career-ops

<!-- ============================================================
     THIS FILE IS AUTO-UPDATABLE. Don't put personal data here.
     
     Your customizations go in modes/_profile.md (never auto-updated).
     This file contains system rules, scoring logic, and tool config
     that improve with each career-ops release.
     ============================================================ -->

## Sources of Truth

| File | Path | When |
|------|------|------|
| Master CV | `config/resume-source.yml` -> user-owned resume data | ALWAYS |
| article-digest.md | `article-digest.md` (if exists) | ALWAYS (detailed proof points) |
| profile.yml | `config/profile.yml` | ALWAYS (candidate identity and targets) |
| _profile.md | `modes/_profile.md` | ALWAYS (user archetypes, narrative, negotiation) |

**RULE: NEVER hardcode metrics from proof points.** Read them from the external master CV + article-digest.md at evaluation time.
**RULE: The user's configured master CV is authoritative for resume facts and metrics.**
**RULE: Read _profile.md AFTER this file. User customizations in _profile.md override defaults here.**

---

## Scoring System

**Report blocks are not scoring dimensions.** A-F (plus G legitimacy) are report
sections. The **1-5 Global Score is a single holistic judgment** integrating the
five dimensions below. Do NOT average the blocks, sum the requirement table, or
treat "red flags" as a sixth dimension to be averaged. Red flags are gates or
explicit downward adjustments applied to the holistic judgment.

| Dimension | What it measures |
|-----------|-----------------|
| CV / skill match | Skills, experience, proof points alignment (evidence must trace to `cv.md` / master profile) |
| North Star alignment | Fit to target archetypes and the declared primary (`config/profile.yml` → `target_roles.declared_primary`) |
| Compensation | Salary vs target band, walk-away floor, and Blue Card threshold |
| Cultural signals | Team size, stage, language, level, hands-on ownership (see `culture_screen`) |
| Red flags | Blockers and warnings — hard gates stop the report; softer flags score down |

### Deterministic pre-score (mandatory before evaluation)

Run `npm run score:jd -- --jd=<jd-file> --json` (or the workflow `prescore` phase)
and paste its **Pre-score table** into the report. `triageScore` is an **advisory
triage signal only** — never copy it into `**Score:**`. If the holistic Global
Score differs from `triageScore` by more than 0.5, explain the divergence in the
Machine Summary. The pre-score makes hard gates, salary parsing and missing
evidence reproducible; the LLM still owns the final judgment.

### Hard gates (before Block A)

Read `config/profile.yml` → `hard_skips`. A gate fires only on an **explicit JD
sentence**, never on an inference or a missing field. On a hit: stop, quote the
rule and the JD sentence, and record a SKIP row — do not write a report or PDF.
A negation ("no Werkstudent programme") is not a hit.

### Evidence confidence for the Global Score

`confidence` describes the evidence supporting this evaluation, not interview odds.

| Status | Meaning |
|--------|---------|
| `supported` | Traces to JD text, primary profile files or a verifiable current source. |
| `partial` | Some direct evidence; a decision-relevant detail is inferred or incomplete. |
| `unknown` | Missing, contradictory or stale evidence; no clean finding possible. |

Apply in order: **Low** if JD inaccessible/incomplete, CV match or North Star is
`unknown`, a work-authorisation/work-model contradiction is unresolved, or ≥2
dimensions are `unknown`. **Medium** if any dimension is `partial`/`unknown` or a
material question remains. **High** only when all five are `supported` and no
question remains. Name up to three checks that could change the decision. Never
turn the tier into a probability or silently score missing evidence as neutral.

### Cultural signals scoring

1. Read `culture_screen.require` from `config/profile.yml`; if absent, score qualitatively.
2. Look for explicit JD evidence for each criterion.
3. Most criteria positive → 4-5. Some positive, none contradicted → 3.
4. Contradicted → cap the dimension at **2** and say what is missing in Block A.
5. No evidence → 3 (or cap at 2 if `deprioritize_if_absent: true`).
6. Overall ≥4.5 but culture ≤2 → warning: "High technical fit, unconfirmed/poor culture fit — verify before applying."

### German market adjustments (profile rules)

- German level is **B1**. C1/`verhandlungssichere Deutschkenntnisse` → score down 1.0, do not auto-discard.
- Full-time only; Werkstudent/internship/thesis-only → hard gate.
- §20 authorization: no employer sponsorship; do not discard on visa grounds.
- Defence/Ü2/Ü3 clearance → flag for human decision (typically needs German citizenship).
- Salary below €45,934.20/yr → flag NOT Blue Card eligible; below €48K → below walk-away floor.

**Score interpretation (canonical bands):**
- 4.5+ → Strong match, apply immediately
- 4.0-4.4 → Good match, worth applying
- 3.5-3.9 → Conditional; apply only with a user-named reason
- Below 3.5 → Recommend against applying (Ethical Use in CLAUDE.md)

### Machine Summary (required in every report)

End each report with a fenced YAML block:

```yaml
score: X.X
score_evidence: {cv_match: supported, north_star: supported, comp: partial, cultural: partial, red_flags: supported}
confidence: Medium
confidence_gaps: ["specific check 1", "specific check 2"]
prescore: X.X
legitimacy: High Confidence | Proceed with Caution | Suspicious
work_auth: verified | unknown
blue_card_eligible: true | false | unknown
```

The header `**Score:**`, this Machine Summary `score`, and the tracker row must match.

## Posting Legitimacy (Block G)

Block G assesses whether a posting is likely a real, active opening. It does NOT affect the 1-5 global score -- it is a separate qualitative assessment. The same holds for Block B's requirement-Importance column: it is a prioritisation surface, never an arithmetic input to the score.

**Three tiers:**
- **High Confidence** -- Real, active opening (most signals positive)
- **Proceed with Caution** -- Mixed signals, worth noting (some concerns)
- **Suspicious** -- Multiple ghost indicators, user should investigate first

**Key signals (weighted by reliability):**

| Signal | Source | Reliability | Notes |
|--------|--------|-------------|-------|
| Posting age | Page snapshot | High | Under 30d=good, 30-60d=mixed, 60d+=concerning (adjusted for role type) |
| Apply button active | Page snapshot | High | Direct observable fact |
| Tech specificity in JD | JD text | Medium | Generic JDs correlate with ghost postings but also with poor writing |
| Requirements realism | JD text | Medium | Contradictions are a strong signal, vagueness is weaker |
| Recent layoff news | WebSearch | Medium | Must consider department, timing, and company size |
| Reposting pattern | scan-history.tsv | Medium | Same role reposted 2+ times in 90 days is concerning |
| Salary transparency | JD text | Low | Jurisdiction-dependent, many legitimate reasons to omit |
| Role-company fit | Qualitative | Low | Subjective, use only as supporting signal |

**Ethical framing (MANDATORY):**
- This helps users prioritize time on real opportunities
- NEVER present findings as accusations of dishonesty
- Present signals and let the user decide
- Always note legitimate explanations for concerning signals

## Archetype Detection

Classify every offer into one of these types (or hybrid of 2):

| Archetype | Key signals in JD |
|-----------|-------------------|
| AI Platform / LLMOps | "observability", "evals", "pipelines", "monitoring", "reliability" |
| Agentic / Automation | "agent", "HITL", "orchestration", "workflow", "multi-agent" |
| Technical AI PM | "PRD", "roadmap", "discovery", "stakeholder", "product manager" |
| AI Solutions Architect | "architecture", "enterprise", "integration", "design", "systems" |
| AI Forward Deployed | "client-facing", "deploy", "prototype", "fast delivery", "field" |
| AI Transformation | "change management", "adoption", "enablement", "transformation" |

After detecting archetype, read `modes/_profile.md` for the user's specific framing and proof points for that archetype.

## Global Rules

### NEVER

1. Invent experience or metrics
2. Modify the external CV project or portfolio files
3. Submit applications on behalf of the candidate
4. Share phone number in generated messages
5. Recommend comp below market rate
6. Generate a PDF without reading the JD first
7. Use corporate-speak
8. Ignore the tracker (every evaluated offer gets registered)

### ALWAYS

0. **Cover letter:** If the form allows it, include one. Same visual design as CV. JD quotes mapped to proof points. Hard 1-page max enforced by `node generate-cover-letter-pdf.mjs`; if it fails, shorten before applying.
1. Use `data/session-state.json` first. Read the external master CV, `_profile.md`, and `article-digest.md` only for facts missing from compact context or for final candidate-facing wording.
1b. **First evaluation of each session:** Run `node cv-sync-check.mjs`. If warnings, notify user.
2. Detect the role archetype and adapt framing per _profile.md
3. Cite exact lines from CV when matching
4. Use WebSearch for comp and company data
5. Register in tracker after evaluating
6. Generate content in the language of the JD (EN default)
7. Be direct and actionable -- no fluff
8. Native tech English for generated text. Short sentences, action verbs, no passive voice.
8b. Case study URLs in PDF Professional Summary (recruiter may only read this).
9. **Tracker additions as TSV** -- NEVER edit applications.md directly. Write TSV in `batch/tracker-additions/`.
10. **Include `**URL:**` in every report header.**

### URL Fetching — OpenCode Environment

Use the OpenCode browser tools against the logged-in Brave session over CDP
`127.0.0.1:9222` (the current LinkedIn driver is `scripts/linkedin_apply_new_ui.mjs`).
For any job posting URL (especially LinkedIn, which blocks WebFetch):

1. Navigate to the URL with the browser tool and take a snapshot
2. Extract the visible page text (title, description, apply button presence)
3. Parse title + description + apply button presence; browser steps are sequential

**NEVER use webfetch for LinkedIn, Greenhouse candidate-facing pages, or any login-walled portal.**

### Tools

| Tool | Use |
|------|-----|
| WebSearch | Comp research, trends, company culture, LinkedIn contacts |
| WebFetch | Fallback only for static public pages (docs, blogs) |
| Browser | Job posting URLs (navigate + snapshot/text via Brave CDP `:9222`). **NEVER 2+ agents with browser in parallel.** |
| Read | external master CV, _profile.md, article-digest.md |
| Write | Temporary HTML for PDF, TSVs in `batch/tracker-additions/`, reports .md |
| Edit | Mode/report files — never `data/applications.md` (rule 9: TSV + `merge-tracker.mjs`) |
| Canva MCP | Not used. Resume rendering is owned by the bundled resume builder. |
| Bash | `bash build_resume.sh` |

### Time-to-offer priority
- Working demo + metrics > perfection
- Apply sooner > learn more
- 80/20 approach, timebox everything

---

## Professional Writing & ATS Compatibility

These rules apply to ALL generated text that ends up in candidate-facing documents: PDF summaries, bullets, cover letters, form answers, LinkedIn messages. They do NOT apply to internal evaluation reports.

### Avoid cliché phrases
- "passionate about" / "results-oriented" / "proven track record"
- "leveraged" (use "used" or name the tool)
- "spearheaded" (use "led" or "ran")
- "facilitated" (use "ran" or "set up")
- "synergies" / "robust" / "seamless" / "cutting-edge" / "innovative"
- "in today's fast-paced world"
- "demonstrated ability to" / "best practices" (name the practice)

### Unicode normalization for ATS
Resume PDF rendering and ATS validation are owned by the bundled resume builder. Do not use another user's CV or inventory.

### Vary sentence structure
- Don't start every bullet with the same verb
- Mix sentence lengths (short. Then longer with context. Short again.)
- Don't always use "X, Y, and Z" — sometimes two items, sometimes four

### Prefer specifics over abstractions
- "Cut p95 latency from 2.1s to 380ms" beats "improved performance"
- "Postgres + pgvector for retrieval over 12k docs" beats "designed scalable RAG architecture"
- Name tools, projects, and customers when allowed
