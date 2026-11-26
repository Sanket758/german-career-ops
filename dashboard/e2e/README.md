# JobTrackr Dashboard — E2E Test Suite

Playwright end-to-end tests for the career-ops dashboard (`dashboard/src`) and
its Express API (`dashboard/server/api.mjs`).

## Quick start

```bash
cd dashboard
npm run test:e2e            # full suite (43+ tests, ~1.5 min)
npm run test:e2e:headed     # same, with a visible browser
npm run test:e2e:report     # open the HTML report
```

Requires the Playwright browser binaries:

```bash
npx playwright install chromium
```

## How the suite is isolated from your real data

`dashboard/server/api.mjs` resolves its project root from its own location, so
it reads **and writes** `data/applications.md` relative to wherever it runs.
The suite therefore boots the API from a throwaway sandbox root:

```
/tmp/opencode/jobtrackr-e2e/          (override with E2E_SANDBOX_ROOT)
├── dashboard/server/api.mjs   ← copy; its __dirname decides the data root
├── dashboard/node_modules     ← symlink to the repo's node_modules
├── data/                      ← seeded copy of the real data dir
├── config/profile.yml         ← seeded copy
└── .pristine/applications.md  ← snapshot used to reset state between tests
```

`e2e/scripts/sandbox.mjs` builds it; `e2e/scripts/sandbox-api.mjs` builds it and
then boots the API. The real `data/applications.md` is **never** written to.

```bash
node e2e/scripts/sandbox.mjs prepare   # rebuild the sandbox from the repo
node e2e/scripts/sandbox.mjs reset     # restore the pristine tracker
node e2e/scripts/sandbox.mjs status    # show what the sandbox contains
```

## Layout

```
dashboard/
├── playwright.config.ts        # baseURL, reporters, webServer, artifacts
└── e2e/
    ├── scripts/
    │   ├── sandbox.mjs        # sandbox prepare / reset / status
    │   └── sandbox-api.mjs    # webServer entry: prepare + boot the API
    ├── helpers/
    │   ├── dashboard.ts       # page object (locators + navigation helpers)
    │   └── sandbox.ts         # tracker reset/append + API reads
    ├── specs/                 # one file per feature area
    └── artifacts/             # gitignored: screenshots, videos, traces, reports
```

## Coverage

| Spec | Area | Tests |
| --- | --- | --- |
| `01-dashboard-shell` | Boot, LIVE/DEMO indicator, metric cards vs. API, tab navigation, sidebar collapse, ⌘K focus | 6 |
| `02-applications-table` | Row counts, status chips, search, empty state, sorting, sidebar visibility toggles | 7 |
| `03-application-detail` | Open/close modal, status change persisted to the tracker, notes, write-failure error | 5 |
| `04-new-application` | Disabled save button, create + appear in tracker, initial status, API error, cancel | 5 |
| `05-pipeline-board` | Stage columns, card placement, card → detail modal, SKIP stage hidden | 4 |
| `06-burn-list` | Cooldown summary tiles, countdowns, Ready / Cooldown filters | 4 |
| `07-degraded-states` | API unreachable → demo fallback, empty tracker, 500 responses, failed create | 4 |
| `08-responsive` | Phone rail collapse/expand, collapsed-rail navigation, tablet width, no sideways page scroll | 5 |
| `09-tracker-integrity` | Rows with non-canonical status, missing score, missing report link | 3 |
| `10-visual-evidence` | Screenshot capture of every major view (desktop + phone) | 1 |

## Artifacts

| Path | Contents |
| --- | --- |
| `e2e/artifacts/html-report/index.html` | Playwright HTML report |
| `e2e/artifacts/junit.xml` | JUnit XML for CI |
| `e2e/artifacts/test-results/` | Screenshots, videos and traces per test (failures keep the trace) |
| `e2e/artifacts/screenshots/` | Visual evidence PNGs of every view |

## Adding a test

```ts
import { expect, test } from '@playwright/test';
import { Dashboard } from '../helpers/dashboard';

test('should <expected behaviour>', async ({ page }) => {
  const dash = new Dashboard(page);
  await dash.open();                       // boots the app and waits for the API probe
  await dash.openTab('Applications');     // header tab
  // Act + Assert …
});
```

Conventions used in this suite:

* Locate by **role / accessible name**, never by Tailwind class. The app ships
  no `data-testid` attributes, so the page object centralises the locators.
* Never wait on a timer — use `expect(...).toBeVisible()` and `expect.poll`.
* Mutating tests call `resetSandboxTracker()` in `beforeEach`/`afterEach`.
* Guard data-dependent assertions with `test.skip(...)` when the tracker does
  not contain the rows a test needs.

## Notes

* The frontend calls `http://localhost:3001` directly (CORS is enabled
  server-side), so the API must own port 3001 during a run.
* `fullyParallel` is off and `workers: 1` — the suite shares one sandbox
  tracker.
* `retries` is 0 locally and 1 in CI (`CI=true`).
