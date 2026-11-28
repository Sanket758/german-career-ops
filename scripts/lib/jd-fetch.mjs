/**
 * jd-fetch.mjs — pull a full job description for one scan result.
 *
 * Scan rows carry a posting URL but no description: the aggregator indexes
 * titles and links only. Scoring needs the body, so this module resolves the
 * description from the cheapest reliable source available:
 *
 *   1. the ATS API for the provider (clean HTML, no page chrome),
 *   2. the page's schema.org JobPosting JSON-LD,
 *   3. the page's <main>/<article> text,
 *   4. the whole page as a last resort.
 *
 * The longest candidate wins. Nothing here is provider-specific beyond the
 * three APIs that actually carry a body without JS: greenhouse, ashby and
 * workable. Everything else (personio, join, recruitee, bespoke careers
 * pages) is covered by the JSON-LD / main-text path.
 */

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

/** A description shorter than this is page chrome or an application form. */
export const MIN_USEFUL_CHARS = 800;

const ENTITIES = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'",
  '&nbsp;': ' ', '&mdash;': '—', '&ndash;': '–', '&hellip;': '…',
  '&uuml;': 'ü', '&ouml;': 'ö', '&auml;': 'ä', '&szlig;': 'ß',
};

/** HTML → readable markdown-ish text. Block tags become newlines, lists "- ". */
export function htmlToText(html) {
  if (!html) return '';
  let s = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');
  s = s.replace(/<\/(p|div|section|article|tr|table|ul|ol|h[1-6]|li|blockquote)>/gi, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '- ');
  s = s.replace(/<h([1-6])[^>]*>/gi, '\n## ');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&(amp|lt|gt|quot|apos|nbsp|mdash|ndash|hellip|uuml|ouml|auml|szlig);/g, (m) => ENTITIES[m] || m);
  s = s.replace(/&#(\d+);/g, (_, d) => {
    try { return String.fromCodePoint(parseInt(d, 10)); } catch { return ''; }
  });
  s = s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

/** schema.org JobPosting.description from the page, when the board ships it. */
export function extractJsonLdJd(html) {
  const blocks = [...String(html).matchAll(
    /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi,
  )].map((m) => m[1]);
  let best = '';
  for (const raw of blocks) {
    let parsed;
    try { parsed = JSON.parse(raw.trim()); } catch { continue; }
    const nodes = Array.isArray(parsed) ? parsed : (parsed['@graph'] || [parsed]);
    for (const node of nodes) {
      if (!node || !String(node['@type'] || '').includes('JobPosting')) continue;
      const text = htmlToText(String(node.description || ''));
      if (text.length > best.length) best = text;
    }
  }
  return best;
}

/** The page's own content area: <main>, else <article>, else the body. */
export function extractPageText(html) {
  const doc = String(html);
  const main = doc.match(/<main[\s\S]*?<\/main>/i) || doc.match(/<article[\s\S]*?<\/article>/i);
  return htmlToText(main ? main[0] : doc);
}

const seg = (url) => (url.pathname || '').split('/').filter(Boolean);

/**
 * Some APIs (greenhouse's `content`) return the description as ESCAPED html,
 * so a plain htmlToText would decode `&lt;p&gt;` into a literal `<p>` and
 * leave the tags in the saved markdown. Decode once, then strip.
 */
function unescapeHtml(html) {
  const s = String(html || '');
  if (!/&lt;|&gt;|&quot;|&#\d+;/.test(s)) return s;
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, d) => {
      try { return String.fromCodePoint(parseInt(d, 10)); } catch { return ''; }
    });
}

async function getJson(url, timeoutMs) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * Provider API description. Returns '' when the provider has no body-only
 * endpoint or the posting is not in the board payload.
 */
export async function fetchProviderJd(postingUrl, timeoutMs = 25000) {
  let u;
  try { u = new URL(String(postingUrl)); } catch { return ''; }
  const host = u.hostname.replace(/^www\./, '');
  const parts = seg(u);

  // greenhouse — /{board}/jobs/{jobId}
  if (/^(?:job-boards(?:\.eu)?|boards)\.greenhouse\.io$/.test(host)) {
    const board = parts[0];
    const jobIdx = parts.indexOf('jobs');
    const jobId = jobIdx !== -1 ? parts[jobIdx + 1] : parts[1];
    if (!board || !jobId || !/^\d+$/.test(jobId)) return '';
    const j = await getJson(`https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${jobId}`, timeoutMs);
    return htmlToText(unescapeHtml(j.content));
  }

  // ashby — /{board}/{jobId}; the board payload carries every description.
  if (host === 'jobs.ashbyhq.com') {
    const board = parts[0];
    const jobId = parts[1];
    if (!board) return '';
    const j = await getJson(
      `https://api.ashbyhq.com/posting-api/job-board/${board}?includeCompensation=true`, timeoutMs,
    );
    const jobs = Array.isArray(j.jobs) ? j.jobs : [];
    const hit = jobId
      ? jobs.find((x) => x.id === jobId || String(x.jobUrl || '').includes(jobId))
      : null;
    return htmlToText(String((hit && (hit.descriptionHtml || hit.descriptionPlain)) || ''));
  }

  // workable — /{board}/j/{shortcode}
  if (host === 'apply.workable.com') {
    const board = parts[0];
    if (!board) return '';
    const j = await getJson(
      `https://apply.workable.com/api/v1/widget/accounts/${board}?details=true`, timeoutMs,
    );
    const jobs = Array.isArray(j.jobs) ? j.jobs : [];
    const hit = jobs.find((x) => x.shortcode && String(postingUrl).includes(x.shortcode));
    return htmlToText(String((hit && hit.description) || ''));
  }

  return '';
}

/**
 * Choose among candidate extractions.
 *
 * Longest-wins is wrong here. A provider body is the description field by
 * definition, while page text also carries "Back to jobs", the repeated
 * title and an Apply button — so the page is routinely longer AND dirtier.
 * Many postings are also genuinely sparse (empty heading sections), which
 * makes any "within N% of the longest" rule pick the chrome.
 *
 * So: trust a description-field extraction once it clears the useful
 * minimum, then JSON-LD, and only then fall back to the longest page text.
 */
function pickBest(candidates) {
  const usable = candidates.filter((c) => c.text && c.text.length > 0);
  if (!usable.length) return null;
  for (const method of ['provider-api', 'jsonld']) {
    const hit = usable
      .filter((c) => c.method === method && c.text.length >= MIN_USEFUL_CHARS)
      .sort((a, b) => b.text.length - a.text.length)[0];
    if (hit) return hit;
  }
  return usable.sort((a, b) => b.text.length - a.text.length)[0];
}

/**
 * Resolve one scan row to its description text.
 * Never throws: a failed fetch comes back as { text: '', error }.
 */
export async function fetchJd(postingUrl, { timeoutMs = 25000 } = {}) {
  if (!/^https?:/i.test(String(postingUrl))) {
    return { text: '', chars: 0, method: 'none', weak: true, error: 'invalid url' };
  }

  const candidates = [];
  let providerError = '';
  try {
    const api = await fetchProviderJd(postingUrl, timeoutMs);
    if (api) candidates.push({ text: api, method: 'provider-api' });
  } catch (e) {
    providerError = e.message || String(e);
  }

  let html = '';
  try {
    const res = await fetch(postingUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    html = await res.text();
  } catch (e) {
    const error = providerError ? `${e.message} (provider: ${providerError})` : (e.message || String(e));
    const best = pickBest(candidates);
    if (best && best.text.length >= MIN_USEFUL_CHARS) {
      return { text: best.text, chars: best.text.length, method: best.method, weak: false, error };
    }
    return { text: '', chars: 0, method: 'none', weak: true, error };
  }

  const jsonld = extractJsonLdJd(html);
  if (jsonld) candidates.push({ text: jsonld, method: 'jsonld' });
  const page = extractPageText(html);
  if (page) candidates.push({ text: page, method: 'page' });

  const best = pickBest(candidates);
  if (!best) return { text: '', chars: 0, method: 'none', weak: true, error: 'no text found' };
  return {
    text: best.text,
    chars: best.text.length,
    method: best.method,
    weak: best.text.length < MIN_USEFUL_CHARS,
    error: providerError,
  };
}
