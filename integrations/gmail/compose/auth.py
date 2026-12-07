"""Gmail OAuth 2.0 authentication with the compose scope.

Reuses the existing ``integrations.gmail.agent.auth`` pattern but requests the
least-permissive scope that still allows drafting::

    https://www.googleapis.com/auth/gmail.compose
    ("Manage drafts and send emails")

Only drafts are created; no send, modify, or delete is performed by this
subagent. The user reviews the draft in the Gmail UI before sending.

Auth flow (same as the existing sync engine):
  1. Load cached token from ``token_path``.
  2. If expired but refreshable, refresh in place.
  3. Otherwise run the interactive desktop OAuth consent flow.
  4. Persist the token with owner-only permissions.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build

from integrations.gmail.compose.config import get_settings, warn_on_token_scope_collision

# Least-permissive scope that allows drafting.
COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose"


class GmailAuthError(RuntimeError):
    """Raised when Gmail credentials cannot be obtained."""


def _load_credentials(token_path: Path, scopes: list[str]) -> Credentials | None:
    """Load persisted credentials, or None if absent."""
    if not os.path.exists(token_path):
        return None
    return Credentials.from_authorized_user_file(str(token_path), scopes)


def _authorize_first_time(creds_path: Path, scopes: list[str]) -> Credentials:
    """Run the interactive OAuth consent flow against a client secrets file."""
    if not os.path.exists(creds_path):
        raise GmailAuthError(
            f"Gmail client secrets file not found at {creds_path}. "
            "Download credentials.json from the Google Cloud Console "
            "(APIs & Services → Credentials → OAuth client → Desktop app), "
            "place it there, or point GMAIL_CREDS_PATH at it."
        )
    flow = InstalledAppFlow.from_client_secrets_file(str(creds_path), scopes)
    return flow.run_local_server(port=0)


def _persist_token(creds: Credentials, token_path: Path) -> None:
    """Persist credentials to token_path with owner-only permissions."""
    token_path.parent.mkdir(parents=True, exist_ok=True)
    token_path.write_text(creds.to_json(), encoding="utf-8")
    os.chmod(token_path, 0o600)


def get_gmail_service() -> Any:
    """Return an authenticated Gmail API service (compose scope).

    Resolution order:
      1. Load an existing token from ``settings.token_path``.
      2. If it is expired but refreshable, refresh it in place.
      3. Otherwise run the first-time interactive OAuth consent flow.
      4. Persist the resulting credentials before building the service.
    """
    settings = get_settings()
    # Fail loudly (rather than silently invalidating the sync engine's token)
    # if someone pointed both flows at the same OAuth token file.
    warn_on_token_scope_collision(settings)

    # Compose scope: least-permissive that allows drafting.
    scopes = [COMPOSE_SCOPE]

    creds = _load_credentials(settings.token_path, scopes)
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            creds = _authorize_first_time(settings.gmail_creds_path, scopes)
        _persist_token(creds, settings.token_path)

    return build("gmail", "v1", credentials=creds)
