"""Application state machine — enforces legal tracker state transitions.

W2_STATE: a pure, deterministic model of how an application moves through
the pipeline (see ``.gauntlet/bar/bar.md`` § State Machine).

The canonical *tracker* vocabulary lives in ``templates/states.yml``:
``Evaluated → Applied → Responded → Interview → Offer`` with ``Rejected``,
``Discarded`` and ``SKIP`` as exits. This module uses uppercase internal
names for that vocabulary (``APPLIED``, ``EVALUATED``, ``SKIP``, …) and
keeps the historical ``ACKNOWLEDGED``/``SCREENING``/``ASSESSMENT``/
``WITHDRAWN`` stages as finer-grained internal states. ``normalize_state``
maps real tracker values (mixed case, Spanish aliases, event names) onto
those internal names, so a status read from the tracker/DB can be passed
straight to ``can_transition``.

Design rules:
    * ``TRANSITIONS`` is the single source of truth; ``can_transition`` and
      ``apply_transition`` are pure lookups over it — no I/O, no settings,
      no side effects.
    * Forward-only: a state may jump ahead in the canonical order (a first
      email can already be an interview invite) but never regress. Noisy
      re-classifications of an older email therefore cannot walk a real
      INTERVIEW back to SCREENING.
    * Terminal states (REJECTED, DISCARDED, WITHDRAWN, HIRED, SKIP) have no
      outgoing transitions. Leaving one — e.g. REJECTED → INTERVIEW after a
      human review — requires ``manual_override=True`` (the human review
      queue).
    * ``SKIP`` is a deliberate "do not apply" decision: auto transitions
      never move a skipped application; only a human override can.
    * OFFER → REJECTED is deliberately *not* legal: a rescinded offer is a
      candidate-sensitive decision, so it needs a manual override like any
      other terminal exit. OFFER exits only via HIRED (accept) or
      WITHDRAWN/DISCARDED (decline).
    * Self-transitions are legal no-ops (idempotent re-confirmation), which
      mirrors the old guard in ``scripts/gmail_sync.py`` that skipped updates
      when ``current_status == new_status``.

The engine (W4_ENGINE) imports ``can_transition`` / ``apply_transition`` /
``is_terminal`` / ``EVENT_TO_STATE`` from here. ``to_tracker_status``
converts an internal name back to the exact label written to the tracker.
"""

from __future__ import annotations

import re

# ── Canonical states ──────────────────────────────────────────────────
# Ordered: earlier states come before later ones in the pipeline.
# The first group is the tracker vocabulary (templates/states.yml); the
# second group is the finer-grained internal-only progression stages.
STATUSES: tuple[str, ...] = (
    "EVALUATED",
    "APPLIED",
    "RESPONDED",
    "INTERVIEW",
    "OFFER",
    "REJECTED",
    "DISCARDED",
    "SKIP",
    "ACKNOWLEDGED",
    "SCREENING",
    "ASSESSMENT",
    "WITHDRAWN",
    "HIRED",
)

# ── Terminal states ───────────────────────────────────────────────────
# is_terminal(state) is True exactly for these. No legal outgoing edges.
TERMINAL_STATES: frozenset[str] = frozenset(
    {"REJECTED", "DISCARDED", "WITHDRAWN", "HIRED", "SKIP"}
)

# States that participate in the active progression (non-terminal).
ACTIVE_STATES: frozenset[str] = frozenset(STATUSES) - TERMINAL_STATES

# Forward reachable stages and candidate-controlled exits, shared by edges.
_NEXT_STAGES: frozenset[str] = frozenset(
    {
        "ACKNOWLEDGED",
        "SCREENING",
        "RESPONDED",
        "INTERVIEW",
        "ASSESSMENT",
        "OFFER",
    }
)
# ``SKIP`` is a candidate decision not to apply; it is reachable from any
# active stage but, being terminal, never auto-transitions onward.
_EXITS: frozenset[str] = frozenset({"REJECTED", "DISCARDED", "WITHDRAWN", "SKIP"})

# ── Legal transitions ─────────────────────────────────────────────────
# from_state → frozenset of to_states. Forward jumps and exits are legal;
# backward moves and terminal exits are not (except via manual_override).
TRANSITIONS: dict[str, frozenset[str]] = {
    # Tracker vocabulary. Evaluated → Applied is the "pending decision
    # resolved: apply" edge that the old uppercase-only machine lacked.
    "EVALUATED": _NEXT_STAGES | {"APPLIED"} | _EXITS,
    "APPLIED": _NEXT_STAGES | _EXITS,
    "RESPONDED": frozenset({"SCREENING", "INTERVIEW", "ASSESSMENT", "OFFER"}) | _EXITS,
    "INTERVIEW": frozenset({"ASSESSMENT", "OFFER"}) | _EXITS,
    "OFFER": frozenset({"HIRED", "WITHDRAWN", "DISCARDED"}),
    "REJECTED": frozenset(),
    "DISCARDED": frozenset(),
    "SKIP": frozenset(),
    # Finer-grained internal stages (kept for backwards compatibility).
    "ACKNOWLEDGED": frozenset({"SCREENING", "RESPONDED", "INTERVIEW", "ASSESSMENT", "OFFER"}) | _EXITS,
    "SCREENING": frozenset({"INTERVIEW", "ASSESSMENT", "OFFER"}) | _EXITS,
    "ASSESSMENT": frozenset({"OFFER"}) | _EXITS,
    "WITHDRAWN": frozenset(),
    "HIRED": frozenset(),
}

# Self-transition: every state can re-confirm itself (idempotent no-op).
for _state in STATUSES:
    TRANSITIONS[_state] = TRANSITIONS[_state] | frozenset({_state})

# ── Event → target state ──────────────────────────────────────────────
# The classifier (W3_CLASS) emits one of these event_types; the engine
# resolves the *target* here, then checks legality via can_transition.
EVENT_TO_STATE: dict[str, str] = {
    "ACKNOWLEDGEMENT": "ACKNOWLEDGED",
    "SCREENING": "SCREENING",
    "INTERVIEW": "INTERVIEW",
    "ASSESSMENT": "ASSESSMENT",
    "OFFER": "OFFER",
    "REJECTION": "REJECTED",
    "SKIP": "SKIP",
}

# ── Tracker vocabulary / aliases ─────────────────────────────────────
# Keys are uppercased, whitespace-normalized source values. Values are
# internal canonical names in ``STATUSES``. Covers templates/states.yml
# labels + aliases plus the historical event-name statuses found in old DB
# rows. Unknown values normalize to themselves (and are rejected by the
# transition guards).
_ALIASES: dict[str, str] = {
    "EVALUATED": "EVALUATED",
    "EVALUADA": "EVALUATED",
    "APPLIED": "APPLIED",
    "APLICADO": "APPLIED",
    "APLICADA": "APPLIED",
    "ENVIADA": "APPLIED",
    "SENT": "APPLIED",
    "RESPONDED": "RESPONDED",
    "RESPONDIDO": "RESPONDED",
    "INTERVIEW": "INTERVIEW",
    "ENTREVISTA": "INTERVIEW",
    "OFFER": "OFFER",
    "OFERTA": "OFFER",
    "REJECTED": "REJECTED",
    "REJECTION": "REJECTED",
    "RECHAZADO": "REJECTED",
    "RECHAZADA": "REJECTED",
    "DISCARDED": "DISCARDED",
    "DESCARTADO": "DISCARDED",
    "DESCARTADA": "DISCARDED",
    "CERRADA": "DISCARDED",
    "CANCELADA": "DISCARDED",
    "SKIP": "SKIP",
    "NO APLICAR": "SKIP",
    "NO_APLICAR": "SKIP",
    "MONITOR": "SKIP",
    "ACKNOWLEDGED": "ACKNOWLEDGED",
    "ACKNOWLEDGEMENT": "ACKNOWLEDGED",
    "SCREENING": "SCREENING",
    "ASSESSMENT": "ASSESSMENT",
    "WITHDRAWN": "WITHDRAWN",
    "HIRED": "HIRED",
}

# Internal name → the exact label stored in the canonical tracker.
_TRACKER_LABELS: dict[str, str] = {
    "EVALUATED": "Evaluated",
    "APPLIED": "Applied",
    "RESPONDED": "Responded",
    "INTERVIEW": "Interview",
    "OFFER": "Offer",
    "REJECTED": "Rejected",
    "DISCARDED": "Discarded",
    "SKIP": "SKIP",
    "ACKNOWLEDGED": "Responded",
    "SCREENING": "Responded",
    "ASSESSMENT": "Interview",
    "WITHDRAWN": "Discarded",
    "HIRED": "HIRED",  # no tracker equivalent; offer-accepted keeps its label
}

_SPACE_RE = re.compile(r"\s+")


def normalize_state(value: str | None) -> str:
    """Map a tracker/DB status (any case/alias) to an internal canonical name.

    ``Applied``, ``applied``, ``APPLIED`` and the Spanish alias ``aplicado``
    all resolve to ``APPLIED``; ``SKIP`` and ``Evaluated`` likewise. Empty
    and unknown values normalize to an uppercased string that is not in
    ``STATUSES``, so the transition guards reject them.
    """
    if not value:
        return ""
    key = _SPACE_RE.sub(" ", str(value).strip()).upper()
    return _ALIASES.get(key, key)


def to_tracker_status(state: str) -> str:
    """Return the tracker label for an internal state (for DB writes)."""
    canonical = normalize_state(state)
    return _TRACKER_LABELS.get(canonical, str(state))


def is_terminal(state: str) -> bool:
    """Return True for terminal states. Unknown states are non-terminal."""
    return normalize_state(state) in TERMINAL_STATES


def can_transition(from_state: str, to_state: str) -> bool:
    """Return whether ``from_state → to_state`` is a legal transition.

    Both arguments are normalized first, so real tracker values
    (``Applied``, ``Evaluated``, ``SKIP``) work directly. False for unknown
    states and for backward/terminal-exit moves. Self-transitions are legal.
    """
    source = normalize_state(from_state)
    target = normalize_state(to_state)
    return target in TRANSITIONS.get(source, frozenset())


def apply_transition(
    from_state: str,
    to_state: str,
    manual_override: bool = False,
) -> str:
    """Return the canonical target if legal, else raise ValueError.

    ``manual_override=True`` bypasses legality (human review queue / manual
    tracker edit) but still validates that both states are known after
    normalization, so typos cannot inject garbage. The return value is the
    internal canonical name; use ``to_tracker_status`` before writing it to
    the tracker.
    """
    source = normalize_state(from_state)
    target = normalize_state(to_state)
    if source not in STATUSES:
        raise ValueError(
            f"unknown state {from_state!r}; expected one of {STATUSES}"
        )
    if target not in STATUSES:
        raise ValueError(
            f"unknown state {to_state!r}; expected one of {STATUSES}"
        )
    if manual_override or can_transition(source, target):
        return target
    raise ValueError(
        f"illegal transition: {from_state} -> {to_state} "
        + f"(legal targets: {sorted(TRANSITIONS[source])}); "
        + "use manual_override=True to bypass"
    )
