/**
 * liveness.mjs — checks whether a posting still exists, without guessing.
 *
 * The browser pass is deliberately conservative:
 *   404/410 or an explicit "no longer available" phrase → expired
 *   visible apply control                                  → active
 *   401/403/429, sign-in walls, timeouts                   → uncertain
 *
 * An uncertain result is never treated as closed. The dashboard shows it and
 * offers a manual "No longer available" triage; it never writes a status on its
 * own. Results are cached in data/liveness.json with the timestamp of the check.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DIR } from './paths.mjs';
import { logEvent, agentError } from './log.mjs';
import { classifyLiveness } from '../../../scripts/liveness-core.mjs';

export const LIVENESS_FILE = process.env.DASHBOARD_LIVENESS_FILE || path.join(DIR.data, 'liveness.json');
const DAY_MS = 86_400_000;

function normalizeKey(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function emptyStore() {
  return { version: 1, updatedAt: null, results: {} };
}

export function readLiveness() {
  try {
    const parsed = JSON.parse(fs.readFileSync(LIVENESS_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.results) return parsed;
  } catch {
    // A missing file is the normal first-run state.
  }
  return emptyStore();
}

export function getLiveness(url, store = readLiveness()) {
  const key = normalizeKey(url);
  if (!key) return null;
  return store.results[key] || null;
}

export function livenessAgeDays(entry, today = new Date()) {
  if (!entry?.checkedAt) return null;
  const then = Date.parse(entry.checkedAt);
  if (Number.isNaN(then)) return null;
  return Math.max(0, Math.floor((today.getTime() - then) / DAY_MS));
}

function writeStore(store) {
  store.updatedAt = new Date().toISOString();
  try {
    fs.mkdirSync(path.dirname(LIVENESS_FILE), { recursive: true });
    const temp = `${LIVENESS_FILE}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(store, null, 2)}\n`);
    fs.renameSync(temp, LIVENESS_FILE);
  } catch (err) {
    logEvent('error', 'liveness.write', `Could not save liveness results: ${err.message}`, {
      file: LIVENESS_FILE,
    });
  }
}

export function recordLiveness(url, result) {
  const key = normalizeKey(url);
  if (!key) return null;
  const store = readLiveness();
  const entry = {
    status: result.status,
    reason: result.reason,
    httpStatus: result.httpStatus ?? 0,
    finalUrl: result.finalUrl || url,
    checkedAt: new Date().toISOString(),
  };
  store.results[key] = entry;
  writeStore(store);
  return entry;
}

export function livenessSummary(store = readLiveness()) {
  const values = Object.values(store.results || {});
  const count = (status) => values.filter((entry) => entry.status === status).length;
  return {
    total: values.length,
    active: count('active'),
    expired: count('expired'),
    uncertain: count('uncertain'),
    lastCheckedAt: values
      .map((entry) => entry.checkedAt)
      .filter(Boolean)
      .sort()
      .at(-1) || null,
    file: LIVENESS_FILE,
  };
}

async function inspectPage(page, url) {
  let response;
  try {
    response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
  } catch (err) {
    return {
      status: 'uncertain',
      reason: `navigation did not complete: ${String(err.message).split('\n')[0]}`,
      httpStatus: 0,
      finalUrl: page.url(),
    };
  }

  const httpStatus = response?.status() ?? 0;

  // Access walls prove nothing about the posting, so they are never expired.
  if ([401, 403, 429].includes(httpStatus)) {
    return {
      status: 'uncertain',
      reason: `HTTP ${httpStatus} — access wall, not proof the posting is closed`,
      httpStatus,
      finalUrl: page.url(),
    };
  }

  // Give client-rendered ATS pages a moment to hydrate.
  await page.waitForTimeout(1200);

  const finalUrl = page.url();
  const bodyText = await page.evaluate(() => (document.body?.innerText || '').slice(0, 30_000));
  const applyControls = await page.evaluate(() => {
    const candidates = Array.from(
      document.querySelectorAll(
        'a, button, input[type="submit"], input[type="button"], [role="button"]',
      ),
    );
    return candidates
      .filter((element) => {
        if (element.closest('nav, header, footer')) return false;
        if (element.closest('[aria-hidden="true"]')) return false;
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        if (!element.getClientRects().length) return false;
        return Array.from(element.getClientRects()).some(
          (rect) => rect.width > 0 && rect.height > 0,
        );
      })
      .map((element) =>
        [
          element.innerText,
          element.value,
          element.getAttribute('aria-label'),
          element.getAttribute('title'),
        ]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim(),
      )
      .filter(Boolean);
  });

  const verdict = classifyLiveness({ status: httpStatus, finalUrl, bodyText, applyControls });
  return {
    status: verdict.result,
    reason: verdict.reason,
    httpStatus,
    finalUrl,
  };
}

/**
 * Check a list of URLs sequentially in one browser. Records each result as it
 * arrives and stops between items when the job is cancelled.
 *
 * @param {string[]} urls
 * @param {{log: Function, progress: Function, cancelled: boolean}} ctx
 */
export async function checkUrls(urls, ctx) {
  const unique = [...new Set(urls.map(normalizeKey).filter(Boolean))];
  if (!unique.length) {
    throw agentError('No posting URLs to check.', {
      code: 'NO_URLS',
      hint: 'This posting has no URL. Add one to its report or tracker row, or triage it manually.',
    });
  }

  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (err) {
    throw agentError('Playwright is not available to the dashboard server.', {
      code: 'PLAYWRIGHT_MISSING',
      hint: 'Run `npm install` and `npx playwright install chromium`, then start the job again.',
      details: err.message,
    });
  }

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (err) {
    throw agentError('Chromium could not start for the liveness check.', {
      code: 'BROWSER_LAUNCH_FAILED',
      hint: 'Run `npx playwright install chromium`. If this is a server without a display, install the Playwright system dependencies.',
      details: err.message,
    });
  }

  const results = [];
  const page = await browser.newPage();
  try {
    for (let index = 0; index < unique.length; index += 1) {
      if (ctx.cancelled) break;
      const url = unique[index];
      ctx.progress(index, unique.length, `Checking ${index + 1} of ${unique.length}`);
      let result;
      try {
        result = await inspectPage(page, url);
      } catch (err) {
        result = {
          status: 'uncertain',
          reason: `check failed: ${String(err.message).split('\n')[0]}`,
          httpStatus: 0,
          finalUrl: url,
        };
      }
      const entry = recordLiveness(url, result);
      results.push({ url, ...entry });
      ctx.log(result.status === 'expired' ? 'warn' : 'info', `${result.status}: ${url}`, {
        reason: result.reason,
        httpStatus: result.httpStatus,
      });
      ctx.progress(index + 1, unique.length, `Checked ${index + 1} of ${unique.length}`);
    }
  } finally {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  const counts = results.reduce(
    (acc, item) => ({ ...acc, [item.status]: (acc[item.status] || 0) + 1 }),
    { active: 0, expired: 0, uncertain: 0 },
  );
  return {
    checked: results.length,
    ...counts,
    cancelled: Boolean(ctx.cancelled),
    results,
  };
}
