# Data Contract

German Career Ops separates reusable project code and examples from user-owned job-search data. The repository does not host or collect this data. Local scripts and configured integrations may read or transmit it as needed for a workflow.

## User-owned data

Typical local files include:

| Data | Typical location |
|---|---|
| Candidate profile and preferences | `config/profile.yml` |
| Resume source override | `config/resume-source.yml` |
| Resume facts and metric evidence | `resume/data/` |
| Portal configuration | `portals.yml` |
| Applications and pending items | `data/` |
| Evaluations and generated documents | `reports/`, `output/` |

Use the checked-in `*.example.yml` files as templates. Confirm the current ignore rules before adding local files, and do not commit personal data, credentials, or generated artifacts.

## Shared project files

Files such as scripts, modes, templates, and example configuration are reusable project assets. Keep examples synthetic and portable. Changes to shared files should not embed a particular user's identity, work history, job targets, or local filesystem paths.

## Integrations

A workflow can pass relevant data to services configured by the user, including AI providers, job boards, browser sessions, and GitHub. Review the data each integration receives and its applicable terms. Do not store access tokens in repository files.
