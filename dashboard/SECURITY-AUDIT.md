# Dashboard security audit — 2026-11-27

Scope: `dashboard/server/**`, `dashboard/src/**`, `dashboard/index.html`,
`dashboard/vite.config.ts`. The dashboard is a single-user, loopback-only tool
that reads the project's own artefacts and writes the tracker, so this audit
separates "a local process could do this anyway" from "a web page the user
visits can make the dashboard do it".

Method: manual review of every route and server module, plus live probes
against a throwaway instance on `127.0.0.1:3111` (health, disallowed origin,
allowlisted origin, cross-site write, response headers). No automated SAST
tooling was available in the environment.

## Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | High | Cross-site writes were accepted (CSRF) | Fixed |
| 2 | Medium | Unrelated app on port 3001 was a trusted CORS origin | Fixed |
| 3 | Low | Token compared with `!==` (timing) | Fixed |
| 4 | Low | `javascript:` URLs could reach `href` from reports/scans/tracker | Fixed |
| 5 | Low | Unhandled errors returned Express's HTML stack trace | Fixed |
| 6 | Medium | No token is required by default; every local process can read personal data | Open (by design, documented) |
| 7 | Low | API token read from `localStorage` | Open |
| 8 | Low | No Content-Security-Policy on the served SPA | Open |
| 9 | Low | Legacy `/api/applications` write routes bypass canonical matching | Open (debloat candidate) |
| 10 | Info | Liveness fetches URLs supplied by reports/scans | Accepted |
| 11 | Info | Third-party Google Fonts request in `index.html` | Open (privacy) |

### 1. CSRF on state-changing routes — fixed

CORS only stops a foreign page *reading* responses. It does not stop
`fetch(..., { mode: 'no-cors' })` or a form POST from running the route, and the
API had no Origin check. A page the user visited could therefore:

- `POST /api/scan` — start a portal scan (no body needed),
- `POST /api/postings/<id>/reveal` — spawn the OS file manager (`xdg-open`),
- `POST /api/jobs/<id>/cancel` — cancel a running job,
- change tracker state through routes whose body happens to validate.

Fix: `dashboard/server/api.mjs:119` — non-GET `/api` requests are accepted only
when they carry an allowlisted `Origin`, or carry no browser provenance at all
(CLI, curl, test runner). A write that has `Sec-Fetch-Site` but no `Origin` is
rejected when it is not same-origin.

Verified: `Origin: https://evil.example` → `403 CROSS_ORIGIN_BLOCKED`;
`Origin: http://localhost:5173` → route reached (422 for the empty body);
`Sec-Fetch-Site: cross-site` with no Origin → 403. All 10 E2E specs still pass,
including the cross-port setup (`localhost:5173` → `127.0.0.1:3102`).

### 2. Stale trusted origins — fixed

`DEFAULT_ORIGINS` still trusted `localhost:3001` / `127.0.0.1:3001` and `:5273`
from before the API moved to 3100. Port 3001 is occupied by an unrelated local
app on this machine, so that origin could read every API response — postings,
`/api/profile` (name, contact details, salary target) and `/api/debug` (logs,
absolute paths) — in the user's browser.

Fix: `dashboard/server/api.mjs:71` trusts only the Vite dev origin
(`:5173`). `DASHBOARD_ALLOWED_ORIGINS` still overrides for other setups.

### 3. Token comparison — fixed

`supplied !== AUTH_TOKEN` leaks length and compare time. Replaced with
`crypto.timingSafeEqual` behind a length check (`api.mjs:94`). Local threat
model makes this minor, but the fix is free.

### 4. URL scheme in links — fixed

`posting.url` came from report frontmatter, `*-scores.json` and tracker
`job_url`, and was rendered into `href` in `Queue`, `DetailPanel`, `TrackerView`
and `ScansView`. React 19 neutralises `javascript:` URLs, but the server should
not hand the UI a scheme it never intends to support.

Fix: `postings.mjs:43` keeps only `http(s)` URLs; anything else becomes an empty
string, so the row simply shows no open link. Verified: 0 non-http URLs across
185 real postings.

### 5. Error responses — fixed

Express 5's default handler answers with an HTML page that includes the stack
and absolute file paths. A JSON error middleware now returns the same
`{ error, code, hint, requestId }` shape as `sendError`, logs the failure, and
never includes a stack (`api.mjs:972`).

### 6. No token by default — open, accepted

`AUTH_TOKEN` is optional; without `.dashboard-token` or `DASHBOARD_API_TOKEN`,
anything that can reach `127.0.0.1:3100` can read the profile and tracker and
mutate statuses. That is the documented single-user local mode. If the machine
is shared, set a token:

```bash
printf '%s' "$(openssl rand -hex 24)" > .dashboard-token
```

`.dashboard-token` is not currently listed in `.gitignore`, so add it there
before creating the file. Alternatively export `DASHBOARD_API_TOKEN` in the
shell that starts the API. Verified on a throwaway instance: `/api/health` 200
without a token, `/api/postings` 401 without and with a wrong token, 200 with
the right one.

### 7. Token in localStorage — open

`src/lib/api.ts:52` falls back to `localStorage['dashboard-api-token']`, which
any script on the origin can read. There is no HTML-injection sink today
(`Markdown.tsx` builds React text nodes, links are `http(s)` only), so this is
defence-in-depth: prefer `sessionStorage`, or prompt for the token per session.

### 8. No CSP — open

The production build is a single HTML file with inline JS/CSS
(`vite-plugin-singlefile`), so a useful CSP would need `'unsafe-inline'` for
scripts. Added `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`
and `X-Frame-Options: DENY` (`api.mjs:101`). A CSP is only worth adding if the
build stops inlining.

### 9. Legacy write routes — open, debloat candidate

`POST /api/applications` and `PUT /api/applications/:id` write the tracker
without the report/URL/role matching that `mutations.mjs` uses, and the UI does
not call them (only the E2E helper calls `GET /api/applications`). Removing the
two write routes shrinks the mutation surface to `mutations.mjs`. Left in place
because they are a documented "receipts for older clients" contract.

### 10. Liveness fetches arbitrary source URLs — accepted

`checkUrls` visits whatever URL a report or scan row carries, so a hostile
posting URL could make the dashboard's Chromium request an internal address.
The URL comes from the user's own pipeline output and the check is explicitly
user-triggered, one posting at a time; restricting to public IPs would break
legitimate company-internal postings. Documented, not changed.

### 11. Third-party font request — open, privacy

`index.html` loads Public Sans / JetBrains Mono from `fonts.googleapis.com`, so
opening the dashboard contacts Google on every load. Self-hosting the two font
files removes the request (and one blocking round-trip).

## Positive findings

- Writes go through `scripts/lib/tracker-store.mjs` only; `escapeCell` stops
  pipe/newline table injection, and the single-writer lock is respected.
- File serving is basename-only (`serveArtifact`) with containment checks on
  document/report paths and `withinRevealRoot` before any `xdg-open`.
- No shell interpolation: scans use a fixed `exec` string; package/cover-letter
  rendering uses `execFile` with an argument array.
- Job fan-out is bounded (`MAX_BULK_IDS` 50, `MAX_LIVENESS_URLS` 40,
  `MAX_PACKAGES` 10) and Playwright runs strictly one job at a time.
- Log records redact keys matching token/secret/password/authorization/session
  before they are written or returned by `/api/debug`.
- `/api/health` is the only unauthenticated route; everything else goes through
  the token check when a token exists.

## Recommendations, in order

1. Set `DASHBOARD_API_TOKEN` if the machine is not single-user, and add
   `.dashboard-token` to `.gitignore` first.
2. Remove the legacy `POST`/`PUT /api/applications` routes; keep `GET` for E2E.
3. Self-host the two fonts.
4. Move the token out of `localStorage`.
