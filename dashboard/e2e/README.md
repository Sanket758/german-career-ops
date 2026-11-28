# Career-Ops Dashboard — E2E suite

Playwright tests for the queue, triage writes, the other views and the phone
layout. The API under test is always booted from a throwaway sandbox.

```bash
cd dashboard
npm run test:e2e
npm run test:e2e:headed
npm run test:e2e:report
```

Requires `npx playwright install chromium`.

## Isolation

`e2e/scripts/sandbox.mjs` rebuilds `/tmp/opencode/jobtrackr-e2e` from the repo:

```
sandbox/
├── dashboard/server/          copy of the API and its lib modules
├── dashboard/node_modules     symlink to the repo's dashboard deps
├── node_modules               symlink to the repo root deps (js-yaml, playwright)
├── scripts/lib/               copy of the shared tracker modules
├── scripts/liveness-core.mjs  copy of the classifier imported by lib/liveness.mjs
├── reports/                   copy of the current evaluation reports
├── data/applications.md       copy of the real tracker, reset between tests
├── data/job-descriptions/     copy
├── data/daily-scans/          copy
├── output/                    copy
├── config/profile.yml         copy
└── .pristine/applications.md  snapshot restored by resetSandboxTracker()
```

The API is started on `127.0.0.1:3102` (override with `E2E_API_PORT`) and Vite
on `5173`. The real `data/applications.md` is never written to.

## Specs

| Spec | Covers |
| --- | --- |
| `01-queue.spec.ts` | Evaluated roles rank above pre-scores, ladder renders, tabs + search filter |
| `02-triage.spec.ts` | Applied row is created once, SKIP reason is stored, status change updates the same row, report renders |
| `03-views.spec.ts` | Rail reaches Applications, Scans and Profile with real content |
| `04-phone.spec.ts` | Bottom navigation, detail sheet, no horizontal page overflow |
| `05-bulk.spec.ts` | Multi-select bulk applied writes one row per posting; Profile diagnostics render |

Mutating tests call `resetSandboxTracker()` in `beforeEach`. The bulk test uses
the `Bulk triage` region and its confirmation step. Locators use roles,
accessible names and the stable structural classes (`qrow`, `drawer`,
`ladder__dot`).

The suite does not run liveness or package jobs: both launch Chromium against the
network and would make the suite slow and non-deterministic. Their modules are
covered by `server/test/liveness.test.mjs` and `server/test/packages.test.mjs`,
and the smoke path is documented in `dashboard/README.md`.

Job summaries, structured logs and liveness results written during a run live
under the sandbox `data/` directory, never in the real `data/`.

## Sandbox commands

```bash
node e2e/scripts/sandbox.mjs prepare
node e2e/scripts/sandbox.mjs reset
node e2e/scripts/sandbox.mjs status
```
