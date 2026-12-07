"""Gmail IMAP transport (app-password auth).

Why IMAP and not the Gmail API: app-password auth needs no Google Cloud
project, no OAuth client, and no refresh token that expires after 7 days
in "Testing" mode — a 4-hour cron would silently stop working. The cost is
a mailbox scanner instead of the History API, so this module keeps its own
``imap_state`` checkpoint (``uidvalidity`` + highest processed UID).

Safety properties:
    * The mailbox is opened with ``EXAMINE`` (read-only) and every fetch
      uses ``BODY.PEEK[]`` — the tracker can never mark mail as read.
    * UIDs are only trusted while ``UIDVALIDITY`` matches the stored one;
      otherwise the caller rescans (Uids may be reused after renumbering).
    * ``normalize_imap_message`` never raises on a malformed message; the
      caller dead-letters the UID instead.

Gmail extensions used: ``X-GM-MSGID`` (stable message id) and
``X-GM-THRID`` (conversation id) so a reply inherits its application.
"""

from __future__ import annotations

import imaplib
import re
from dataclasses import dataclass
from datetime import date
from email import message_from_bytes
from email.header import decode_header, make_header
from email.message import Message
from pathlib import Path

from integrations.gmail.agent.messages import (
    DEFAULT_MAX_BODY_CHARS,
    _strip_html,
    detect_language,
    parse_date,
)
from integrations.gmail.agent.models import NormalizedEmail
from integrations.gmail.agent.parser import clean_text

DEFAULT_HOST = "imap.gmail.com"
DEFAULT_PORT = 993
# Default folder: INBOX.  Set IMAP_FOLDERS env var to a comma-separated list
# of folder names (e.g. "INBOX,Jobs") to limit the search to those folders.
# If not set, falls back to INBOX alone.
DEFAULT_FOLDER = "INBOX"

_FETCH_CHUNK = 20
_FETCH_ITEMS = "(UID X-GM-THRID X-GM-MSGID BODY.PEEK[])"

_UID_RE = re.compile(rb"\bUID (\d+)")
_THRID_RE = re.compile(rb"X-GM-THRID (\d+)")
_MSGID_RE = re.compile(rb"X-GM-MSGID (\d+)")


class ImapError(RuntimeError):
    """Raised when connecting, selecting, or fetching over IMAP fails."""


@dataclass(frozen=True)
class ImapConfig:
    """Connection parameters for one Gmail account."""

    user: str
    password_path: Path
    host: str = DEFAULT_HOST
    port: int = DEFAULT_PORT
    folder: str = DEFAULT_FOLDER
    # Comma-separated list of folders to search (e.g. "INBOX,Jobs")
    # If set, only messages from these folders will be fetched.
    folders: str = ""
    timeout: int = 30


@dataclass(frozen=True)
class FetchedEmail:
    """One message plus the IMAP UID that delivered it."""

    uid: int
    email: NormalizedEmail


def load_password(path: str | Path) -> str:
    """Read the app password, tolerating the spaces Google displays.

    Raises ``ImapError`` with an actionable message when the file is
    missing or obviously wrong, so a misconfigured cron run says what to
    fix instead of failing inside ``imaplib``.
    """
    file_path = Path(path).expanduser()
    if not file_path.exists():
        raise ImapError(
            f"Gmail app password not found at {file_path}. Create one at "
            "https://myaccount.google.com/apppasswords and save it there "
            "(chmod 600)."
        )
    password = re.sub(r"\s+", "", file_path.read_text(encoding="utf-8", errors="replace"))
    if len(password) < 12:
        raise ImapError(
            f"{file_path} does not look like a Gmail app password "
            f"({len(password)} characters after removing spaces)."
        )
    return password


# ── MIME decoding ────────────────────────────────────────────────────


def _decode_header(value: str | None) -> str:
    """Decode RFC 2047 headers (=?UTF-8?B?...?=) into readable text."""
    if not value:
        return ""
    try:
        return str(make_header(decode_header(value)))
    except (UnicodeDecodeError, LookupError):
        return str(value)


def _part_text(part: Message) -> str:
    payload = part.get_payload(decode=True)
    if not isinstance(payload, bytes):
        return ""
    charset = part.get_content_charset() or "utf-8"
    try:
        return payload.decode(charset, errors="replace")
    except LookupError:
        return payload.decode("utf-8", errors="replace")


def extract_body(message: Message, max_chars: int = DEFAULT_MAX_BODY_CHARS) -> str:
    """Return the readable body: text/plain preferred, stripped HTML fallback."""
    plain: list[str] = []
    html: list[str] = []
    for part in message.walk():
        if part.is_multipart():
            continue
        content_type = part.get_content_type()
        if content_type == "text/plain":
            plain.append(_part_text(part))
        elif content_type == "text/html":
            html.append(_part_text(part))
    body = "\n".join(chunk for chunk in plain if chunk.strip()).strip()
    if not body:
        body = _strip_html("\n".join(html))
    return clean_text(body)[:max_chars]


def normalize_imap_message(
    raw: bytes,
    *,
    thread_id: str,
    message_id: str,
) -> NormalizedEmail:
    """Turn raw RFC 822 bytes into a ``NormalizedEmail``."""
    message = message_from_bytes(raw)
    sender = _decode_header(message.get("From"))
    subject = _decode_header(message.get("Subject"))
    body = extract_body(message)
    date_header = message.get("Date")

    return NormalizedEmail(
        gmail_message_id=message_id,
        thread_id=thread_id,
        received_at=parse_date(date_header),
        sender=sender,
        subject=subject,
        snippet=clean_text(body)[:200],
        body=body,
        language=detect_language(subject, body),
    )


# ── client ───────────────────────────────────────────────────────────


class ImapClient:
    """Thin, read-only wrapper over ``imaplib`` for the tracker's needs."""

    def __init__(self, config: ImapConfig) -> None:
        self.config = config
        self._conn: imaplib.IMAP4_SSL | None = None
        self.uidvalidity: int = 0

    # -- lifecycle ---------------------------------------------------
    def connect(self) -> "ImapClient":
        password = load_password(self.config.password_path)
        try:
            conn = imaplib.IMAP4_SSL(
                self.config.host, self.config.port, timeout=self.config.timeout
            )
        except OSError as exc:
            raise ImapError(f"cannot reach {self.config.host}:{self.config.port}: {exc}") from exc
        try:
            conn.login(self.config.user, password)
        except imaplib.IMAP4.error as exc:
            conn.logout()
            raise ImapError(
                f"Gmail IMAP login failed for {self.config.user}: {exc}. "
                "If the app password was revoked, create a new one."
            ) from exc
        self._conn = conn
        return self

    def close(self) -> None:
        if self._conn is not None:
            try:
                self._conn.close()
            except imaplib.IMAP4.error:
                pass
            try:
                self._conn.logout()
            except (imaplib.IMAP4.error, OSError):
                pass
            self._conn = None

    def __enter__(self) -> "ImapClient":
        return self.connect()

    def __exit__(self, *_exc: object) -> None:
        self.close()

    # -- operations --------------------------------------------------
    def _require(self) -> imaplib.IMAP4_SSL:
        if self._conn is None:
            raise ImapError("IMAP client is not connected")
        return self._conn

    def select(self) -> int:
        """Open the folder read-only and return its UIDVALIDITY."""
        conn = self._require()
        try:
            status, _ = conn.select(f'"{self.config.folder}"', readonly=True)
        except imaplib.IMAP4.error as exc:
            raise ImapError(f"cannot open {self.config.folder!r}: {exc}") from exc
        if status != "OK":
            raise ImapError(f"cannot open {self.config.folder!r}: {status}")
        _, values = conn.response("UIDVALIDITY")
        try:
            self.uidvalidity = int(values[0])
        except (TypeError, ValueError, IndexError) as exc:
            raise ImapError("server did not report UIDVALIDITY") from exc
        return self.uidvalidity

    def search_since(self, since: date | None) -> list[int]:
        """Return UIDs received since ``since`` (all UIDs when ``None``)."""
        conn = self._require()
        criteria: list[str] = ["SINCE", since.strftime("%d-%b-%Y")] if since else ["ALL"]
        try:
            status, data = conn.uid("search", None, *criteria)
        except imaplib.IMAP4.error as exc:
            raise ImapError(f"IMAP search failed: {exc}") from exc
        if status != "OK" or not data or not isinstance(data[0], bytes):
            return []
        return [int(token) for token in data[0].split() if token.isdigit()]

    def fetch(self, uids: list[int]) -> list[FetchedEmail]:
        """Fetch and normalize messages by UID (batched, read-only)."""
        conn = self._require()
        fetched: list[FetchedEmail] = []
        for start in range(0, len(uids), _FETCH_CHUNK):
            chunk = uids[start : start + _FETCH_CHUNK]
            try:
                status, data = conn.uid("fetch", ",".join(str(uid) for uid in chunk), _FETCH_ITEMS)
            except imaplib.IMAP4.error as exc:
                raise ImapError(f"IMAP fetch failed for UIDs {chunk[:3]}…: {exc}") from exc
            if status != "OK":
                raise ImapError(f"IMAP fetch returned {status} for UIDs {chunk[:3]}…")
            for item in data or []:
                if not isinstance(item, tuple) or len(item) != 2:
                    continue
                meta, raw = item
                if not isinstance(meta, bytes) or not isinstance(raw, bytes):
                    continue
                uid_match = _UID_RE.search(meta)
                if not uid_match:
                    continue
                uid = int(uid_match.group(1))
                thread_match = _THRID_RE.search(meta)
                msgid_match = _MSGID_RE.search(meta)
                thread_id = (
                    f"gm:{thread_match.group(1).decode()}"
                    if thread_match
                    else f"imap-thread:{uid}"
                )
                message_id = (
                    f"imap:{msgid_match.group(1).decode()}"
                    if msgid_match
                    else f"imap:{self.uidvalidity}:{uid}"
                )
                fetched.append(
                    FetchedEmail(
                        uid=uid,
                        email=normalize_imap_message(
                            raw, thread_id=thread_id, message_id=message_id
                        ),
                    )
                )
        return fetched


__all__ = [
    "DEFAULT_FOLDER",
    "FetchedEmail",
    "ImapClient",
    "ImapConfig",
    "ImapError",
    "extract_body",
    "load_password",
    "normalize_imap_message",
]
