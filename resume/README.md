# Bundled Resume Builder

This directory contains an optional CV renderer, verifier, and configurable German CV checker. The repository does not include candidate resume data.

## Prerequisites

From the repository root, install the Python requirements and browser tooling used by the renderer:

```bash
python3 -m pip install -r requirements.txt
npx playwright install chromium
```

The builder also uses Poppler utilities (`pdfinfo`, `pdftotext`, `pdffonts`, and `pdftoppm`). Set `CHROME_BIN` if Chromium is installed outside the expected path.

## Add your data

Create the user-owned `resume/data/resume.yaml` input expected by the renderer. The repository intentionally does not include candidate data or a completed resume YAML file. Keep resume facts, contact details, metric evidence, and generated PDFs private. Local German CV rule overrides belong in the ignored `resume/data/cv_rules.local.yaml` file. See [the CV rules guide](cv_rules/german_cv_rules.md).

## Build and verify

From the repository root:

```bash
bash resume/build_resume.sh
```

The root wrapper may use a configured resume source. Without an override, it uses the bundled builder and expects local user data to exist.
