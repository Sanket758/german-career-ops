# TASK 3 — Gmail orchestration (Agent 3)

Read `PROTOCOL.md` first. Owns only files in the ownership map. Target: the
"library complete, orchestration inert / silently lossy" P0 bugs (FIX PLAN Phase 3).

## Fixes, in priority order

1. **State vocabulary mismatch** — `gmail_agent/state_machine.py:39-49` uses
   uppercase `APPLIED/ACKNOWLEDGED/...`, but `templates/states.yml` and the real
   DB use `Applied/Evaluated/SKIP`, so `can_transition()` (:105) always returns
   False: 24 MATCH + 24 REVIEW events, zero domain transitions, no REVIEW
   consumer. Adopt tracker vocabulary with aliases + case-insensitive
   normalization; add `Evaluated→Applied` and SKIP semantics. Add a test using
   the real status distribution (Applied 24, Evaluated 39, SKIP 5).
2. **REVIEW visibility** — do **not** auto-transition the 24 queued cases.
   Make `get_status()` (`sync.py:549-577`) report the REVIEW queue count and a
   real `last_error` from `dead-letter.jsonl` (currently a bare message ID at
   :571). Human review only.
3. **Checkpoint on failure** — `scripts/gmail_tracker.py:192,206-219,228` never
   increments `result.messages_failed`, so the guard advances the IMAP
   checkpoint even on failures. Call `sync._merge_outcome` (or increment the
   counter) before the checkpoint guard. Add a regression test forcing one
   failed UID and asserting `save_imap_state` is NOT called.
4. **Ambiguous matches** — `matcher.py:100-123` computes `match.ambiguous` but
   `sync.py:286-315` ignores it. Route ambiguous matches to `_write_review_event`
   with reason `ambiguous_match`; add a two-applications-same-company test.
5. **Classifier inflation** — `classifier.py:59-152,164-169` lowercases the
   email text but not the catalog phrases, duplicate OFFER phrases double-count
   (:91-94), and :192 can push a 2-phrase mail to 0.97 → auto transition.
   Lowercase phrases, dedupe, make tie-breaking explicit; verify thresholds.
6. **Token scope collision** — `gmail_agent/config.py:43` (readonly) and
   `gmail_compose/config.py:35` (compose) default to the same `token.json`.
   Give compose a distinct default (`token-compose.json`) and add a startup
   scope warning.
7. **Direct tracker writes** — `scripts/gmail_sync.py:490-493` and
   `integrations/gmail_bridge.py:310-321` write `data/applications.md` directly.
   Route them through `batch/tracker-additions/*.tsv` + `merge-tracker.mjs`
   (write the TSV, do **not** run the merge yourself — coordinator runs the
   chain). Extract the burn-list helpers duplicated between
   `gmail_bridge.py:51-107,126-173` and `integrations/rejection_parser.py:32-79`.
8. **If time remains**: truthful export (`scripts/gmail_export.py:177-233`
   reads an emptied scratch DB and fabricates seed rows), shared `conn` for event
   writes (`sync.py:294,302,350,376`), WAL checkpoint note, and de-hardcode
   `gmail_compose` (`subagent.py:262-330,394,411`, `message_builder.py:50,100`,
   `cli.py:90-100`, broken `__all__` at `__init__.py:24-43`).

## Tests
```bash
.venv/bin/python -m pytest tests/    # use .career-ops-env/bin/python if no root .venv
```
Run ONLY pytest under your ownership. Do not run the tracker integrity chain or
any script that writes `data/applications.md` (Agent 2 owns that boundary).
If you add a TSV writer, test it against a temp directory.

## Report
Write `docs/agent-handoff/agent-3-gmail.md` continuously and finally. Include
which of the 24 REVIEW cases would now be transitionable (none should auto-
transition without human sign-off) and any REQUEST to Agent 2 for TSV format.
