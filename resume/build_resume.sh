#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILDER_ROOT="${RESUME_BUILDER_ROOT:-$ROOT}"
for tool in pdfinfo pdftotext pdffonts pdftoppm; do
	command -v "$tool" >/dev/null || {
		echo "Missing required tool: $tool (install poppler-utils)" >&2
		exit 1
	}
done

RESUME_BUILDER_ROOT="$BUILDER_ROOT" python3 "$ROOT/src/build_resume.py"
RESUME_BUILDER_ROOT="$BUILDER_ROOT" python3 "$ROOT/src/verify_resume.py"
printf 'Resume build and verification completed in %s/pdfs\n' "$BUILDER_ROOT"