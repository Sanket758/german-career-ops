#!/usr/bin/env node

/**
 * cv-sync-check.mjs — Validates that the career-ops setup is consistent.
 *
* 1. external master CV exists
 * 1. cv.md exists
 * 2. config/profile.yml exists and has required fields
 * 3. No hardcoded metrics in _shared.md or batch/batch-prompt.md
 * 4. article-digest.md freshness (if exists)
 */

import { readFileSync, existsSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { readResumeText } from './resume-source.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');

const warnings = [];
const errors = [];

// 1. Check the external master CV
try {
  const { text } = readResumeText();
  if (text.trim().length < 100) warnings.push('External master CV text seems too short.');
} catch (error) {
  errors.push(error.message);
}

// 2. Check profile.yml exists
const profilePath = join(projectRoot, 'config', 'profile.yml');
if (!existsSync(profilePath)) {
  errors.push('config/profile.yml not found. Copy from config/profile.example.yml and fill in your details.');
} else {
  const rawProfile = readFileSync(profilePath, 'utf-8');
  let profile;
  try {
    profile = yaml.load(rawProfile);
  } catch (error) {
    errors.push(`config/profile.yml is not valid YAML: ${error.message}`);
  }
  if (profile && typeof profile === 'object') {
    // Field paths must match the real config/profile.yml schema, not the old
    // example fields (date_of_birth / place_of_birth / nationality / street_address).
    const requiredFields = [
      'candidate.full_name', 'candidate.email', 'candidate.location',
      'candidate.linkedin', 'candidate.github',
      'location.country', 'location.visa_status',
      'compensation.target_range', 'compensation.minimum',
      'target_roles.declared_primary', 'hard_skips'
    ];
    const getField = (obj, dotted) => dotted.split('.').reduce(
      (value, key) => (value && typeof value === 'object' ? value[key] : undefined),
      obj
    );
    for (const field of requiredFields) {
      const value = getField(profile, field);
      if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
        warnings.push(`config/profile.yml is missing or empty: ${field}`);
      }
    }
    if (/"Jane Smith"|\[PLACEHOLDER\]/.test(rawProfile)) {
      warnings.push('config/profile.yml still contains example/placeholder data.');
    }
  }
}

// 3. Check for hardcoded metrics in prompt files
const filesToCheck = [
  { path: join(projectRoot, 'modes', '_shared.md'), name: '_shared.md' },
  { path: join(projectRoot, 'batch', 'batch-prompt.md'), name: 'batch-prompt.md' },
];

// Pattern: numbers that look like hardcoded metrics (e.g., "170+ hours", "90% self-service")
const metricPattern = /\b\d{2,4}\+?\s*(hours?|%|evals?|layers?|tests?|fields?|bases?)\b/gi;

for (const { path, name } of filesToCheck) {
  if (!existsSync(path)) continue;
  const content = readFileSync(path, 'utf-8');

  // Skip lines that are clearly instructions (contain "NEVER hardcode" etc.)
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('NEVER hardcode') || line.includes('NUNCA hardcode') || line.startsWith('#') || line.startsWith('<!--')) continue;
    const matches = line.match(metricPattern);
    if (matches) {
      warnings.push(`${name}:${i + 1} — Possible hardcoded metric: "${matches[0]}". Should this be read from cv.md/article-digest.md?`);
    }
  }
}

// 4. Check article-digest.md freshness
const digestPath = join(projectRoot, 'article-digest.md');
if (existsSync(digestPath)) {
  const stats = statSync(digestPath);
  const daysSinceModified = (Date.now() - stats.mtimeMs) / (1000 * 60 * 60 * 24);
  if (daysSinceModified > 30) {
    warnings.push(`article-digest.md is ${Math.round(daysSinceModified)} days old. Consider updating if your projects have new metrics.`);
  }
}

// Output results
console.log('\n=== career-ops sync check ===\n');

if (errors.length === 0 && warnings.length === 0) {
  console.log('All checks passed.');
} else {
  if (errors.length > 0) {
    console.log(`ERRORS (${errors.length}):`);
    errors.forEach(e => console.log(`  ERROR: ${e}`));
  }
  if (warnings.length > 0) {
    console.log(`\nWARNINGS (${warnings.length}):`);
    warnings.forEach(w => console.log(`  WARN: ${w}`));
  }
}

console.log('');
process.exit(errors.length > 0 ? 1 : 0);
