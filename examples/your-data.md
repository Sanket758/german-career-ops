# Add your own job search data

This repository contains the workflow, reusable templates, and fictional examples. Keep your candidate data on your own machine.

1. Copy `config/profile.example.yml` to `config/profile.yml` and replace the example values with your own.
2. Copy `config/resume-source.example.yml` to `config/resume-source.yml` and point it at your local CV files.
3. Create `cv.md` for the text used in evaluations. Keep your PDF or DOCX CV in a local folder such as `resume/private/`.
4. Copy `templates/portals.example.yml` to `portals.yml` and customize your search sources.
5. Keep generated application materials, reports, tracker data, and session state in the ignored local folders described in `.gitignore`.

These personal paths are ignored by Git. Before pushing, run `git status --short` and confirm that only intended source files are staged. Do not force-add personal documents with `git add -f`.

For automatic checks on every commit, run `git config core.hooksPath .githooks` once after cloning. The pre-commit hook blocks candidate-specific paths and common credentials. You can run the same checks manually with `npm run privacy:check` and `python3 scripts/check_secrets.py --staged`. These checks are a backstop; `.gitignore` and reviewing staged files remain essential.

The repository's example profile and CV are fictional. Replace them only in your local copies; do not commit your own profile, CV, contact details, job application exports, or generated PDFs.
