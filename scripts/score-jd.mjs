#!/usr/bin/env node
/**
 * score-jd.mjs — deterministic advisory pre-score for a job description.
 *
 * Usage:
 *   node scripts/score-jd.mjs --jd=jds/offer.md [--profile=config/profile.yml] [--json] [--out=FILE]
 *   node scripts/score-jd.mjs --text="..." --json
 *
 * Exit 0 = scored (gates are reported, not enforced here).
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { scoreJobAgainstProfile } from './lib/jd-scoring.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function usage() {
  console.log('Usage: score-jd.mjs --jd=PATH | --text="..." [--profile=PATH] [--source=URL] [--json] [--out=FILE]');
}

function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help')) { usage(); return; }
  const get = (key) => {
    const hit = args.find((a) => a.startsWith(`--${key}=`));
    return hit ? hit.slice(key.length + 3) : null;
  };

  const jdPath = get('jd');
  const textArg = get('text');
  if (!jdPath && !textArg) { usage(); process.exit(2); }
  let jd = jdPath ? readFileSync(resolve(ROOT, jdPath), 'utf8') : textArg;
  if (get('posted')) jd = `**Date:** ${get('posted')}\n${jd}`;
  const profilePath = resolve(ROOT, get('profile') || 'config/profile.yml');
  const profile = existsSync(profilePath) ? yaml.load(readFileSync(profilePath, 'utf8')) : {};

  const result = scoreJobAgainstProfile(jd, (jd.split('\n')[0] || '').slice(0, 120), profile, get('source') || '');
  const json = JSON.stringify(result, null, 2);
  const out = get('out');
  if (out) writeFileSync(resolve(ROOT, out), json + '\n', 'utf8');
  if (args.includes('--json')) console.log(json);
  else {
    console.log(`Triage pre-score: ${result.triageScore ?? 'n/a'}/5 (${result.band}) — confidence ${result.confidence}`);
    console.log(`Role family: ${result.family}`);
    for (const [key, dim] of Object.entries(result.dimensions)) {
      console.log(`  ${key.padEnd(10)} ${String(dim.score ?? 'n/a').padStart(4)}  [${dim.confidence}] ${dim.reason || ''}`);
    }
    if (result.hardSkips.length) {
      console.log('HARD SKIPS:');
      result.hardSkips.forEach((h) => console.log(`  - ${h.rule}: "${h.quote}"`));
    }
    if (result.redFlags.flags.length) console.log('Red flags: ' + result.redFlags.flags.map((f) => `${f.flag} ${f.delta}`).join(', '));
    console.log(`\nReminder: ${result.note}`);
    if (out) console.log(`Saved: ${out}`);
  }
}

main();
