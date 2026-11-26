"""Application settings for the Gmail compose subagent (pydantic-settings).

Env-compatible with the existing sync engine: the same variables the current
integration honors — ``GMAIL_CREDS_PATH``, ``GMAIL_TOKEN_PATH`` — keep working
unchanged. Scope is overridden to the compose scope (drafting), not the
read-only scope used by the sync engine.
"""

from __future__ import annotations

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
        default=Path(__file__).resolve().parent.parent / "credentials.json",
        validation_alias="GMAIL_CREDS_PATH",
        description="Path to the Google Cloud OAuth 2.0 client secrets JSON.",
    )
    token_path: Path = Field(
        default=Path(__file__).resolve().parent.parent / "token.json",
        validation_alias=AliasChoices("GMAIL_TOKEN_PATH", "TOKEN_PATH"),
        description="Path where the OAuth token JSON is persisted.",
    )
    scopes: list[str] = Field(
        default=["https://www.googleapis.com/auth/gmail.compose"],
        validation_alias="GMAIL_SCOPES",
        description="OAuth scopes. USE THE LEAST PERMISSIVE THAT ALLOWS DRAFTING.",
    )

    # ── Storage / defaults ────────────────────────────────────────────────
    database_path: Path = Field(
        default=Path(__file__).resolve().parent.parent / "data" / "gmail_compose.db",
        description="Path to the SQLite database for draft history.",
    )

    @model_validator(mode="after")
    def _validate_paths(self) -> "Settings":
        if not self.gmail_creds_path.is_absolute():
            self.gmail_creds_path = (
                Path(__file__).resolve().parent.parent / self.gmail_creds_path
            )
        if not self.token_path.is_absolute():
            self.token_path = (
                Path(__file__).resolve().parent.parent / self.token_path
            )
        return self


def get_settings() -> Settings:
    """Process-wide settings (safe to call from any stage).

    Note: not cached — Pydantic-settings reads env vars at instantiation
    time, so callers must ensure env vars are set before constructing.
    """
    return Settings()
