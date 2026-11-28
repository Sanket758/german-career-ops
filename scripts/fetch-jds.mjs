#!/usr/bin/env node
/**
 * fetch-jds.mjs — pull full job descriptions for a scan's results.
 *
 * Scan results hold titles and links, never bodies. This step turns a daily
 * scan into scoring-ready markdown, so evaluation starts from the real JD
 * instead of guessing from a title.
 *
 * Output: data/job-descriptions/<Company>_<Title>_<date>.md with the same
 * YAML frontmatter the JD archive already uses, plus the resolved body.
 *
 * Usage:
 *   node scripts/fetch-jds.mjs                       # today's scan results
 *   node scripts/fetch-jds.mjs --date=2026-11-26
 *   node scripts/fetch-jds.mjs --results=PATH --limit=5 --score
 *   node scripts/fetch-jds.mjs --force               # re-fetch existing files
 *
 * Exit 0 when at least one description was written or already present.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { fetchJd, MIN_USEFUL_CHARS } from './lib/jd-fetch.mjs';
import { scoreJobAgainstProfile } from './lib/jd-scoring.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function usage() {
  console.log('Usage: fetch-jds.mjs [--date=YYYY-MM-DD] [--results=PATH] [--out-dir=DIR] [--limit=N] [--force] [--score] [--json]');
}

const arg = (args, key, fallback = null) => {
  const hit = args.find((a) => a.startsWith(`--${key}=`));
  return hit ? hit.slice(key.length + 3) : fallback;
};

/** Filename-safe, close to the existing <Company>_<Title>_<date>.md convention. */
function slug(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[/\\:*?"<>|\n\r\t]/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 90) || 'untitled';
}

function yamlQuote(value) {
  return `"${String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function uniquePath(dir, base, ext) {
  let path = join(dir, `${base}${ext}`);
  let n = 2;
  while (existsSync(path)) path = join(dir, `${base}-${n++}${ext}`);
  return path;
}

/** List the archive once; the pool calls findExisting for every row. */
export function existingJdFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => name.endsWith('.md')).sort();
}

/** Best-existing JD for a URL, so a re-run does not re-download. */
export function findExisting(names, base) {
  const prefix = `${base}.md`.replace('.md', '');
  const hit = names.find((name) => name.startsWith(prefix) && name.endsWith('.md'));
  return hit || null;
}

async function pool(items, concurrency, worker) {
  const out = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) { usage(); return; }

  const date = arg(args, 'date', new Date().toISOString().slice(0, 10));
  const resultsPath = resolve(
    ROOT,
    arg(args, 'results', join('data', 'daily-scans', `${date}.results.json`)),
  );
  const outDir = resolve(ROOT, arg(args, 'out-dir', join('data', 'job-descriptions')));
  const limit = Number(arg(args, 'limit', 0)) || 0;
  const force = args.includes('--force');
  const score = args.includes('--score');
  const asJson = args.includes('--json');
  const concurrency = Number(arg(args, 'concurrency', 4)) || 4;

  if (!existsSync(resultsPath)) {
    console.error(`Error: scan results not found: ${resultsPath}`);
    console.error('Run `node scripts/scan.mjs` first, or pass --results=PATH.');
    process.exit(2);
  }
  mkdirSync(outDir, { recursive: true });
  const existingFiles = existingJdFiles(outDir);

  const raw = JSON.parse(readFileSync(resultsPath, 'utf-8'));
  const all = Array.isArray(raw) ? raw : Object.values(raw || {});

  // One file per posting, not per row: the same URL can appear twice.
  const seen = new Set();
  let rows = [];
  for (const r of all) {
    const url = String(r.url || '').trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    rows.push(r);
  }
  if (limit > 0) rows = rows.slice(0, limit);

  const profilePath = join(ROOT, 'config', 'profile.yml');
  const profile = existsSync(profilePath) ? yaml.load(readFileSync(profilePath, 'utf-8')) : {};

  const results = await pool(rows, concurrency, async (row) => {
    const title = String(row.title || '').trim();
    const company = String(row.company || '').trim();
    const base = `${slug(company)}_${slug(title)}_${date}`;

    const hit = force ? null : findExisting(existingFiles, base);
    if (hit) {
      return {
        company, title, url: row.url, file: join(outDir, hit),
        chars: null, method: 'cached', status: 'exists',
      };
    }

    const jd = await fetchJd(row.url);
    if (!jd.text) {
      return { company, title, url: row.url, file: null, chars: 0, method: 'none', status: 'failed', error: jd.error || 'no text' };
    }

    const front = [
      '---',
      `title: ${yamlQuote(title)}`,
      `company: ${yamlQuote(company)}`,
      `location: ${yamlQuote(row.location || '')}`,
      `posted: ${yamlQuote(row.date || '')}`,
      `date: ${date}`,
      `url: ${row.url}`,
      `provider: ${yamlQuote(row.provider || row.source || '')}`,
      `jdChars: ${jd.chars}`,
      `jdMethod: ${yamlQuote(jd.method)}`,
      '---',
      '',
      `# ${title}${company ? ` at ${company}` : ''}`,
      '',
    ].join('\n');

    const path = uniquePath(outDir, base, '.md');
    writeFileSync(path, `${front}${jd.text}\n`, 'utf-8');

    const out = {
      company, title, url: row.url, file: path,
      chars: jd.chars, method: jd.method, status: jd.weak ? 'weak' : 'ok',
    };

    if (score) {
      const s = scoreJobAgainstProfile(jd.text, title, profile, row.url);
      out.triageScore = s.triageScore;
      out.band = s.band;
      out.confidence = s.confidence;
      out.family = s.family;
    }
    return out;
  });

  const written = results.filter((r) => r.status === 'ok' || r.status === 'weak');
  const cached = results.filter((r) => r.status === 'exists');
  const failed = results.filter((r) => r.status === 'failed');

  if (asJson) {
    console.log(JSON.stringify({ date, resultsPath, outDir, results }, null, 2));
  } else {
    console.log(`JD fetch — ${date}`);
    console.log(`results: ${resultsPath}`);
    console.log(`rows: ${rows.length}  written: ${written.length}  cached: ${cached.length}  failed: ${failed.length}\n`);
    for (const r of results) {
      const score = r.triageScore != null ? `  score ${r.triageScore}/5 (${r.band})` : '';
      const size = r.chars == null ? 'cached' : `${r.chars} chars`;
      const flag = r.status === 'weak' ? ' ⚠ short' : '';
      const line = `${r.status === 'failed' ? '✗' : r.status === 'weak' ? '⚠' : '✓'} ${r.company} — ${r.title}`;
      console.log(`${line}\n    ${size} · ${r.method}${score}${flag}${r.error ? ` · ${r.error}` : ''}`);
    }
    const weak = written.filter((r) => r.chars < MIN_USEFUL_CHARS).length;
    if (weak) console.log(`\n${weak} description(s) shorter than ${MIN_USEFUL_CHARS} chars — likely a form or JS-only page; scoring them will be low-confidence.`);
    if (failed.length) console.log(`${failed.length} failed — re-run with --force or open the URL manually.`);
  }

  if (score) {
    const manifest = join(outDir, `${date}-scores.json`);
    writeFileSync(
      manifest,
      JSON.stringify(
        { date, resultsPath, scored: results.map(({ company, title, url, file, triageScore, band, confidence, family, status }) =>
          ({ company, title, url, file, triageScore, band, confidence, family, status })) },
        null, 2,
      ) + '\n',
      'utf-8',
    );
    console.log(`\nScores written: ${manifest}`);
  }

  process.exit(written.length + cached.length > 0 ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error('Fatal:', e.message); process.exit(1); });
}
