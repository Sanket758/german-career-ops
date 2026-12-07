"""Application settings for the Gmail compose subagent (pydantic-settings).

Env-compatible with the existing sync engine: the same variables the current
integration honors — ``GMAIL_CREDS_PATH``, ``GMAIL_TOKEN_PATH`` — keep working
unchanged. Scope is overridden to the compose scope (drafting), not the
read-only scope used by the sync engine.

The compose token defaults to ``token-compose.json`` — deliberately NOT the
``token.json`` used by ``integrations.gmail.agent`` (read-only scope). Sharing one file
between two different scope sets means whichever flow writes last revokes
the other's credentials. ``warn_on_token_scope_collision`` detects that
misconfiguration at startup.
"""

from __future__ import annotations

import warnings
from pathlib import Path

from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration for the compose subagent."""

    model_config = SettingsConfigDict(
        env_file=None,
        extra="ignore",
        case_sensitive=False,
        populate_by_name=True,
    )

    # ── Gmail OAuth ───────────────────────────────────────────────────────
    # Env vars: GMAIL_CREDS_PATH, GMAIL_TOKEN_PATH, GMAIL_SCOPES.
    gmail_creds_path: Path = Field(
        default=Path(__file__).resolve().parents[3] / "credentials.json",
        validation_alias="GMAIL_CREDS_PATH",
        description="Path to the Google Cloud OAuth 2.0 client secrets JSON.",
    )
    token_path: Path = Field(
        default=Path(__file__).resolve().parents[3] / "token-compose.json",
        validation_alias=AliasChoices("GMAIL_TOKEN_PATH", "TOKEN_PATH"),
        description=(
            "Path where the OAuth token JSON is persisted. MUST differ from "
            "the integrations.gmail.agent read-only token (token.json) because the scopes "
            "are different."
        ),
    )
    scopes: list[str] = Field(
        default=["https://www.googleapis.com/auth/gmail.compose"],
        validation_alias="GMAIL_SCOPES",
        description="OAuth scopes. USE THE LEAST PERMISSIVE THAT ALLOWS DRAFTING.",
    )

    # ── Storage / defaults ────────────────────────────────────────────────
    database_path: Path = Field(
        default=Path(__file__).resolve().parents[3] / "data" / "gmail_compose.db",
        description="Path to the SQLite database for draft history.",
    )

    @model_validator(mode="after")
    def _validate_paths(self) -> "Settings":
        if not self.gmail_creds_path.is_absolute():
            self.gmail_creds_path = (
                Path(__file__).resolve().parents[3] / self.gmail_creds_path
            )
        if not self.token_path.is_absolute():
            self.token_path = (
                Path(__file__).resolve().parents[3] / self.token_path
            )
        return self


def get_settings() -> Settings:
    """Process-wide settings (safe to call from any stage).

    Note: not cached — Pydantic-settings reads env vars at instantiation
    time, so callers must ensure env vars are set before constructing.
    """
    return Settings()


READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"


def token_scope_warnings(settings: Settings | None = None) -> list[str]:
    """Return startup warnings for token/scope misconfiguration.

    Two problems are detected:
      * the compose token file is the same path as the read-only sync token;
      * the compose settings request the read-only scope (drafting will fail).
    """
    settings = settings or get_settings()
    warnings_found: list[str] = []

    try:
        from integrations.gmail.agent.config import get_settings as get_agent_settings

        agent_token = Path(get_agent_settings().token_path)
    except Exception:  # pragma: no cover - settings import is local and stable
        agent_token = Path(__file__).resolve().parents[3] / "token.json"

    if settings.token_path.resolve() == agent_token.resolve():
        warnings_found.append(
            "integrations.gmail.compose and integrations.gmail.agent share the same OAuth token file "
            f"({settings.token_path}) but request different scopes "
            "(compose vs readonly). Set GMAIL_TOKEN_PATH to a distinct file "
            "(e.g. token-compose.json) or one flow will invalidate the other."
        )
    if READONLY_SCOPE in settings.scopes:
        warnings_found.append(
            "integrations.gmail.compose is configured with the gmail.readonly scope; "
            "draft creation requires gmail.compose."
        )
    return warnings_found


def warn_on_token_scope_collision(settings: Settings | None = None) -> None:
    """Emit ``RuntimeWarning`` for each token/scope problem at startup."""
    for message in token_scope_warnings(settings):
        warnings.warn(message, RuntimeWarning, stacklevel=2)

