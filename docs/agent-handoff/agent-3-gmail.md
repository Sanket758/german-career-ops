# Agent 3 — Gmail status

Updated: final
State: DONE

## Files changed
- `gmail_agent/state_machine.py` — tracker/alias vocabulary, case-insensitive normalization, Evaluated→Applied, SKIP/DISCARDED terminal, `to_tracker_status`.
- `gmail_agent/sync.py` — ambiguous→REVIEW, shared `conn` for event writers, tracker-label writes, real `last_error`, `review_queue`.
- `gmail_agent/classifier.py` — lowercase + dedupe catalog, explicit EVENT_TYPES tie-break.
- `gmail_agent/tracker_additions.py` (new) — 9-column TSV writer; never writes `applications.md`.
- `gmail_agent/burn_list.py` (new) — shared burn-list helpers.
- `gmail_compose/config.py`, `gmail_compose/auth.py` — distinct `token-compose.json` + startup scope warning.
- `scripts/gmail_tracker.py` — `_merge_outcome` before checkpoint guard; exception accounting; dead `_init_applications()` removed.
- `scripts/gmail_sync.py`, `integrations/gmail_bridge.py` — TSV additions instead of direct tracker writes.
- `integrations/rejection_parser.py` — imports shared burn-list helpers.
- `scripts/gmail_export.py` — truthful read-only snapshot of real `gmail.db`; no fabricated seed rows; WAL note.
- `tests/test_state_machine.py`, `tests/test_sync.py`, `tests/test_classifier.py`, `tests/test_gmail_tracker.py`, `tests/test_gmail_compose_config.py`, `tests/test_tracker_additions.py`, `tests/test_gmail_export.py`, `tests/conftest.py` — regression tests, pre-existing test bugs fixed, log isolation.

## Fixes applied
- 3.1 State vocabulary — `gmail_agent/state_machine.py:39-49` canonical states now include EVALUATED/APPLIED/RESPONDED/DISCARDED/SKIP; `normalize_state` at `:191` maps mixed case, Spanish aliases and event-name statuses; `can_transition` `:216`, `apply_transition` `:228`, `is_terminal` all normalize. EVALUATED→APPLIED added; SKIP/DISCARDED terminal. `to_tracker_status` `:205` returns exact states.yml labels for DB writes. Test with real distribution: Applied 24 + Evaluated 39 = 63 transitionable, SKIP 5 not.
- 3.2 REVIEW visibility — `gmail_agent/sync.py:601` `get_status()` reports `review_queue` (== `needs_review`) and reads `last_error` from `dead-letter.jsonl` via `_last_dead_letter_error` `:572` (real reason, not a bare message id). **No REVIEW consumer was added** — none of the 24 queued cases auto-transitions; all require human sign-off, and a single-message replay is the intended first step.
- 3.3 Checkpoint on failure — `scripts/gmail_tracker.py:158` folds each outcome with `_merge_outcome` before the guard at `:176`; exception path increments `messages_failed` at `:168`. Regression test forces UID 2 to fail and asserts `save_imap_state` is never called.
- 3.4 Ambiguous + classifier — `gmail_agent/sync.py:290` `auto_ok` requires `not match.ambiguous`; `:319` writes REVIEW with `reason="ambiguous_match"` even at auto confidence. `gmail_agent/classifier.py:157` `_normalize_catalog` lowercases/de-dupes phrases (`:177`), `:180` `_count_signal_hits` de-dupes defensively, `rule_score` walks `EVENT_TYPES` for explicit tie-break. A 2-phrase OFFER now scores 0.78 rule / 0.84 fused → **review**, not auto.
- 3.5 Token scope (partial) — `gmail_compose/config.py:42` defaults to `token-compose.json`; `token_scope_warnings` / `warn_on_token_scope_collision` at `:87`/`:119`, called from `gmail_compose/auth.py:79`.
- 3.6 Tracker writes — `scripts/gmail_sync.py:522` and `integrations/gmail_bridge.py:244` queue TSVs through `gmail_agent/tracker_additions.py:65,88`; grep confirms no `applications.md` write remains in either file. Burn-list duplication removed into `gmail_agent/burn_list.py`; bridge and parser import it.
- 3.7 Truthful export — `scripts/gmail_export.py:62` `read_tracker_snapshot()` opens real `gmail_agent/gmail.db` `mode=ro`; `:106` builds Email Log from real classified messages + MATCH events; fabricated `seed-*` rows and the scratch DB deleted; WAL backup note at `:40`/`:250`.
- 3.8 Shared conn — `_write_domain_event`/`_write_review_event` called with `conn=conn` (`sync.py:306,324`), so audit rows land in the caller's DB. Test runs no longer pollute `gmail_agent/gmail.db` (verified back at baseline MATCH 24 / REVIEW 24, applications Applied 24 / Evaluated 39 / SKIP 5).
- 3.9 (partial) — removed dead `_init_applications()` (typo `gaml_agent`, `len(int)`) and now-unused imports in `scripts/gmail_tracker.py`.

## Tests run
- `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 .career-ops-env/bin/python -m pytest tests/ -q` — **227 passed** in 14.55s (baseline: 187 passed / 17 failed). Plugin autoload disabled because the system ROS `launch_testing` plugin fails on missing `lark` — unrelated to this work.
- Sub-suites: `test_state_machine.py` 28 passed, `test_sync.py` 19 passed, `test_classifier.py` 24 passed, `test_gmail_tracker.py` 2 passed, `test_gmail_compose_config.py` 3 passed, `test_tracker_additions.py` 5 passed, `test_gmail_export.py` 2 passed.
- `python -m py_compile` on all 12 changed Python modules — OK.
- The 17 baseline failures were pre-existing defects in `tests/test_sync.py` (`str / str` path, calling a fixture directly, nonexistent `SyncResult.transitioned`, wrong idempotency expectation); all repaired. No test writes to `logs/` anymore (`tests/conftest.py` autouse redirect) and no logs dir was created by the final run.

## Decisions / contracts
- Internal canonical states stay UPPERCASE; `to_tracker_status()` converts to tracker labels before writing to gmail.db.
- TSV row order is `num\tdate\tcompany\trole\tstatus\tscore\tpdf\treport\tnotes`, status normalized to states.yml labels. The merge is NOT run by this agent.
- `get_status()` gained a `dead_letter_log` keyword and a `review_queue` key (additive; `needs_review` preserved).
- `tests/conftest.py` redirects default Gmail log paths per test; do not rely on `<repo>/logs` from pytest.
- No REVIEW event is auto-resolved anywhere in `gmail_agent/sync.py`.

## Requests to other agents / coordinator
- `AGENT 2` — `scripts/merge-tracker.mjs:mergeDuplicate` (`shouldUpdate: newScore > oldScore`, around `:72`/`:262`) skips duplicate rows when the score is unchanged, so Gmail **status-only** TSV additions are no-ops. Please allow status advancement at equal score via `STATUS_RANK`. I did not edit their file.
- `COORDINATOR` — After Agent 2's fix, run `node scripts/merge-tracker.mjs`; no other agent should run it. Do not enable any REVIEW auto-consumer: the 24 queued cases need human sign-off, and replay should start with one message.

## Blockers
- None for the assigned P0 items. Not done (lower priority / outside explicit task file): `gmail_compose` de-hardcoding (`subagent.py`, `message_builder.py`, `cli.py`, `__init__.py`), `scripts/gmail_tracker.py.bak` deletion (file not in my ownership list), unused `MatchLevel`/`ImapConfig.folders`/`ollama_url` cleanup in `gmail_agent/models.py`/`imap_transport.py` (safe but not required for the P0 outcome).
