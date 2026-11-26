#!/usr/bin/env python3
"""Block commits and pushes that contain credentials.

Runs from git hooks, but works standalone:

    python3 scripts/check_secrets.py --staged
    python3 scripts/check_secrets.py --range origin/main..HEAD
    python3 scripts/check_secrets.py --files path/to/file ...

Exit codes: 0 = clean, 1 = a secret was found.
Only added lines are scanned, so existing history never blocks unrelated work.
"""

from __future__ import annotations

import math
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import PurePosixPath


# ── Rules ────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Rule:
    name: str
    pattern: re.Pattern[str]


RULES = (
    Rule("Google OAuth client secret", re.compile(r"GOCSPX-[A-Za-z0-9_-]{20,}")),
    Rule("Google API key", re.compile(r"AIza[0-9A-Za-z_-]{35}")),
    Rule("Google service-account JSON", re.compile(r'"type"\s*:\s*"service_account"')),
    Rule("GitHub token", re.compile(r"gh[pousr]_[A-Za-z0-9]{36,}")),
    Rule("GitHub fine-grained token", re.compile(r"github_pat_[A-Za-z0-9_]{50,}")),
    Rule("Slack token", re.compile(r"xox[baprs]-[A-Za-z0-9-]{10,}")),
    Rule("AWS access key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    Rule(
        "AWS secret key",
        re.compile(r"(?i)aws_?secret_?access_?key\s*[:=]\s*['\"]?[A-Za-z0-9/+=]{40}"),
    ),
    Rule("OpenAI key", re.compile(r"sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}")),
    Rule("Anthropic key", re.compile(r"sk-ant-[A-Za-z0-9_-]{20,}")),
    Rule("Stripe live key", re.compile(r"[sr]k_live_[0-9A-Za-z]{20,}")),
    Rule("SendGrid key", re.compile(r"SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}")),
    Rule(
        "Private key",
        re.compile(r"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----"),
    ),
    Rule(
        "JSON Web Token",
        re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),
    ),
)

GENERIC_ASSIGNMENT = re.compile(
    r"(?i)\b(api[_-]?key|secret|token|password|passwd|pwd|"
    r"client[_-]?secret|access[_-]?key)\b\s*[:=]\s*['\"]([^'\"]{12,})['\"]"
)

PLACEHOLDER = re.compile(
    r"(?i)(example|sample|dummy|fake|placeholder|redacted|changeme|"
    r"your[-_ ]|xxx+|<[^>]+>|\{\{|\$\{|test[-_]?key|notreal|invalid|"
    r"lorem|foobar|hunter2)"
)

# Paths where synthetic credentials are expected.
ALLOWLISTED_DIRS = ("examples/", "tests/fixtures/", "testdata/")
SKIPPED_DIRS = (
    "node_modules/", ".git/", "dist/", "build/", "venv/", ".venv/",
    "site-packages/", "vendor/",
)
SKIPPED_FILES = ("package-lock.json", "pnpm-lock.yaml", "yarn.lock", "poetry.lock")

SENSITIVE_NAMES = (
    (re.compile(r"(^|/)\.env$"), ".env file"),
    (
        re.compile(r"(^|/)\.env\.(?!example|template|sample)[^.]+$"),
        ".env file",
    ),
    (re.compile(r"(^|/)credentials\.json$"), "credentials.json"),
    (re.compile(r"(^|/)client_secret.*\.json$"), "OAuth client secret file"),
    (re.compile(r"(^|/)gmail-creds\.json$"), "Gmail credential file"),
    (re.compile(r"(^|/)token\.json$"), "OAuth token file"),
    (re.compile(r"(^|/)service[-_]?account.*\.json$"), "service-account file"),
    (re.compile(r"(^|/)id_(rsa|ed25519|ecdsa)$"), "SSH private key"),
    (re.compile(r"\.(pem|p12|pfx|key)$"), "private key material"),
)


def _placeholder(value: str) -> bool:
    return bool(PLACEHOLDER.search(value))


def _entropy(value: str) -> float:
    """Shannon entropy per character (random-looking strings score higher)."""
    if not value:
        return 0.0
    counts: dict[str, int] = {}
    for char in value:
        counts[char] = counts.get(char, 0) + 1
    length = len(value)
    return -sum(
        (count / length) * math.log2(count / length) for count in counts.values()
    )


def _looks_random(value: str) -> bool:
    """Heuristic for the generic `password = "..."` rule."""
    if len(value) < 16 or _placeholder(value):
        return False
    if value.startswith(("http://", "https://", "process.env", "os.environ")):
        return False
    if not (re.search(r"[A-Za-z]", value) and re.search(r"[0-9]", value)):
        return False
    return _entropy(value) >= 3.2


def _redact(value: str) -> str:
    if len(value) <= 12:
        return f"{value[:2]}...{value[-2:]}"
    return f"{value[:4]}...{value[-4:]} ({len(value)} chars)"


def _skip_path(path: str) -> bool:
    if any(part in path for part in SKIPPED_DIRS):
        return True
    if PurePosixPath(path).name in SKIPPED_FILES:
        return True
    if path.startswith(ALLOWLISTED_DIRS):
        return True
    return False


def _sensitive_name(path: str) -> str | None:
    for pattern, label in SENSITIVE_NAMES:
        if pattern.search(path):
            return label
    return None


def _check_text(path: str, line_no: int, text: str, source: str, findings: list[str]) -> None:
    if _skip_path(path) or _placeholder(text):
        return
    for rule in RULES:
        match = rule.pattern.search(text)
        if match:
            findings.append(
                f"{path}:{line_no}  {rule.name}  {_redact(match.group(0))}"
                f"  [{source}]"
            )
            return
    match = GENERIC_ASSIGNMENT.search(text)
    if match and _looks_random(match.group(2)):
        findings.append(
            f"{path}:{line_no}  Hard-coded {match.group(1)}"
            f"  {_redact(match.group(2))}  [{source}]"
        )


# ── Git helpers ──────────────────────────────────────────────────────

def _git(*args: str) -> str:
    proc = subprocess.run(
        ["git", *args],
        capture_output=True,
        text=True,
        errors="replace",
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or f"git {' '.join(args)} failed")
    return proc.stdout


def _scan_diff(diff: str, source: str, findings: list[str]) -> None:
    path = ""
    line_no = 0
    for raw in diff.splitlines():
        if raw.startswith("+++ b/"):
            path = raw[6:]
            continue
        if raw.startswith("+++ /dev/null"):
            path = ""
            continue
        if raw.startswith("@@"):
            match = re.search(r"\+(\d+)", raw)
            line_no = int(match.group(1)) if match else 0
            continue
        if raw.startswith("+") and not raw.startswith("+++"):
            if path:
                _check_text(path, line_no, raw[1:], source, findings)
            line_no += 1
        elif raw.startswith("-") and not raw.startswith("---"):
            continue
        else:
            line_no += 1


def _check_names(names: list[str], source: str, findings: list[str]) -> None:
    for name in names:
        label = _sensitive_name(name)
        if label:
            findings.append(f"{name}:0  Sensitive file blocked ({label})  [{source}]")


def _changed_names(spec: str) -> list[str]:
    out = _git("diff", "--name-only", "--diff-filter=ACMR", spec)
    return [line for line in out.splitlines() if line]


# ── Modes ────────────────────────────────────────────────────────────

def scan_staged() -> list[str]:
    findings: list[str] = []
    _check_names(_changed_names("--cached"), "staged", findings)
    diff = _git("diff", "--cached", "--diff-filter=ACMR", "--unified=0", "--no-color")
    _scan_diff(diff, "staged", findings)
    return findings


def scan_range(base: str, head: str) -> list[str]:
    findings: list[str] = []
    if set(base) == {"0"}:
        commits = _git("rev-list", head, "--not", "--remotes").split()
    else:
        commits = _git("rev-list", f"{base}..{head}").split()
    for commit in commits:
        source = f"commit {commit[:8]}"
        _check_names(
            [n for n in _git("show", "--format=", "--name-only", commit).splitlines() if n],
            source,
            findings,
        )
        diff = _git("show", "--format=", "--unified=0", "--no-color", commit)
        _scan_diff(diff, source, findings)
    return findings


def scan_pre_push() -> list[str]:
    findings: list[str] = []
    for line in sys.stdin:
        parts = line.split()
        if len(parts) != 4:
            continue
        _local_ref, local_sha, _remote_ref, remote_sha = parts
        if set(local_sha) == {"0"}:
            continue  # deleting a ref
        findings.extend(scan_range(remote_sha, local_sha))
    return findings


def scan_files(paths: list[str]) -> list[str]:
    findings: list[str] = []
    _check_names(paths, "files", findings)
    for path in paths:
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as handle:
                for line_no, text in enumerate(handle, start=1):
                    _check_text(path, line_no, text.rstrip("\n"), "file", findings)
        except OSError as exc:
            findings.append(f"{path}:0  could not read ({exc})  [files]")
    return findings


def _main(argv: list[str]) -> int:
    if "--staged" in argv:
        findings, label, bypass = scan_staged(), "commit", "--no-verify"
    elif "--pre-push" in argv:
        findings, label, bypass = scan_pre_push(), "push", "--no-verify"
    elif "--range" in argv:
        index = argv.index("--range")
        try:
            base, head = argv[index + 1], argv[index + 2]
        except IndexError:
            print("usage: check_secrets.py --range BASE HEAD", file=sys.stderr)
            return 1
        findings, label, bypass = scan_range(base, head), "push", "--no-verify"
    elif "--files" in argv:
        index = argv.index("--files")
        findings, label, bypass = scan_files(argv[index + 1:]), "files", None
    else:
        print(
            "usage: check_secrets.py --staged | --pre-push | --range BASE HEAD | --files PATH...",
            file=sys.stderr,
        )
        return 1

    if not findings:
        return 0

    unique = list(dict.fromkeys(findings))
    print("", file=sys.stderr)
    print("  BLOCKED: potential secret(s) detected.", file=sys.stderr)
    print("", file=sys.stderr)
    for item in unique:
        print(f"    {item}", file=sys.stderr)
    print("", file=sys.stderr)
    print("  Remove the value and rotate it if it was real.", file=sys.stderr)
    print("  If it is a false positive, add a narrow allowlist entry", file=sys.stderr)
    print(f"  in scripts/check_secrets.py, then retry the {label}.", file=sys.stderr)
    if bypass:
        print(f"  Last resort: git {label.split()[0]} {bypass}", file=sys.stderr)
    print("", file=sys.stderr)
    return 1


if __name__ == "__main__":
    try:
        raise SystemExit(_main(sys.argv[1:]))
    except RuntimeError as exc:
        print(f"check_secrets: {exc}", file=sys.stderr)
        raise SystemExit(1)
