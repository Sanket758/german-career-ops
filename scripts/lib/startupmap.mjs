/**
 * startupmap.mjs — startupmap.one as a discovery source.
 *
 * startupmap.one does not crawl career pages itself in any proprietary way:
 * its job rows carry a `scrape_method` field that names the real source, e.g.
 * `ats:ashby`, `ats:greenhouse`, `ats:personio`, `ats:recruitee`, `httpx`,
 * `playwright`. In other words it is an aggregator over the SAME ATS boards
 * `ats-providers.mjs` already reads, at startup scale (4k+ companies).
 *
 * Their public API is unauthenticated, so this module turns it into the job
 * shape the scanner already understands:
 *   { title, url, company, location, date, provider }
 *
 * The apply_url is the posting URL from the source payload. It is never
 * reconstructed from a title — that produced false links in the 2026-11-26 run.
 *
 * Payloads are large (~11 MB jobs, ~3 MB startups), so they are cached in
 * data/cache/startupmap/ and re-fetched only when the cache is stale.
 */

const JOBS_URL = 'https://startupmap.one/api/jobs';
const STARTUPS_URL = 'https://startupmap.one/api/startups';
export const STARTUPMAP_URL = 'https://startupmap.one/map/berlin';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const FETCH_TIMEOUT_MS = 60_000;

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`${url} did not return JSON (got ${text.slice(0, 80)}…)`);
    }
  } finally {
    clearTimeout(timer);
  }
}

function cacheAgeHours(file, statSync) {
  try {
    const ageMs = Date.now() - statSync(file).mtimeMs;
    return ageMs / 3_600_000;
  } catch {
    return Infinity;
  }
}

/**
 * Fetch both payloads, using the on-disk cache when it is fresh.
 *
 * @param {{cacheDir:string, cacheHours?:number, forceRefresh?:boolean, log?:Function}} opts
 */
export async function loadPayloads(opts) {
  const { cacheDir, cacheHours = 6, forceRefresh = false, log = () => {} } = opts;
  const { existsSync, readFileSync, writeFileSync, mkdirSync, statSync } = await import('fs');
  const { join } = await import('path');

  mkdirSync(cacheDir, { recursive: true });

  async function loadOne(name, url) {
    const file = join(cacheDir, `${name}.json`);
    const fresh = !forceRefresh && existsSync(file) && cacheAgeHours(file, statSync) < cacheHours;
    if (fresh) {
      log(`  (startupmap ${name}: cached ${Math.round(cacheAgeHours(file, statSync) * 10) / 10}h old)`);
      return JSON.parse(readFileSync(file, 'utf-8'));
    }
    const data = await fetchJson(url);
    writeFileSync(file, JSON.stringify(data), 'utf-8');
    return data;
  }

  // The startup index only supplies display names and stage; the source still
  // works without it, so a failure there must not kill the scan.
  const jobs = await loadOne('jobs', JOBS_URL);
  let startups = [];
  try {
    startups = await loadOne('startups', STARTUPS_URL);
  } catch (err) {
    log(`  (startupmap startups index unavailable: ${err.message} — falling back to startup_id)`);
  }
  return { jobs, startups };
}

/**
 * Board root for a posting URL, in the exact shape `detectProvider` reads.
 *
 * A posting URL names the company's ATS; the board root is the careers page
 * the scanner can re-scan directly. Returns null for boards we cannot reduce
 * to a stable root (a per-application form, a bespoke site).
 */
export function boardRoot(url) {
  try {
    const u = new URL(String(url));
    const host = u.hostname.replace(/^www\./, '');
    const seg = u.pathname.split('/').filter(Boolean);
    if (!seg.length) return null;

    if (host === 'jobs.ashbyhq.com') return `https://jobs.ashbyhq.com/${seg[0]}`;
    if (/^(?:job-boards(?:\.eu)?|boards)\.greenhouse\.io$/.test(host)) return `https://${host}/${seg[0]}`;
    if (host === 'jobs.lever.co' || host === 'jobs.eu.lever.co') return `https://${host}/${seg[0]}`;

    const personio = host.match(/^(.+)\.jobs\.personio\.(de|com)$/);
    if (personio) return `https://${personio[1]}.jobs.personio.${personio[2]}`;

    const recruitee = host.match(/^(.+)\.recruitee\.com$/);
    if (recruitee) return `https://${recruitee[1]}.recruitee.com`;

    if (host === 'join.com' && seg[0] === 'companies' && seg[1]) return `https://join.com/companies/${seg[1]}`;
    if (host === 'apply.workable.com') return `https://apply.workable.com/${seg[0]}`;
    if (/smartrecruiters\.com$/.test(host)) return `https://jobs.smartrecruiters.com/${seg[0]}`;
    if (/myworkdayjobs\.com$/.test(host)) return `https://${host}/${seg[0]}`;
    if (host === 'app.dover.com') return null;

    return null;
  } catch {
    return null;
  }
}

function normLocation(job) {
  const country = job.job_country || (job.job_countries || [])[0] || '';
  const display = job.location_display || job.location_match || '';
  const parts = [];
  if (display && display.toLowerCase() !== country.toLowerCase()) parts.push(display);
  if (country) parts.push(country);
  return parts.join(', ');
}

/**
 * Turn the raw payload into scanner-shaped jobs.
 *
 * `countries` filters on the source's own job_country, so the Germany-only
 * gate is applied before the title filter and nothing else leaks through.
 *
 * @returns {Array<{title,url,company,location,date,provider,source,notes}>}
 */
export function normalizeJobs(
  payloads,
  { countries = ['Germany'], includeRemote = true, requireProvenance = true } = {}
) {
  const { jobs = [], startups = [] } = payloads || {};
  const names = new Map();
  for (const s of startups) {
    if (s && s.startup_id) names.set(s.startup_id, s);
  }

  const wanted = new Set(countries.map((c) => String(c).toLowerCase()));

  // Pass 1 — cheap row-level guards, keep the provenance the source recorded.
  const candidates = [];
  for (const job of jobs) {
    if (!job || job.visible === false) continue;

    const country = job.job_country || (job.job_countries || [])[0] || '';
    if (wanted.size && !wanted.has(String(country).toLowerCase())) continue;
    if (!includeRemote && job.is_remote) continue;

    const url = String(job.apply_url || '').trim();
    if (!/^https?:/i.test(url)) continue;
    if (!String(job.job_title || '').trim()) continue;

    // `scrape_method: null` means the aggregator does not know where the row
    // came from. Those rows are where the careers landing pages leak in
    // (`/about-us`, `/karriere`) with a role title bolted on.
    if (requireProvenance && !job.scrape_method) continue;

    candidates.push({ job, url, country });
  }

  // Pass 2 — one URL answering for several different titles is a landing page
  // or a mis-parse, not a posting. Seen on bavest.co and leverest.net.
  const titlesPerUrl = new Map();
  for (const { job, url } of candidates) {
    const key = String(job.job_title).trim().toLowerCase();
    const set = titlesPerUrl.get(url) || new Set();
    set.add(key);
    titlesPerUrl.set(url, set);
  }

  const out = [];
  const seen = new Set();
  for (const { job, url } of candidates) {
    if (titlesPerUrl.get(url).size > 1) continue;
    if (seen.has(url)) continue;
    seen.add(url);

    const startup = names.get(job.startup_id);
    const company = startup?.name || job.startup_id || 'Unknown';
    const stages = startup?.stage ? String(startup.stage).replace(/_/g, ' ') : '';
    const notes = ['startupmap', job.scrape_method, stages, job.sponsors_visa ? 'visa:yes' : '']
      .filter(Boolean)
      .join(' · ');

    out.push({
      title: job.job_title,
      url,
      company,
      location: normLocation(job),
      date: job.posted_at ? String(job.posted_at).slice(0, 10) : null,
      provider: 'startupmap',
      source: 'startupmap',
      notes,
    });
  }

  return out;
}

/**
 * Convenience wrapper: load (cached) payloads and normalize them.
 * @returns {Promise<{jobs:Array, meta:{total:number, startups:number, fetched:string}}>}
 */
export async function fetchStartupmapJobs(opts = {}) {
  const {
    cacheDir, cacheHours = 6, forceRefresh = false,
    countries = ['Germany'], requireProvenance = true, log,
  } = opts;
  if (!cacheDir) throw new Error('fetchStartupmapJobs: cacheDir is required');
  const payloads = await loadPayloads({ cacheDir, cacheHours, forceRefresh, log });
  const jobs = normalizeJobs(payloads, { countries, requireProvenance });
  return {
    jobs,
    meta: {
      total: (payloads.jobs || []).length,
      startups: (payloads.startups || []).length,
      fetched: new Date().toISOString(),
    },
  };
}
