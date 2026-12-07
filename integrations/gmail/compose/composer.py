"""Gmail API draft creation (W3_COMPONENT).

Uses the Gmail API v1 ``users.drafts.create`` method to save a completed
application email as a DRAFT in the user's mailbox. The draft label means
the email is saved but NOT sent — the user reviews and clicks Send manually.

Request shape (from the API reference):
    POST /gmail/v1/users/me/drafts
    {
      "message": {
        "raw": "<base64url-encoded-RFC-2822-message>"
      }
    }

The ``raw`` value is the base64URL-encoded RFC 2822 message produced by
``message_builder.build_message``.

Error handling:
  - 403 / insufficient_scope: wrong or missing compose scope.
  - 400 / rate_limit: retry with exponential backoff.
  - 400 / invalid_message: the raw MIME may be malformed; inspect the
    body and re-build.
"""

from __future__ import annotations

import time
from typing import Any

from googleapiclient.errors import HttpError

from integrations.gmail.compose.auth import get_gmail_service
from integrations.gmail.compose.config import get_settings

# Exponential backoff: start 1s, cap at 30s, 5 retries.
_MAX_BACKOFF = 30.0
_MAX_RETRIES = 5


def create_draft(
    to: str,
    subject: str,
    body: str,
    attachment_path: str | None = None,
    *,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Save an application email as a Gmail draft.

    Args:
        to: Recipient.
        subject: Subject line.
        body: Email body.
        attachment_path: Optional CV file to attach.
        dry_run: If True, build the message and return the draft request
            body without calling the API. Useful for review.

    Returns:
        The API response dict (``{'id': draft_id, 'message': {...}}``).
    """
    settings = get_settings()

    draft_request = {
        "message": {
            "raw": build_raw_message(to, subject, body, attachment_path),
        }
    }

    if dry_run:
        return {"request": draft_request, "dry_run": True}

    service = get_gmail_service()
    retries = 0
    while True:
        try:
            response = (
                service.users()
                .drafts()
                .create(userId="me", body=draft_request)
                .execute()
            )
            return response
        except HttpError as err:
            status = getattr(err, "resp", None)
            status_code = getattr(status, "status_code", None)
            if status_code == 429 and retries < _MAX_RETRIES:
                backoff = min(_MAX_BACKOFF, 2 ** retries)
                time.sleep(backoff)
                retries += 1
                continue
            # Propagate non-retryable errors so the caller can react.
            raise


def build_raw_message(
    to: str,
    subject: str,
    body: str,
    attachment_path: str | None = None,
) -> str:
    """Build and base64url-encode the RFC 2822 message.

    Public helper so callers (e.g. the subagent) can inspect the request
    body before committing to the API call.
    """
    from integrations.gmail.compose.message_builder import build_message

    _, raw_b64url = build_message(to, subject, body, attachment_path)
    return raw_b64url
