"""Build RFC 2822 MIME messages (headers + body + attachment) and encode them
for the Gmail API.

The Gmail API's ``users.drafts.create`` (and ``users.messages.create``) accept
a ``message`` resource whose ``raw`` field is a base64URL-encoded RFC 2822
message. This module produces exactly that.

Key recipe (verified against developers.google.com/workspace/gmail/api/guides):
  1. Build a ``MIMEMultipart('mixed')`` message with headers set on the root.
  2. Add a ``text/plain`` body part for the email body.
  3. Add the CV as a ``Content-Disposition: attachment`` part.
  4. ``message.as_bytes()`` -> RFC 822 bytes.
  5. ``base64.urlsafe_b64encode(...)`` -> the ``raw`` string.
"""

from __future__ import annotations

import base64
import mimetypes
import os
from email import encoders
from email.message import EmailMessage
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formatdate, make_msgid

from integrations.gmail.compose.config import get_settings

# The API rejects messages over 10 MiB total; base64 inflation + MIME overhead
# is the binding constraint on the source file. 34 MiB is the safe ceiling.
MAX_SOURCE_BYTES = 34 * 1024 * 1024


def _default_from() -> str:
    """Return the authenticated user's Gmail address (from the OAuth token)."""
    settings = get_settings()
    token_path = settings.token_path
    if token_path.exists():
        try:
            import json

            data = json.loads(token_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                for key in ("email", "user_email", "logged_in_user"):
                    if data.get(key):
                        return str(data[key])
        except Exception:
            pass
    return "apply@beebop.ai"


def build_message(
    to: str,
    subject: str,
    body: str,
    attachment_path: str | None = None,
    *,
    from_: str | None = None,
    reply_to: str | None = None,
) -> tuple[bytes, str]:
    """Build an RFC 2822 MIME message with an optional attachment.

    Args:
        to: Recipient address.
        subject: Email subject line.
        body: Plain-text email body (no placeholders).
        attachment_path: Optional path to a file to attach (e.g. the tailored
            CV PDF). If the file exceeds ``MAX_SOURCE_BYTES`` an error is
            raised before the network call.
        from_: Sender address. Defaults to the authenticated user's Gmail
            address (read from the OAuth token) or a fallback placeholder.
        reply_to: Optional Reply-To address.

    Returns:
        A tuple ``(raw_bytes, raw_b64url)``. The latter is the base64URL
        string to place in ``{"message": {"raw": ...}}`` when calling the
        Gmail API.
    """
    if attachment_path and not os.path.exists(attachment_path):
        raise FileNotFoundError(
            f"Attachment not found: {attachment_path}. "
            "Point the subagent at a generated CV PDF."
        )

    if attachment_path:
        size = os.path.getsize(attachment_path)
        if size > MAX_SOURCE_BYTES:
            raise ValueError(
                f"Attachment {attachment_path} is {size} bytes; "
                f"limit is {MAX_SOURCE_BYTES} bytes. Shrink or split the CV."
            )

    # Root multipart: body + attachment in one 'mixed' part.
    msg = MIMEMultipart("mixed")
    msg["From"] = from_ or _default_from()
    msg["To"] = to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain="beebop.ai")
    if reply_to:
        msg["Reply-To"] = reply_to

    # ── Body part ─────────────────────────────────────────────────────────
    body_part = MIMEText(body, "plain", "utf-8")
    msg.attach(body_part)

    # ── Attachment part ───────────────────────────────────────────────────
    if attachment_path:
        ctype, _ = mimetypes.guess_type(attachment_path)
        if ctype is None or ";" in ctype:
            ctype = "application/pdf"
        maintype, subtype = ctype.split("/", 1)
        filename = os.path.basename(attachment_path)

        with open(attachment_path, "rb") as fh:
            attachment_data = fh.read()

        attachment_part = MIMEBase(maintype, subtype)
        attachment_part.set_payload(attachment_data)
        encoders.encode_base64(attachment_part)
        attachment_part.add_header(
            "Content-Disposition",
            f"attachment; filename={filename!r}",
        )
        attachment_part.add_header(
            "Content-Type",
            f"{maintype}/{subtype}; name={filename!r}",
        )
        msg.attach(attachment_part)

    raw_bytes = msg.as_bytes()
    raw_b64url = base64.urlsafe_b64encode(raw_bytes).decode("ascii").rstrip("=")

    return raw_bytes, raw_b64url


def build_draft_request(to: str, subject: str, body: str, attachment_path: str | None = None) -> dict:
    """Return the full request body for ``users.drafts.create``.

    The API expects::

        {"message": {"raw": "<base64url-encoded-rfc822-message>"}}

    Returns that dict.
    """
    _, raw_b64url = build_message(to, subject, body, attachment_path)
    return {"message": {"raw": raw_b64url}}
