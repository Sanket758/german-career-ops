# Deep analysis — JD ↔ profile scoring (2026-11-26)

## Scope

Every place that "scores" a job in this repo was inspected, plus the upstream
copy at `/home/sanket758/Mission - Job/career-ops` and the three profile sources
in `/home/sanket758/Mission - Job`.

| Surface | File(s) | Role |
|---|---|---|
| Evaluation rubric (authoritative) | `modes/_shared.md`, `modes/oferta.md`, `modes/_profile.md`, `modes/_reference.md` | LLM assigns the 1-5 Global Score from A-F/G report blocks |
| Upstream rubric | `Mission - Job/career-ops/modes/_shared.md`, `oferta.md`, `calibrate.md` | Reference implementation of scoring philosophy |
| Legacy Python scorers | `scripts/linkedin_scan.py`, `scripts/advanced_linkedin_scan.py`, `scripts/job_background_scanner.py` | Keyword + location tallies (1-5) |
| Browser extension scorer | `extension/popup/popup.js`, `extension/content/content.js` | Visa/title/skills/urgency weights |
| Project ranking | `github-project-inventory.md` §13 | Weights for choosing which projects to show in a CV |
| Workflow triage | `scripts/lib/workflow-core.mjs` | Cheap title/location/seniority filters before LLM evaluation |

## Findings (severity ordered)

1. **CRITICAL — the German rubric defined the Global Score as a "weighted average of the 6 blocks A-F"**, and listed "Red flags" as an averaged dimension. That is mathematically incoherent (A-F are report sections of different kinds; G legitimacy is explicitly excluded from the score upstream) and diverges from upstream, which states: *holistic judgment integrating five dimensions, no arithmetic formula*. It also let a strong CV-match average bury a red flag. **Fixed**: report blocks and scoring dimensions are now explicitly separated; red flags are gates or downward adjustments; the holistic judgment is restored.

2. **CRITICAL — scoring was used where a hard gate belongs.** The legacy Python scorers actually *reward* intern/Werkstudent titles (`+1 type match`), directly contradicting CODE RED full-time-only. Upstream has an explicit dealbreaker gate. **Fixed in the new scorer/workflow**: `config/profile.yml → hard_skips` stops evaluation on an explicit JD sentence (Werkstudent/internship, freelance, sponsorship-required, annotation-core). Negations are not hits. Residual risk: the legacy Python scorers are untouched and must not be used for go/no-go decisions.

3. **HIGH — no evidence confidence or machine-readable score record.** Upstream requires `supported/partial/unknown` per dimension, `confidence: High/Medium/Low`, `confidence_gaps`, and a Machine Summary tying header/tracker/report together. The German fork had none, so a missing salary or inaccessible JD could be silently scored as "neutral". **Fixed**: confidence tiers + required Machine Summary in `_shared.md`/`oferta.md`; the new scorer returns `unknown` for absent salary and excludes unknown dimensions from the pre-score rather than zeroing them.

4. **HIGH — stale profile facts fed the scorer.** `config/profile.yml` still said German A2; `modes/_reference.md` said "A2/B1 → -2.0, automatic DQ". MASTER_PROFILE says B1. **Fixed**: B1 everywhere; C1 now scores down 1.0 without auto-discarding; reference table rewritten.

5. **MEDIUM — threshold drift.** `_shared.md` bands (4.5/4.0/3.5/<3.5), pipeline PDF generation at ≥3.0, workflow `min-score` default 3.0, and upstream's 4.0 "don't apply" line disagreed. **Partially fixed**: canonical bands documented and repeated in the report/tracker rule. `min-score=3.0` remains for *package preparation* only; READY does not mean "apply" — the Machine Summary band remains the decision surface.

6. **MEDIUM — profile priority conflict.** MASTER_PROFILE declares Computer Vision Engineer as primary; the repo's 2026-10-25 decision put Python/software first for German market volume. **Synthesised**: `target_roles.declared_primary = Computer Vision Engineer` recorded in `profile.yml`; execution order retained; `_profile.md` states CV and Python/software are co-primary for scoring and only genuine evidence ties are broken by market volume.

7. **MEDIUM — five divergent scorers.** Three Python `score_job` implementations, two duplicated extension `evaluateJob` implementations, and the prompt rubric disagree on what a score means. **Mitigated**: one deterministic, tested pre-score (`scripts/lib/jd-scoring.mjs` + `scripts/score-jd.mjs`) is now the single go/no-go gate in the workflow. It explicitly labels its output `triageScore` (advisory) so it cannot be mistaken for the Global Score. Legacy scorers remain for their old callers only.

8. **MEDIUM — posting age was not a scoring factor.** "Early to rise, early to win." Added a `freshness` dimension: ≤7d +0.3, ≤30d +0.1, ≤90d −0.3, >90d −1.0; unknown dates add no adjustment and appear as a gap. The global report should mention posting age explicitly.
9. **MEDIUM — scan results did not carry URLs in the human-readable log.** The scanner already owns the URL from the ATS payload, but the dry-run summary printed only company/title/location/date, which led to title-based URL guessing (false links). Fixed: `planScan` rejects URL-less jobs (`reason: 'url'`), `scan.mjs` prints the URL on every New-roles line, and real runs write `data/daily-scans/<date>.results.json` with full URL-bearing records. Workflow triage discards any URL-less item immediately.

10. **LOW — no calibration loop.** Upstream ships `calibrate.md`; this repo has no outcome→score feedback. Added to residual risks, not implemented (would require recorded outcomes).

## What changed

- Profile synced from MASTER_PROFILE / work-inventory answers / GitHub inventory:
  `config/profile.yml` (B1, declared primary, `hard_skips`, `culture_screen`,
  evidence metrics, v6 resume paths) and `modes/_profile.md` (project sets by
  job family, evidence rules, co-primary scoring rule).
- New deterministic scorer: `scripts/lib/jd-scoring.mjs`, `scripts/score-jd.mjs`,
  `scripts/test-jd-scoring.mjs` (7 tests), `npm run score:jd`.
- Workflow `prescore` phase blocks hard-skip items before evaluation.
- Rubric fixes in `modes/_shared.md`, `modes/oferta.md`, `modes/_reference.md`,
  `modes/workflow.md`.

## Verification

- `node --test scripts/test-jd-scoring.mjs` → **7/7 pass** (hard-gate negation,
  salary parsing, missing salary as unknown, senior/C1 red flags, family mapping).
- `node --test scripts/test-workflow.mjs` → **10/10 pass** after orchestrator changes.
- `node --check` on every changed JS/MJS file.
- Sample JD scored 4.9/5 advisory (CV family, €65K midpoint, Blue Card eligible);
  advertised as advisory, not as a Global Score.

## Residual risks / recommended next steps

1. Retire or refactor the three Python `score_job` functions so no code path rewards internships; they still use the old pre-CODE-RED model.
2. Add an outcome ledger + calibration report so score bands can be audited against real interview outcomes (advisory only — never auto-tune).
3. Replace the duplicated browser-extension `evaluateJob` functions with a shared module; today a full-time role is penalised there (`-2.0 visa`), the opposite of the German rubric.
4. Keep `min-score=3.0` for package prep but surface the canonical band prominently in `readiness.md` so a READY package is never mistaken for an apply recommendation.
