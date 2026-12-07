#!/usr/bin/env python3
"""CLI entry point for the Gmail compose subagent.

Usage:
    python -m integrations.gmail.compose \
        --recipient nikolaus@beebop.ai \
        --subject "Application ..." \
        --body "Email body text..." \
        --cv /path/to/cv.pdf \
        --dry-run

Or, for a full job-posting pipeline:
    python -m integrations.gmail.compose --job-url=https://... --recipient nikolaus@beebop.ai

What it does:
  1. Fetches or parses the job description.
  2. Analyzes the role requirements.
  3. Matches the user's CV data to the role.
  4. Writes a fully customized email body (no placeholders).
  5. Attaches the tailored CV PDF.
  6. Saves the result as a Gmail DRAFT (compose scope).

Does NOT send the email. The user reviews the draft in the Gmail UI
(NDC: "Save to draft" → "Send"). The draft ID and a human-readable summary
are printed to stdout and written to data/draft-summary.md.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Ensure the package is importable regardless of cwd.
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from integrations.gmail.compose import subagent  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Gmail compose subagent: write a tailored application email, "
        "attach a tailored CV, and save it as a Gmail draft.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument(
        "--recipient",
        required=True,
        help="Recipient email address (e.g. recruiter).",
    )
    parser.add_argument(
        "--job-url",
        help="URL to a job posting. If omitted, --job-text must be provided.",
    )
    parser.add_argument(
        "--job-text",
        help="Raw job description text. Overrides --job-url.",
    )
    parser.add_argument(
        "--cv",
        help="Path to a tailored CV PDF to attach. Defaults to the generic CV "
        "PDF in output/ (or cv.md if no PDF exists).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Build the email and print it, but do NOT save the draft.",
    )
    parser.add_argument(
        "--summary",
        type=Path,
        default=subagent.SUMMARY_PATH,
        help="Path for the human-readable draft summary file.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    # ── Resolve job description ──────────────────────────────────────────
    if args.job_url and args.job_text:
        parser.error("Provide only one of --job-url or --job-text.")
    if not args.job_url and not args.job_text:
        parser.error("One of --job-url or --job-text is required.")

    job_text = args.job_text
    if args.job_url:
        try:
            job_text = subagent.fetch_job_description(args.job_url)
            print(f"[fetch] Job description fetched from {args.job_url}")
        except Exception as exc:
            print(f"[fetch] Failed to fetch job URL: {exc}", file=sys.stderr)
            print("[fetch] Falling back to --job-text if provided.", file=sys.stderr)

    # ── Run the subagent pipeline ────────────────────────────────────────
    print(f"[role] Analyzing job description ({len(job_text)} chars)...")
    profile = subagent.analyze_role(job_text)

    print(f"[role] Company: {profile.company or 'unknown'}")
    print(f"[role] Position: {profile.position or 'unknown'}")
    print(f"[role] Stack: {', '.join(profile.stack) or 'unknown'}")
    print(f"[role] Seniority: {profile.seniority or 'unknown'}")

    print("[cv] Loading CV and matching sections...")
    cv_sections = subagent.load_cv_sections(subagent.CV_MD_PATH)

    print(f"[cv] Best matches: {[s for s, _ in subagent.match_cv_sections(profile, cv_sections)[:3]]}")

    if args.dry_run:
        body = subagent.build_email_body(profile, cv_sections)
        print("\n" + "=" * 60)
        print("DRY RUN — email body (no draft saved):")
        print("=" * 60)
        print(body)
        return 0

    print("[compose] Building draft...")
    try:
        result = subagent.create_application_draft(
            job_input=job_text,
            recipient=args.recipient,
            cv_path_override=args.cv,
        )
    except Exception as exc:
        print(f"[error] Failed to create draft: {exc}", file=sys.stderr)
        return 1

    print(f"\n[success] Draft saved!")
    print(f"  To:      {result['recipient']}")
    print(f"  Draft:   {result['draft_id']}")
    print(f"  Subject: {result['subject']}")
    print(f"  CV:      {result['cv_path']}")
    print(f"  Summary: {result['summary_path']}")

    summary_text = (
        f"Subject: {result['subject']}\n"
        f"Draft: {result['draft_id']}\n"
        f"To: {result['recipient']}\n"
        f"CV: {result['cv_path']}\n"
    )
    args.summary.parent.mkdir(parents=True, exist_ok=True)
    args.summary.write_text(summary_text, encoding="utf-8")

    print(f"\n[done] Draft summary written to {args.summary}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
