#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -f "$ROOT/config/resume-source.yml" ]]; then
    SOURCE_ROOT="$(node --input-type=module -e "import { loadResumeSource } from './scripts/resume-source.mjs'; console.log(loadResumeSource().projectRoot)")"
else
    SOURCE_ROOT="$ROOT/resume"
fi

RESUME_BUILDER_ROOT="$SOURCE_ROOT" exec bash "$ROOT/resume/build_resume.sh"