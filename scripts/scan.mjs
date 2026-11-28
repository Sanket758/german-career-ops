#!/usr/bin/env node

/**
 * scan.mjs — career-page scanner.
 *
 * Visits every tracked company's career page, extracts the roles it lists,
 * keeps the ones that match the configured role filter and the posting-date
 * window, and writes:
 *
 *   data/daily-scans/<date>.md    per-company digest (the daily report)
 *   data/daily-scans/<date>.tsv   machine-readable rows
 *   data/pipeline.md              new roles appended to the evaluation inbox
 *   data/scan-history.tsv         every URL we have already seen
 *
 * Three ways of reading a board, cheapest first:
 *   1. ATS API  — greenhouse, ashby, lever, personio, recruitee,
 *                 smartrecruiters, bamboohr, workday, join.com, softgarden
 *   2. plain HTML fetch + anchor extraction
 *   3. Playwright render, for boards that need JavaScript
 *
 * Zero Claude API tokens — pure HTTP + JSON.
 *
 * Usage:
 *   node scan.mjs                     # scan everything
 *   node scan.mjs --dry-run           # preview, write nothing
 *   node scan.mjs --company Cohere    # one company
 *   node scan.mjs --days 3            # posting-date window (default 7)
 *   node scan.mjs --date 2026-10-20   # output file name
 *   node scan.mjs --no-browser        # never launch Playwright
 *   node scan.mjs --source startupmap # discovery source only, skip tracked
 *   node scan.mjs --no-startupmap     # tracked career pages only
 *   node scan.mjs --refresh           # ignore the startupmap cache
 */

import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';

import { detectProvider, fetchFromProvider } from './lib/ats-providers.mjs';
import { buildTitleFilter, buildDateWindow, buildLocationFilter, buildTitleLocationFilter } from './lib/role-filter.mjs';
import { planScan } from './lib/scan-plan.mjs';
import { buildDigest, buildDigestTsv } from './lib/digest.mjs';
import { fetchStartupmapJobs, boardRoot, STARTUPMAP_URL } from './lib/startupmap.mjs';
import { extractJobsFromHtml, extractJobsWithBrowser, createBrowserSession } from './lib/html-jobs.mjs';

export { planScan };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORTALS_PATH = join(ROOT, 'portals.yml');
const SCAN_HISTORY_PATH = join(ROOT, 'data', 'scan-history.tsv');
const PIPELINE_PATH = join(ROOT, 'data', 'pipeline.md');
const APPLICATIONS_PATH = join(ROOT, 'data', 'applications.md');
const DAILY_DIR = join(ROOT, 'data', 'daily-scans');

const CONCURRENCY = 10;
const FETCH_TIMEOUT_MS = 20_000;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

// ── network ─────────────────────────────────────────────────────────────
async function fetchText(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,*/*' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// ── dedup sources ───────────────────────────────────────────────────────
function loadSeenUrls() {
  const seen = new Set();

  if (existsSync(SCAN_HISTORY_PATH)) {
    const lines = readFileSync(SCAN_HISTORY_PATH, 'utf-8').split('\n');
    for (const line of lines.slice(1)) {
      const url = line.split('\t')[0];
      if (url) seen.add(url);
    }
  }

  if (existsSync(PIPELINE_PATH)) {
    const text = readFileSync(PIPELINE_PATH, 'utf-8');
    for (const match of text.matchAll(/- \[[ x]\] (https?:\/\/\S+)/g)) {
      seen.add(match[1]);
    }
  }

  if (existsSync(APPLICATIONS_PATH)) {
    const text = readFileSync(APPLICATIONS_PATH, 'utf-8');
    for (const match of text.matchAll(/https?:\/\/[^\s|)]+/g)) {
      seen.add(match[0]);
    }
  }

  return seen;
}

function loadSeenCompanyRoles() {
  const seen = new Set();
  if (existsSync(APPLICATIONS_PATH)) {
    const text = readFileSync(APPLICATIONS_PATH, 'utf-8');
    for (const line of text.split('\n')) {
      const match = line.match(/\|[^|]+\|[^|]+\|\s*([^|]+)\s*\|\s*([^|]+)\s*\|/);
      if (!match) continue;
      const company = match[1].trim().toLowerCase();
      const role = match[2].trim().toLowerCase();
      if (!company || !role || company === 'company' || /^-+$/.test(company)) continue;
      const baseKey = `${company}::${role}`;
      seen.add(baseKey);
      // Keep distinct LinkedIn jobIds distinct, mirroring dedup-tracker.mjs.
      const id = line.match(/\bjobId=(\d+)\b/i)?.[1];
      if (id) seen.add(`${baseKey}::jobId=${id}`);
    }
  }
  return seen;
}

// ── writers ─────────────────────────────────────────────────────────────
// Minimal inbox used to seed data/pipeline.md when it is missing. Without
// this, accepted offers were written to digests/history but silently never
// reached the evaluation inbox.
const PIPELINE_TEMPLATE = [
  '# Pipeline — Pending Offers',
  '',
  '## Pendientes',
  '',
  '',
  '## Procesadas',
  '',
  '',
].join('\n');

function appendToPipeline(offers) {
  if (offers.length === 0) return;
  if (!existsSync(PIPELINE_PATH)) {
    mkdirSync(dirname(PIPELINE_PATH), { recursive: true });
    writeFileSync(PIPELINE_PATH, PIPELINE_TEMPLATE, 'utf-8');
    console.log(`Created missing inbox: ${PIPELINE_PATH}`);
  }

  let text = readFileSync(PIPELINE_PATH, 'utf-8');
  const marker = '## Pendientes';
  const block = offers.map(o =>
    `- [ ] ${o.url} | ${o.company} | ${o.title}`
  ).join('\n') + '\n';

  const idx = text.indexOf(marker);
  if (idx === -1) {
    const procIdx = text.indexOf('## Procesadas');
    const insertAt = procIdx === -1 ? text.length : procIdx;
    text = text.slice(0, insertAt) + `\n${marker}\n\n` + block + '\n' + text.slice(insertAt);
  } else {
    const afterMarker = idx + marker.length;
    const nextSection = text.indexOf('\n## ', afterMarker);
    const insertAt = nextSection === -1 ? text.length : nextSection;
    text = text.slice(0, insertAt) + '\n' + block + text.slice(insertAt);
  }

  writeFileSync(PIPELINE_PATH, text, 'utf-8');
}

function appendToScanHistory(rows, date) {
  if (!rows.length) return;
  if (!existsSync(SCAN_HISTORY_PATH)) {
    writeFileSync(SCAN_HISTORY_PATH, 'url\tfirst_seen\tportal\ttitle\tcompany\tstatus\n', 'utf-8');
  }
  const lines = rows.map(o =>
    `${o.url}\t${date}\t${o.source}\t${String(o.title).replace(/\t/g, ' ')}\t${String(o.company).replace(/\t/g, ' ')}\t${o.status}`
  ).join('\n') + '\n';
  appendFileSync(SCAN_HISTORY_PATH, lines, 'utf-8');
}

// ── per-company collection ──────────────────────────────────────────────
function providerFor(company) {
  // An explicit api: in portals.yml wins over detection.
  if (company.api && /greenhouse/i.test(company.api)) {
    const m = company.api.match(/boards\/([^/]+)\/jobs/);
    if (m) {
      return {
        type: 'greenhouse',
        url: `https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs`,
        slug: m[1],
        host: 'boards-api.greenhouse.io',
      };
    }
  }
  return detectProvider(company.careers_url);
}

async function collectCompanyJobs(company, browserSession) {
  const url = company.careers_url;
  if (!url) {
    return { jobs: [], status: 'skipped', error: 'no careers_url', method: 'none' };
  }

  // Shared fallback for a provider that failed (network error or schema
  // change): fall through to the page itself instead of looking like an empty board.
  async function fallbackFromPage(note) {
    const html = await tryHtml(url, company.name);
    if (html.jobs.length) return { ...html, status: 'ok', method: 'html', note, error: '' };
    const browser = browserSession
      ? await tryBrowser(url, company.name, browserSession)
      : { jobs: [] };
    if (browser.jobs.length) return { ...browser, status: 'ok', method: 'browser', note, error: '' };
    return { jobs: [], status: 'error', error: note || 'provider fallback found nothing', method: 'none' };
  }

  const provider = providerFor(company);
  if (provider) {
    try {
      const parseErrors = [];
      const jobs = await fetchFromProvider(provider, company.name, (m) => parseErrors.push(m));
      if (parseErrors.length) {
        // A parse failure is NOT an authoritative empty board. Surface it and
        // use the same page fallback as a network failure.
        const note = parseErrors.join('; ');
        console.error(`⚠️ ${company.name}: ${note}`);
        return await fallbackFromPage(note);
      }
      // A provider that answered and parsed is authoritative: 0 jobs means
      // the board is empty, not that we should go looking elsewhere.
      return { jobs, status: 'ok', method: provider.type, error: '' };
    } catch (err) {
      // Board moved or blocked — fall through to the page itself.
      return await fallbackFromPage(err.message || String(err));
    }
  }

  const html = await tryHtml(url, company.name);
  if (html.jobs.length) return { ...html, status: 'ok', method: 'html', error: '' };

  if (browserSession) {
    const browser = await tryBrowser(url, company.name, browserSession);
    if (browser.jobs.length) return { ...browser, status: 'ok', method: 'browser', error: '' };
    if (browser.error) return { jobs: [], status: 'error', error: browser.error, method: 'none' };
  }

  return { jobs: [], status: 'no_roles', error: '', method: 'none' };
}

async function tryHtml(url, companyName) {
  try {
    const html = await fetchText(url);
    const jobs = extractJobsFromHtml(html, companyName, url);
    return { jobs, error: '' };
  } catch (err) {
    return { jobs: [], error: err.message || String(err) };
  }
}

/**
 * HTML-only collection for companies without an ATS provider. Pure HTTP, so it
 * can run in a bounded pool; Playwright fallback stays serial in main().
 * A per-host chain keeps the pool from hammering one careers domain.
 */
export async function collectPageHtml(targets, { poolSize = 6, fetcher = tryHtml } = {}) {
  const out = new Array(targets.length);
  let next = 0;
  const hostQueues = new Map();

  await Promise.all(
    Array.from({ length: Math.min(poolSize, targets.length) }, async () => {
      while (true) {
        const idx = next++;
        if (idx >= targets.length) return;
        const company = targets[idx];
        const url = company.careers_url;
        if (!url) {
          out[idx] = { jobs: [], status: 'skipped', error: 'no careers_url', method: 'none' };
          continue;
        }
        let host = url;
        try { host = new URL(url).host; } catch { /* non-URL careers value */ }
        const previous = hostQueues.get(host) || Promise.resolve();
        const pending = previous.then(() => fetcher(url, company.name));
        hostQueues.set(host, pending.catch(() => {}));
        const html = await pending;
        out[idx] = html.jobs.length
          ? { ...html, status: 'ok', method: 'html', error: '' }
          : { jobs: [], status: 'no_roles', error: '', method: 'none' };
      }
    }),
  );
  return out;
}

async function tryBrowser(url, companyName, session) {
  try {
    const jobs = await extractJobsWithBrowser(url, companyName, session);
    return { jobs, error: '' };
  } catch (err) {
    return { jobs: [], error: err.message || String(err) };
  }
}

// ── main ────────────────────────────────────────────────────────────────
export async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const noBrowser = args.includes('--no-browser');
  const companyFlag = args.indexOf('--company');
  const filterCompany = companyFlag !== -1 ? args[companyFlag + 1]?.toLowerCase() : null;
  const daysFlag = args.indexOf('--days');
  const days = daysFlag !== -1 ? Number(args[daysFlag + 1]) : 7;
  const dateFlag = args.indexOf('--date');
  const date = dateFlag !== -1 ? args[dateFlag + 1] : new Date().toISOString().slice(0, 10);

  if (!existsSync(PORTALS_PATH)) {
    console.error('Error: portals.yml not found.');
    process.exit(1);
  }

  const config = yaml.load(readFileSync(PORTALS_PATH, 'utf-8'));
  const allCompanies = (config.tracked_companies || []).filter(c => c && c.name);
  const titleFilter = buildTitleFilter(config.title_filter);
  const locationFilter = buildLocationFilter(config.location_filter);
  const titleLocationFilter = buildTitleLocationFilter(config.location_filter);
  const dateWindow = buildDateWindow(days, new Date(`${date}T12:00:00Z`));

  // ── discovery sources ───────────────────────────────────────────────
  // startupmap.one aggregates the same ATS boards at startup scale. It is a
  // discovery source, not a tracked company: its rows go through the same
  // planScan/digest/pipeline path as a career page.
  const smConfig = config.startupmap_source || {};
  const sourceFlag = args.indexOf('--source');
  const onlySource = sourceFlag !== -1 ? String(args[sourceFlag + 1] || '').toLowerCase() : null;
  const startupmapEnabled =
    smConfig.enabled !== false &&
    !args.includes('--no-startupmap') &&
    !filterCompany &&
    onlySource !== 'tracked';
  const skipTracked = onlySource === 'startupmap';

  let targets = allCompanies
    .filter(c => c.enabled !== false)
    .filter(c => !filterCompany || c.name.toLowerCase().includes(filterCompany));
  if (skipTracked) targets = [];

  console.log(`Scanning ${targets.length} companies (${allCompanies.length - targets.length} disabled/skipped)`);
  if (dryRun) console.log('(dry run — no files will be written)\n');

  const seenUrls = loadSeenUrls();
  const seenCompanyRoles = loadSeenCompanyRoles();

  // One browser for the whole run, used only for boards that need JS.
  let browserSession = null;
  if (!noBrowser) {
    try { browserSession = await createBrowserSession(); }
    catch (e) { console.log(`(browser unavailable: ${e.message} — HTML-only scan)`); }
  }

  const results = [];
  const accepted = [];
  const historyRows = [];
  const errors = [];
  let totalFound = 0;

  // API-backed companies go in parallel; the browser render is sequential.
  const apiTargets = [];
  const pageTargets = [];
  for (const c of targets) {
    (providerFor(c) ? apiTargets : pageTargets).push(c);
  }

  const recordCompany = (company, res) => {
    totalFound += res.jobs.length;
    if (res.status === 'error') {
      errors.push({ company: company.name, error: res.error });
    }
    const plan = planScan({
      jobs: res.jobs,
      titleFilter, dateWindow, locationFilter, titleLocationFilter,
      seenUrls, seenCompanyRoles,
    });
    for (const job of plan.accepted) {
      accepted.push(job);
      historyRows.push({ url: job.url, title: job.title, company: job.company, source: res.method, status: 'added' });
    }
    for (const r of plan.rejected) {
      if (r.reason === 'too_old' && r.job.url) {
        historyRows.push({ url: r.job.url, title: r.job.title, company: r.job.company, source: res.method, status: 'skipped_old' });
      }
    }
    results.push({
      name: company.name,
      careers_url: company.careers_url || '',
      status: res.status,
      error: res.error || '',
      newCount: plan.accepted.length,
      method: res.method,
      seen: res.jobs.length,
    });
  };

  const processCompany = async (company) => {
    recordCompany(company, await collectCompanyJobs(company, browserSession));
  };

  // Parallel pass: companies with an API provider.
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, apiTargets.length) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= apiTargets.length) return;
      await processCompany(apiTargets[idx]);
    }
  }));

  // HTML pass: pure HTTP runs in a bounded pool. Only the browser fallback
  // stays serial, because the repo rule is one Playwright session at a time.
  const htmlResults = await collectPageHtml(pageTargets, { poolSize: 6 });
  for (let index = 0; index < pageTargets.length; index += 1) {
    const company = pageTargets[index];
    let res = htmlResults[index];
    if (!res.jobs.length && browserSession) {
      const browser = await tryBrowser(company.careers_url, company.name, browserSession);
      if (browser.jobs.length) {
        res = { ...browser, status: 'ok', method: 'browser', error: '' };
      } else if (browser.error) {
        res = { jobs: [], status: 'error', error: browser.error, method: 'none' };
      }
    }
    recordCompany(company, res);
  }

  // ── startupmap.one (discovery source) ───────────────────────────────
  if (startupmapEnabled) {
    try {
      console.log('Fetching startupmap.one …');
      const { jobs, meta } = await fetchStartupmapJobs({
        cacheDir: join(ROOT, 'data', 'cache', 'startupmap'),
        cacheHours: smConfig.cache_hours ?? 6,
        forceRefresh: args.includes('--refresh'),
        countries: smConfig.countries || ['Germany'],
        requireProvenance: smConfig.require_provenance !== false,
        log: (m) => console.log(m),
      });
      totalFound += jobs.length;
      const plan = planScan({
        jobs,
        titleFilter, dateWindow, locationFilter, titleLocationFilter,
        seenUrls, seenCompanyRoles,
      });
      for (const job of plan.accepted) {
        accepted.push(job);
        historyRows.push({ url: job.url, title: job.title, company: job.company, source: 'startupmap', status: 'added' });
      }
      for (const r of plan.rejected) {
        if (r.reason === 'too_old' && r.job.url) {
          historyRows.push({ url: r.job.url, title: r.job.title, company: r.job.company, source: 'startupmap', status: 'skipped_old' });
        }
      }
      results.push({
        name: 'startupmap.one',
        careers_url: STARTUPMAP_URL,
        status: plan.accepted.length ? 'ok' : 'no_roles',
        error: '',
        newCount: plan.accepted.length,
        method: 'startupmap',
        seen: jobs.length,
      });

      // One row per startup that produced a role, carrying its board root.
      // The digest reads the careers link off these rows, and they are what
      // you copy into tracked_companies to scan a company directly later.
      const perStartup = new Map();
      for (const job of plan.accepted) {
        const entry = perStartup.get(job.company) || { count: 0, url: '', votes: new Map() };
        entry.count++;
        const root = boardRoot(job.url);
        if (root) entry.votes.set(root, (entry.votes.get(root) || 0) + 1);
        perStartup.set(job.company, entry);
      }
      for (const [name, entry] of perStartup) {
        const best = [...entry.votes.entries()].sort((a, b) => b[1] - a[1])[0];
        results.push({
          name,
          careers_url: best ? best[0] : '',
          status: 'ok',
          error: '',
          newCount: entry.count,
          method: 'startupmap',
          seen: 0,
        });
      }
      console.log(
        `  startupmap.one: ${jobs.length} German roles from ${meta.startups} startups ` +
        `(${meta.total} roles indexed) → ${plan.accepted.length} new matches`
      );
    } catch (err) {
      const message = err.message || String(err);
      errors.push({ company: 'startupmap.one', error: message });
      results.push({
        name: 'startupmap.one',
        careers_url: STARTUPMAP_URL,
        status: 'error',
        error: message,
        newCount: 0,
        method: 'startupmap',
        seen: 0,
      });
    }
  }

  if (browserSession) await browserSession.close();

  results.sort((a, b) => a.name.localeCompare(b.name));
  accepted.sort((a, b) => {
    const ad = a.date || '', bd = b.date || '';
    if (ad && bd) return bd.localeCompare(ad);
    if (ad) return -1;
    if (bd) return 1;
    return String(a.company).localeCompare(String(b.company)) || String(a.title).localeCompare(String(b.title));
  });

  // ── write ────────────────────────────────────────────────────────────
  if (!dryRun) {
    mkdirSync(DAILY_DIR, { recursive: true });
    writeFileSync(join(DAILY_DIR, `${date}.md`), buildDigest({ date, companies: results, jobs: accepted, windowDays: days }), 'utf-8');
    writeFileSync(join(DAILY_DIR, `${date}.tsv`), buildDigestTsv({ date, jobs: accepted }), 'utf-8');
    // URL-bearing structured result: downstream must never reconstruct URLs by title.
    writeFileSync(join(DAILY_DIR, `${date}.results.json`), JSON.stringify(accepted, null, 2), 'utf-8');
    appendToPipeline(accepted);
    appendToScanHistory(historyRows, date);
  }

  // ── summary ──────────────────────────────────────────────────────────
  const withRoles = results.filter(r => r.newCount > 0);
  console.log(`\n${'━'.repeat(45)}`);
  console.log(`Portal Scan — ${date}`);
  console.log(`${'━'.repeat(45)}`);
  console.log(`Companies scanned:     ${results.length}`);
  console.log(`Roles seen:            ${totalFound}`);
  console.log(`New matching roles:    ${accepted.length}`);
  console.log(`Companies with roles:  ${withRoles.length}`);
  console.log(`Errors:                ${errors.length}`);

  if (errors.length) {
    console.log(`\nErrors (${errors.length}):`);
    for (const e of errors.slice(0, 20)) console.log(`  ✗ ${e.company}: ${e.error}`);
    if (errors.length > 20) console.log(`  … and ${errors.length - 20} more`);
  }

  if (accepted.length) {
    console.log('\nNew roles:');
    for (const o of accepted.slice(0, 40)) {
      console.log(`  + ${o.company} | ${o.title} | ${o.location || 'N/A'} | ${o.date || 'undated'} | ${o.url}`);
    }
    if (accepted.length > 40) console.log(`  … and ${accepted.length - 40} more`);
  }

  if (dryRun) {
    console.log('\n(dry run — run without --dry-run to save results)');
  } else {
    console.log(`\nDigest:   ${join('data', 'daily-scans', `${date}.md`)}`);
    console.log(`Rows:     ${join('data', 'daily-scans', `${date}.tsv`)}`);
    console.log(`Pipeline: ${PIPELINE_PATH}`);
  }
  console.log('\n→ Run /career-ops pipeline to evaluate new offers.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(err => {
    console.error('Fatal:', err.message);
    process.exit(1);
  });
}
