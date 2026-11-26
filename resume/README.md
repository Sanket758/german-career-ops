# Bundled Resume Builder

This directory contains the reusable resume renderer and verifier. It
is included so a fresh clone can build resume artifacts without access to the
author's private `Mission - Job` directory.

## Build

From the repository root:

```bash
python3 -m pip install -r requirements.txt
bash build_resume.sh
```

The renderer needs a Chromium-compatible browser plus `pdfinfo`, `pdftotext`,
`pdffonts`, and `pdftoppm` on `PATH`. Set `CHROME_BIN` when the browser is
installed under a non-standard path. The repository's Nix shell provisions the
Poppler and Python dependencies.

The root wrapper uses an external project configured in
`config/resume-source.yml` when that file exists. A fresh clone uses this
bundled project instead.

## Customize

Edit the YAML files in `data/` and keep metrics registered in
`data/metrics_evidence.yaml`. Generated PDFs, extracted text, and previews are
ignored by Git unless intentionally added to a release.

The repository does not include a candidate CV. Create the user-owned YAML data
files described in `data/README.md` before building.
