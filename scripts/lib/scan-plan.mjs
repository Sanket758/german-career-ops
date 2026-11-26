/**
 * scan-plan.mjs — the pure decision step of the scanner.
 *
 * Given the roles found on one career page and the configured filters,
 * decide what is kept and record why everything else was dropped. No I/O,
 * no side effects: the same input always gives the same output.
 *
 * Rejection reasons: 'title' | 'location' | 'too_old' | 'dup' | 'url'
 *
 * URL contract: a job without a valid http(s) posting URL is never accepted.
 * The scanner must carry the source URL end-to-end; downstream never guesses
 * URLs from titles (that produced false links in the 2026-11-26 test run).
 */

export function isValidJobUrl(url) {
  try {
    const value = new URL(String(url || ''));
    return ['http:', 'https:'].includes(value.protocol) && Boolean(value.hostname);
  } catch {
    return false;
  }
}

function titleKey(company, title) {
  return `${String(company || '').trim().toLowerCase()}::${String(title || '').trim().toLowerCase()}`;
}

/**
 * Extract a LinkedIn jobId from a discovered job.
 *
 * Mirrors dedup-tracker.mjs:77-87: two LinkedIn postings with the same title
 * but different jobIds are distinct applications. Accepts the explicit
 * `jobId=<digits>` / `currentJobId=<digits>` params and the canonical
 * `/jobs/view/<digits>` URL form.
 *
 * @param {object} job
 * @returns {string|null}
 */
export function linkedinJobId(job) {
  const url = String(job?.url || '');
  const notes = String(job?.notes || job?.note || '');
  const explicit = `${url} ${notes}`.match(/\b(?:currentJobId|jobId)=(\d+)\b/i);
  if (explicit) return explicit[1];
  const view = url.match(/linkedin\.com\/jobs\/view\/(\d+)/i);
  return view ? view[1] : null;
}

/**
 * @param {{
 *   jobs: Array,
 *   titleFilter: (t: string) => boolean,
 *   dateWindow: (job: object) => { keep: boolean, reason: string, ageDays: number|null },
 *   locationFilter: (loc: string) => boolean,
 *   seenUrls: Set<string>,
 *   seenCompanyRoles: Set<string>,
 * }} input
 * @returns {{ accepted: Array, rejected: Array<{job, reason}> }}
 */
export function planScan(input) {
  const {
    jobs = [],
    titleFilter,
    dateWindow,
    locationFilter,
    titleLocationFilter,
    seenUrls = new Set(),
    seenCompanyRoles = new Set(),
  } = input;

  const accepted = [];
  const rejected = [];

  for (const job of jobs) {
    if (!job || !job.title || !String(job.title).trim()) {
      rejected.push({ job, reason: 'title' });
      continue;
    }

    if (!isValidJobUrl(job.url)) {
      rejected.push({ job, reason: 'url' });
      continue;
    }

    if (!titleFilter(job.title)) {
      rejected.push({ job, reason: 'title' });
      continue;
    }

    if (!locationFilter(job.location)) {
      rejected.push({ job, reason: 'location' });
      continue;
    }

    // Boards that put the location in the title and leave the location
    // field empty would otherwise smuggle a US role past the filter.
    if (titleLocationFilter && !titleLocationFilter(job.title)) {
      rejected.push({ job, reason: 'location' });
      continue;
    }

    const win = dateWindow(job);
    if (!win.keep) {
      rejected.push({ job, reason: win.reason === 'too_old' ? 'too_old' : 'title' });
      continue;
    }

    const url = String(job.url || '');
    const id = linkedinJobId(job);
    const baseKey = titleKey(job.company, job.title);
    // Distinct LinkedIn postings sharing a title must not collapse: key the
    // seen-set by jobId when one is available (mirrors dedup-tracker.mjs).
    const key = id ? `${baseKey}::jobId=${id}` : baseKey;
    if ((url && seenUrls.has(url)) || seenCompanyRoles.has(key)) {
      rejected.push({ job, reason: 'dup' });
      continue;
    }

    // Claim it now so the same URL twice in one batch yields one row.
    if (url) seenUrls.add(url);
    seenCompanyRoles.add(key);
    if (id) seenCompanyRoles.add(baseKey);

    accepted.push({ ...job, dateReason: win.reason, ageDays: win.ageDays });
  }

  // Newest first; undated roles last.
  accepted.sort((a, b) => {
    const ad = a.date || '';
    const bd = b.date || '';
    if (ad && bd) return bd.localeCompare(ad);
    if (ad) return -1;
    if (bd) return 1;
    return String(a.title).localeCompare(String(b.title));
  });

  return { accepted, rejected };
}
