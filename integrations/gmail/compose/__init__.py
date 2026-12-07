"""integrations.gmail.compose — Gmail compose subagent.

Writes a tailored application email (no placeholders), attaches a tailored
CV, and saves it as a DRAFT in Gmail for review before send.

Gmail API workflow (authoritative, from developers.google.com):
  - Scope: https://www.googleapis.com/auth/gmail.compose
    ("Manage drafts and send emails" — least-permissive scope that allows
     drafting, which is exactly the privacy posture the user wants).
  - Build a complete RFC 2822 MIME message (headers + body + attachment).
  - Base64URL-encode the raw message (urlsafe, no padding).
  - Call users.drafts.create(userId='me', body={'message': {'raw': ...}})
    — this creates a draft with the DRAFT label.
  - The draft can later be opened in the UI and sent manually, or re-edited
    and re-drafted.

Feature parity: does NOT send the email. The user reviews the draft first.
"""

from __future__ import annotations

__version__ = "1.0.0"

__all__ = [
    "__version__",
    # Auth
    "get_gmail_service",
    "GmailAuthError",
    # Message building
    "build_message",
    "build_draft_request",
    # Composer (API calls)
    "create_draft",
    "build_raw_message",
    # Subagent pipeline
    "analyze_role",
    "match_cv_sections",
    "build_email_body",
    "create_application_draft",
    "fetch_job_description",
    "load_cv_sections",
    "save_draft",
]
