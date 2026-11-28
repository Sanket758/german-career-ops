#!/usr/bin/env node

/**
 * test-scan-orchestration.mjs — tests for the scan decision logic.
 *
 * planScan() is the pure part of the scanner: given the roles found on a
 * career page and the filters, it decides what is kept and why the rest
 * was dropped. It must be importable without running a scan.
 *
 * Usage:
 *   node scripts/test-scan-orchestration.mjs
 */

import { planScan } from '../scripts/lib/scan-plan.mjs';
import { collectPageHtml } from '../scripts/scan.mjs';

let fail = 0;
function check(ok, label, detail) {
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : '  → ' + (detail ?? '')}`);
}

const NOW = new Date('2026-10-20T12:00:00Z');
const titleFilter = (t) => {
  const lower = t.toLowerCase();
  const has = (k) => (k.length <= 3 ? new RegExp(`(^|[^a-z0-9])${k}([^a-z0-9]|$)`).test(lower) : lower.includes(k));
  return (['ai', 'ml', 'python', 'software engineer', 'developer'].some(has))
    && !['marketing', 'logistics', 'supply chain', 'backend'].some(has);
};
const dateWindow = (days) => (job) => {
  if (!job.date) return { keep: true, reason: 'undated', ageDays: null };
  const ageDays = Math.floor((NOW.getTime() - Date.parse(job.date)) / 86400000);
  if (ageDays > days) return { keep: false, reason: 'too_old', ageDays };
  return { keep: true, reason: 'in_window', ageDays };
};
const locationFilter = (loc) => !loc || !/\b(US|UK)\b/.test(loc);
const titleLocationFilter = (t) => !/\b(United States|India|Spain|France)\b/i.test(t);

// Each case gets its OWN filters and seen-sets. planScan mutates the seen
// sets as it accepts rows, so a shared set would leak state between cases.
const mkBase = () => ({
  titleFilter,
  dateWindow: dateWindow(7),
  locationFilter,
  titleLocationFilter,
  seenUrls: new Set(),
  seenCompanyRoles: new Set(),
});

const job = (over = {}) => ({
  title: 'Senior ML Engineer', url: 'https://x/jobs/1', company: 'X',
  location: 'Berlin', date: '2026-10-19', provider: 'greenhouse', ...over,
});

// 1. in-window, on-target → accepted
{
  const r = planScan({ ...mkBase(), jobs: [job()] });
  check(r.accepted.length === 1, 'in-window on-target role is accepted', `got ${r.accepted.length}`);
  check(r.rejected.length === 0, 'nothing rejected', `got ${r.rejected.length}`);
}

// 2. too old
{
  const r = planScan({ ...mkBase(), jobs: [job({ date: '2026-09-01' })] });
  check(r.accepted.length === 0, 'role outside the window is rejected');
  check(r.rejected[0]?.reason === 'too_old', 'rejection reason is too_old', r.rejected[0]?.reason);
}

// 3. undated is kept
{
  const r = planScan({ ...mkBase(), jobs: [job({ date: null })] });
  check(r.accepted.length === 1, 'undated role is accepted');
  check(r.accepted[0]?.dateReason === 'undated', 'accepted role records dateReason=undated', r.accepted[0]?.dateReason);
}

// 4. title negative
{
  const r = planScan({ ...mkBase(), jobs: [job({ title: 'Logistics Software Developer' })] });
  check(r.accepted.length === 0, 'logistics role is rejected');
  check(r.rejected[0]?.reason === 'title', 'rejection reason is title', r.rejected[0]?.reason);
}

// 5. marketing role
{
  const r = planScan({ ...mkBase(), jobs: [job({ title: 'Marketing Automation Engineer' })] });
  check(r.accepted.length === 0, 'marketing role is rejected');
  check(r.rejected[0]?.reason === 'title', 'rejection reason is title', r.rejected[0]?.reason);
}

// 6. location rejected
{
  const r = planScan({ ...mkBase(), jobs: [job({ location: 'Remote, US' })] });
  check(r.accepted.length === 0, 'role outside the location filter is rejected');
  check(r.rejected[0]?.reason === 'location', 'rejection reason is location', r.rejected[0]?.reason);
}

// 7. already seen
{
  const r = planScan({ ...mkBase(), jobs: [job()], seenUrls: new Set(['https://x/jobs/1']) });
  check(r.accepted.length === 0, 'already-seen URL is rejected');
  check(r.rejected[0]?.reason === 'dup', 'rejection reason is dup', r.rejected[0]?.reason);
}

// 7b. a US role whose board leaves the location field empty
{
  const r = planScan({ ...mkBase(), jobs: [job({ location: '', title: 'Senior ML Engineer San Francisco, United States' })] });
  check(r.accepted.length === 0, 'US role with an empty location field is rejected');
  check(r.rejected[0]?.reason === 'location', 'rejection reason is location', r.rejected[0]?.reason);
}

// 8. same company+role already evaluated
{
  const r = planScan({ ...mkBase(), jobs: [job({ url: 'https://x/jobs/99' })], seenCompanyRoles: new Set(['x::senior ml engineer']) });
  check(r.accepted.length === 0, 'already-evaluated company+role is rejected');
  check(r.rejected[0]?.reason === 'dup', 'rejection reason is dup', r.rejected[0]?.reason);
}

// 9. duplicate URL inside the same batch → one accepted
{
  const r = planScan({ ...mkBase(), jobs: [job(), job()] });
  check(r.accepted.length === 1, 'duplicate URL inside one batch collapses to one', `got ${r.accepted.length}`);
  check(r.rejected.length === 1, 'the second copy is rejected', `got ${r.rejected.length}`);
}

// 10. ordering: dated newest-first, undated last
{
  const r = planScan({
    ...mkBase(),
    jobs: [
      job({ url: 'https://x/jobs/1', title: 'Old ML Engineer', date: '2026-10-14' }),
      job({ url: 'https://x/jobs/2', title: 'Undated ML Engineer', date: null }),
      job({ url: 'https://x/jobs/3', title: 'New ML Engineer', date: '2026-10-19' }),
      job({ url: 'https://x/jobs/4', title: 'Mid ML Engineer', date: '2026-10-17' }),
    ],
  });
  const titles = r.accepted.map(j => j.title);
  check(JSON.stringify(titles) === JSON.stringify(['New ML Engineer', 'Mid ML Engineer', 'Old ML Engineer', 'Undated ML Engineer']),
    'accepted roles are ordered newest-first with undated last', JSON.stringify(titles));
}

// 11. accepted role carries its date reason
{
  const r = planScan({ ...mkBase(), jobs: [job()] });
  check(r.accepted[0]?.dateReason === 'in_window', 'in-window role records dateReason=in_window', r.accepted[0]?.dateReason);
}

// 12. an empty batch is fine
{
  const r = planScan({ ...mkBase(), jobs: [] });
  check(r.accepted.length === 0 && r.rejected.length === 0, 'empty batch yields nothing');
}

// 13. a job with no title is rejected
{
  const r = planScan({ ...mkBase(), jobs: [job({ title: '' })] });
  check(r.accepted.length === 0, 'role with an empty title is rejected');
  check(r.rejected[0]?.reason === 'title', 'rejection reason is title', r.rejected[0]?.reason);
}

// 14. URL contract — no URL, no pipeline entry
{
  const missing = planScan({ ...mkBase(), jobs: [job({ url: '' })] });
  check(missing.accepted.length === 0, 'role without a URL is rejected');
  check(missing.rejected[0]?.reason === 'url', 'rejection reason is url', missing.rejected[0]?.reason);
  const invalid = planScan({ ...mkBase(), jobs: [job({ url: 'not-a-url' })] });
  check(invalid.accepted.length === 0, 'role with a non-http URL is rejected');
}

// 15. distinct LinkedIn postings with the same title are not deduped away
{
  const r = planScan({
    ...mkBase(),
    jobs: [
      job({ title: 'AI Engineer', company: 'Acme', url: 'https://www.linkedin.com/jobs/view/1111111111', date: null }),
      job({ title: 'AI Engineer', company: 'Acme', url: 'https://www.linkedin.com/jobs/view/2222222222', date: null }),
    ],
  });
  check(r.accepted.length === 2, 'distinct LinkedIn jobIds with one title are both accepted', `got ${r.accepted.length}`);
}

// 16. an already-known LinkedIn jobId is still rejected
{
  const r = planScan({
    ...mkBase(),
    seenCompanyRoles: new Set(['acme::ai engineer::jobId=1111111111']),
    jobs: [job({ title: 'AI Engineer', company: 'Acme', url: 'https://www.linkedin.com/jobs/view/1111111111', date: null })],
  });
  check(r.accepted.length === 0 && r.rejected[0]?.reason === 'dup',
    'already-seen LinkedIn jobId is rejected as dup',
    `accepted=${r.accepted.length} reason=${r.rejected[0]?.reason}`);
}

// 17. HTML collection is pooled and never hammers the same host twice
{
  let active = 0;
  let maxActive = 0;
  let hostOverlap = false;
  const hosts = new Set();
  const fetcher = async (url, name) => {
    const host = new URL(url).host;
    if (hosts.has(host)) hostOverlap = true;
    hosts.add(host);
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
    hosts.delete(host);
    return { jobs: [{ title: `${name} Engineer`, url: `${url}/job/1` }], error: '' };
  };
  const targets = Array.from({ length: 12 }, (_, index) => ({
    name: `Co${index}`,
    careers_url: `https://host${index % 3}.example.com/careers`,
  }));
  const results = await collectPageHtml(targets, { poolSize: 6, fetcher });
  check(maxActive <= 6, 'HTML fetch never exceeds the pool size', `max=${maxActive}`);
  check(!hostOverlap, 'a host is never fetched twice in parallel');
  check(
    results.length === 12 && results.every((row) => row.method === 'html' && row.jobs.length === 1),
    'results keep input order and carry the fetched jobs',
    `rows=${results.length}`,
  );
}

console.log(fail === 0 ? '\nAll cases pass' : `\n${fail} FAILURES`);
process.exit(fail === 0 ? 0 : 1);
