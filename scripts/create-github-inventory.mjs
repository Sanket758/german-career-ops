#!/usr/bin/env node

/**
 * Create a user-owned GitHub repository inventory from the authenticated gh CLI.
 * No token is read from files or requested from the agent.
 */

import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.resolve(process.env.GITHUB_INVENTORY_OUTPUT || path.join(root, 'data', 'github-project-inventory.md'));

function gh(args) {
  return execFileSync('gh', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function requireGitHubCli() {
  try {
    gh(['--version']);
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.error('GitHub CLI is not installed. Install it from https://cli.github.com/');
      console.error('Then rerun: npm run github:inventory');
      process.exit(3);
    }
    console.error('GitHub CLI was found but could not be started. Check your installation.');
    process.exit(3);
  }
}

function cleanText(value, maxLength = 240) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function readmeSummary(fullName) {
  try {
    const readme = gh(['api', `repos/${fullName}/readme`, '-H', 'Accept: application/vnd.github.raw+json']);
    const paragraph = readme
      .split(/\n\s*\n/)
      .map(block => cleanText(block.replace(/^#+\s*/, '')))
      .find(block => block && !block.startsWith('![') && !block.startsWith('[!'));
    return paragraph || '';
  } catch {
    return '';
  }
}

function loadRepositories() {
  const raw = gh([
    'api', '--paginate', '--slurp',
    'user/repos?per_page=100&affiliation=owner,collaborator,organization_member&sort=updated',
  ]);
  return JSON.parse(raw).flat();
}

function renderRepository(repo) {
  const summary = cleanText(repo.description) || readmeSummary(repo.full_name) || 'No description found; review this repository manually.';
  const topics = (repo.topics || []).join(', ') || 'none recorded';
  const status = [repo.archived ? 'archived' : 'active', repo.fork ? 'fork' : 'original'].join(', ');

  return [
    `### ${repo.name}`,
    `- URL: ${repo.html_url}`,
    `- Owner: ${repo.owner?.login || repo.full_name.split('/')[0]}`,
    `- Description: ${summary}`,
    `- Primary language: ${repo.language || 'not detected'}`,
    `- Topics: ${topics}`,
    `- Status: ${status}`,
    `- Last pushed: ${repo.pushed_at || 'unknown'}`,
    `- Stars: ${repo.stargazers_count ?? 0}`,
    '',
  ].join('\n');
}

function main() {
  requireGitHubCli();

  try {
    gh(['auth', 'status']);
  } catch {
    console.error('GitHub CLI is installed but not authenticated.');
    console.error('Run `gh auth login` in your terminal, then rerun: npm run github:inventory');
    process.exit(2);
  }

  const repositories = loadRepositories();
  mkdirSync(path.dirname(output), { recursive: true });
  const body = repositories.map(renderRepository).join('\n');
  const document = [
    '# GitHub Project Inventory',
    '',
    '> Generated from the authenticated GitHub account. This is user data and should not be committed to a public repository.',
    `> Generated: ${new Date().toISOString()}`,
    `> Repository count: ${repositories.length}`,
    '',
    body,
  ].join('\n');

  writeFileSync(output, document, 'utf8');
  console.log(`Wrote ${repositories.length} repositories to ${output}`);
}

main();