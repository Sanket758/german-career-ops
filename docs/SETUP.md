# Setup

## Requirements

- Node.js 18 or newer and npm
- Playwright Chromium for browser-based workflows
- Python 3 and the dependencies listed by the resume package when building a CV

## Install and validate

```bash
npm install
npx playwright install chromium
npm run doctor
```

## Create user configuration

```bash
cp config/profile.example.yml config/profile.yml
cp templates/portals.example.yml portals.yml
```

Edit these local files with your own target roles, preferences, and sources. Configure a resume source from `config/resume-source.example.yml` if the workflow needs a CV artifact. Add your CV facts to the user-owned resume data files described in [the resume guide](../resume/README.md).

Keep identity, contact details, CV facts, metrics, job-search history, and generated files private. Do not commit them. See [Data Contract](DATA_CONTRACT.md) and [Security](SECURITY.md).

## Run workflows

Use `npm run` to list package commands. Common entrypoints include:

```bash
npm run scan
npm run jds:fetch -- --help
npm run workflow -- --help
npm run dashboard
npm run verify
```

A scan requires `portals.yml`; profile-aware evaluation requires `config/profile.yml`. Browser workflows may require a browser session or service credentials configured locally.
