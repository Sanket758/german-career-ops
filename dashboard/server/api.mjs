#!/usr/bin/env node
/**
 * Career-Ops Germany Dashboard API Server.
 *
 * Provides REST endpoints to read/write career-ops data files,
 * trigger Gmail sync, and run portal scans.
 *
 * Usage:
 *   node dashboard/server/api.mjs
 *
 * Endpoints:
 *   GET  /api/applications    — Read applications tracker
 *   GET  /api/burn-list       — Read burn list
 *   GET  /api/pipeline        — Read pipeline inbox
 *   GET  /api/session         — Read session state
 *   GET  /api/knowledge-base  — Read knowledge base
 *   GET  /api/profile         — Read profile config
 *   GET  /api/scan-history    — Read scan history
 *   GET  /api/reports         — List evaluation reports
 *   POST /api/gmail-sync      — Trigger Gmail sync
 *   POST /api/scan            — Trigger portal scan
 *   POST /api/applications    — Add a new application
 *   PUT  /api/applications/:id — Update application status
 */

import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import dns from 'node:dns';
import {
  readApplications,
  appendApplication,
  updateApplication,
} from '../../scripts/lib/tracker-store.mjs';
import { normalizeStatus } from '../../scripts/lib/tracker-rules.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

// Data file paths
const DATA = {
  applications: path.join(PROJECT_ROOT, 'data', 'applications.md'),
  burnList: path.join(PROJECT_ROOT, 'data', 'burn-list.tsv'),
  pipeline: path.join(PROJECT_ROOT, 'data', 'pipeline.md'),
  session: path.join(PROJECT_ROOT, 'data', 'session-state.json'),
  knowledgeBase: path.join(PROJECT_ROOT, 'data', 'knowledge-base.json'),
  profile: path.join(PROJECT_ROOT, 'config', 'profile.yml'),
  scanHistory: path.join(PROJECT_ROOT, 'data', 'scan-history.tsv'),
  followUps: path.join(PROJECT_ROOT, 'data', 'follow-ups.md'),
  vocabHistory: path.join(PROJECT_ROOT, 'data', 'vocab-history.tsv'),
};

const app = express();

// ──────────────────────────────────────
// Security: explicit CORS allowlist + optional bearer-token auth
// ──────────────────────────────────────
const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
];
const ALLOWED_ORIGINS = new Set(
  (process.env.DASHBOARD_ALLOWED_ORIGINS || DEFAULT_ORIGINS.join(','))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
);

/**
 * Auth is opt-in: set DASHBOARD_API_TOKEN, or write the token as the only
 * line of <project>/.dashboard-token (override with DASHBOARD_TOKEN_FILE).
 * When configured, every /api route except /api/health requires it, including
 * mutations and sensitive GETs. The server binds to 127.0.0.1 by default.
 */
function loadAuthToken() {
  const fromEnv = process.env.DASHBOARD_API_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const tokenFile = process.env.DASHBOARD_TOKEN_FILE
    || path.join(PROJECT_ROOT, '.dashboard-token');
  try {
    const value = fs.readFileSync(tokenFile, 'utf8').trim();
    return value || null;
  } catch {
    return null;
  }
}
const AUTH_TOKEN = loadAuthToken();

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Dashboard-Token');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json());

app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  if (!AUTH_TOKEN) return next();
  const authorization = String(req.get('authorization') || '');
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  const supplied = bearer || String(req.get('x-dashboard-token') || '');
  if (supplied !== AUTH_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized — dashboard API token required' });
  }
  next();
});

// Artifacts are NO LONGER blanket-mounted: output/ and reports/ are served
// only through the authenticated endpoints below (approved basenames only).
function serveArtifact(req, res, directory) {
  const requested = String(req.params.name || '');
  const name = path.basename(requested);
  if (!name || name !== requested || name === '.' || name === '..') {
    return res.status(400).json({ error: 'Invalid filename' });
  }
  const fullPath = path.join(directory, name);
  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    return res.status(404).json({ error: 'File not found' });
  }
  if (!stat.isFile()) return res.status(404).json({ error: 'File not found' });
  return res.sendFile(fullPath);
}

/**
 * Parse burn-list.tsv into structured data.
 * @returns {Array<object>} Burn list entries.
 */
function parseBurnList() {
  if (!fs.existsSync(DATA.burnList)) return [];

  const content = fs.readFileSync(DATA.burnList, 'utf8');
  const lines = content.split('\n').filter(l => l.trim());

  if (lines.length <= 1) return []; // Header only

  const headers = lines[0].split('\t');
  return lines.slice(1).filter(l => l.trim()).map(line => {
    const parts = line.split('\t');
    const entry = {};
    headers.forEach((h, i) => {
      entry[h.trim()] = (parts[i] || '').trim();
    });
    return entry;
  });
}

/**
 * Parse pipeline.md for pending URLs.
 * @returns {Array<string>} Pending URLs.
 */
function parsePipeline() {
  if (!fs.existsSync(DATA.pipeline)) return [];

  const content = fs.readFileSync(DATA.pipeline, 'utf8');
  const urls = [];
  let inPending = false;

  for (const line of content.split('\n')) {
    if (line.includes('## Pending')) {
      inPending = true;
      continue;
    }
    if (inPending && line.startsWith('##')) {
      break;
    }
    if (inPending) {
      const trimmed = line.trim();
      if (trimmed.startsWith('http') || trimmed.startsWith('- http')) {
        urls.push(trimmed.replace(/^-\s*/, ''));
      }
    }
  }

  return urls;
}

/**
 * Parse a simple YAML file into key-value pairs.
 * @param {string} content - YAML content.
 * @returns {object} Parsed config.
 */
function parseYaml(content) {
  const result = {};
  const lines = content.split('\n');
  let section = null;
  let subsection = null;

  for (const line of lines) {
    if (line.trim().startsWith('#') || !line.trim()) continue;

    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();

    if (indent === 0 && trimmed.includes(':')) {
      const [key, ...rest] = trimmed.split(':');
      const val = rest.join(':').trim();
      section = key.trim();
      subsection = null;
      result[section] = val && !val.startsWith('#') ? val.replace(/^["']|["']$/g, '') : {};
    } else if (indent === 2 && trimmed.includes(':') && section) {
      const [key, ...rest] = trimmed.split(':');
      const val = rest.join(':').trim();
      const k = key.trim();
      if (typeof result[section] !== 'object') result[section] = {};
      if (val && !val.startsWith('#')) {
        result[section][k] = val.replace(/^["']|["']$/g, '');
      } else {
        result[section][k] = [];
        subsection = k;
      }
    } else if (indent >= 4 && trimmed.startsWith('- ') && section && subsection) {
      const item = trimmed.slice(2).trim();
      if (Array.isArray(result[section]?.[subsection])) {
        result[section][subsection].push(item);
      }
    }
  }
  return result;
}

/**
 * List evaluation reports from reports/ directory.
 * @returns {Array<object>} Report metadata.
 */
function listReports() {
  const reportsDir = path.join(PROJECT_ROOT, 'reports');
  if (!fs.existsSync(reportsDir)) return [];

  return fs.readdirSync(reportsDir)
    .filter(f => f.endsWith('.md'))
    .map(f => {
      const fullPath = path.join(reportsDir, f);
      // Skip broken symlinks
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        return null;
      }
      if (!stat) return null;
      return {
        filename: f,
        modified: stat.mtime.toISOString(),
        size: stat.size,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.modified.localeCompare(a.modified));
}

// ──────────────────────────────────────
// API Routes
// ──────────────────────────────────────

app.get('/api/applications', (_req, res) => {
  res.json({ applications: readApplications(DATA.applications) });
});

app.get('/api/burn-list', (_req, res) => {
  res.json({ entries: parseBurnList() });
});

app.get('/api/pipeline', (_req, res) => {
  res.json({ urls: parsePipeline() });
});

/** Read a JSON file without letting a malformed body crash the server. */
function readJsonSafe(file) {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (err) {
    return { ok: false, error: `Malformed JSON in ${path.basename(file)}: ${err.message}` };
  }
}

app.get('/api/session', (_req, res) => {
  if (!fs.existsSync(DATA.session)) {
    return res.json({ initialized: false });
  }
  const parsed = readJsonSafe(DATA.session);
  if (!parsed.ok) return res.status(500).json({ error: parsed.error });
  res.json(parsed.value);
});

app.get('/api/knowledge-base', (_req, res) => {
  if (!fs.existsSync(DATA.knowledgeBase)) {
    return res.status(404).json({ error: 'Knowledge base not found' });
  }
  const parsed = readJsonSafe(DATA.knowledgeBase);
  if (!parsed.ok) return res.status(500).json({ error: parsed.error });
  res.json(parsed.value);
});

app.get('/api/profile', (_req, res) => {
  if (!fs.existsSync(DATA.profile)) {
    return res.status(404).json({ error: 'Profile not found' });
  }
  const content = fs.readFileSync(DATA.profile, 'utf8');
  res.json(parseYaml(content));
});

app.get('/api/scan-history', (_req, res) => {
  if (!fs.existsSync(DATA.scanHistory)) {
    return res.json({ entries: [] });
  }
  const content = fs.readFileSync(DATA.scanHistory, 'utf8');
  const lines = content.split('\n').filter(l => l.trim());
  if (lines.length <= 1) return res.json({ entries: [] });

  const headers = lines[0].split('\t');
  const entries = lines.slice(1).map(line => {
    const parts = line.split('\t');
    const entry = {};
    headers.forEach((h, i) => { entry[h.trim()] = (parts[i] || '').trim(); });
    return entry;
  });
  res.json({ entries });
});

app.get('/api/reports', (_req, res) => {
  res.json({ reports: listReports() });
});

// Aggregate stats endpoint for dashboard
app.get('/api/stats', (_req, res) => {
  const apps = readApplications(DATA.applications);
  const burnList = parseBurnList();
  const pipeline = parsePipeline();
  const reports = listReports();

  const statusCounts = {};
  for (const app of apps) {
    const s = app.status || 'Unknown';
    statusCounts[s] = (statusCounts[s] || 0) + 1;
  }

  res.json({
    total_applications: apps.length,
    status_breakdown: statusCounts,
    burn_list_count: burnList.length,
    pipeline_count: pipeline.length,
    reports_count: reports.length,
    last_updated: new Date().toISOString(),
  });
});

// POST: Add new application
app.post('/api/applications', (req, res) => {
  const { company, role, date, score, status, notes, job_url } = req.body || {};
  if (!company || !role) {
    return res.status(400).json({ error: 'Company and role required' });
  }

  const apps = readApplications(DATA.applications);
  const maxId = apps.reduce((max, a) => Math.max(max, parseInt(a.id, 10) || 0), 0);
  const newId = maxId + 1;
  const row = {
    id: newId,
    date: date || new Date().toISOString().slice(0, 10),
    company,
    role,
    score: score || 'N/A',
    // Canonicalise on write — a hand-edited alias must not poison the table.
    status: normalizeStatus(status || 'Evaluated'),
    pdf: '❌',
    report: 'N/A',
    notes: notes || '',
    // Persisted as its own unwrapped column; never folded into notes.
    job_url: typeof job_url === 'string' ? job_url : '',
  };

  try {
    appendApplication(DATA.applications, row);
  } catch (err) {
    return res.status(500).json({ error: `Failed to write tracker: ${err.message}` });
  }
  res.json({ success: true, id: newId });
});

// PUT: Update application status / notes / job_url
app.put('/api/applications/:id', (req, res) => {
  const { id } = req.params;
  const { status, notes, job_url } = req.body || {};

  if (!fs.existsSync(DATA.applications)) {
    return res.status(404).json({ error: 'Tracker not found' });
  }

  const changes = {};
  if (status !== undefined) changes.status = normalizeStatus(status);
  if (notes !== undefined) changes.notes = String(notes);
  if (job_url !== undefined) changes.job_url = String(job_url);
  if (Object.keys(changes).length === 0) return res.json({ success: true });

  let found;
  try {
    found = updateApplication(DATA.applications, id, changes);
  } catch (err) {
    return res.status(500).json({ error: `Failed to write tracker: ${err.message}` });
  }
  if (!found) {
    return res.status(404).json({ error: `Application #${id} not found` });
  }
  res.json({ success: true });
});

// POST: Gmail sync
app.post('/api/gmail-sync', (_req, res) => {
  const script = path.join(PROJECT_ROOT, 'integrations', 'gmail_bridge.py');
  if (!fs.existsSync(script)) {
    return res.status(404).json({ error: 'Gmail bridge script not found' });
  }

  res.json({ status: 'started', message: 'Gmail sync initiated' });

  // Run async — results will be reflected in data files
  exec(`python3 "${script}"`, { cwd: PROJECT_ROOT }, (err, stdout, stderr) => {
    if (err) {
      console.error('Gmail sync error:', stderr);
    } else {
      console.log('Gmail sync output:', stdout);
    }
  });
});

let scanRunning = false;

// POST: Portal scan
app.post('/api/scan', (_req, res) => {
  if (scanRunning) {
    return res.status(409).json({
      status: 'running',
      message: 'A portal scan is already running.',
    });
  }

  scanRunning = true;
  exec('node scripts/scan.mjs', { cwd: PROJECT_ROOT, timeout: 10 * 60 * 1000 }, (err, stdout, stderr) => {
    scanRunning = false;
    if (err) {
      console.error('Portal scan failed:', stderr || err.message);
      return;
    }
    console.log('Portal scan output:', stdout);
  });

  res.json({
    status: 'started',
    message: 'Portal scan started. New matches will appear in the pipeline when it finishes.',
  });
});

// POST: Init session
app.post('/api/init-session', (_req, res) => {
  const script = path.join(PROJECT_ROOT, 'scripts', 'init-session.mjs');

  exec(`node "${script}" --force`, { cwd: PROJECT_ROOT }, (err, stdout, stderr) => {
    if (err) {
      return res.status(500).json({ error: stderr || err.message });
    }
    res.json({ success: true, output: stdout });
  });
});

// POST: Generate CV (DE + EN dual-language)
app.post('/api/generate-cv', (req, res) => {
  res.status(410).json({
    error: 'Local CV generation is retired.',
    message: 'Build targeted CVs with the external designer_cvs_v3 project configured in config/resume-source.yml.',
  });
});

// POST: Generate cover letter
app.post('/api/generate-cover-letter', (req, res) => {
  const { company, role, jobUrl, companySnippet, motivation, lang = 'de' } = req.body;
  if (!company) {
    return res.status(400).json({ error: 'company is required' });
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  // Write a minimal cover letter MD skeleton to output/
  const mdPath = path.join(PROJECT_ROOT, 'output', `cover-letter-${slug}-${dateStr}.md`);
  const pdfPath = path.join(PROJECT_ROOT, 'output', `cover-letter-${slug}-${dateStr}.pdf`);

  const snippetBlock = companySnippet
    ? `\n**Company Context:**\n${companySnippet}\n`
    : '';

  const motivationBlock = motivation
    ? `\n${motivation}\n`
    : '';

  const mdContent = `# Cover Letter — ${company}
**Position:** ${role || 'Position'}
**Company:** ${company}
**Date:** ${dateStr}
---
${snippetBlock}
Dear Hiring Team,

I am writing to express my interest in the ${role || 'position'} at ${company}.
With my background in AI, Computer Vision, and Robotics, I believe I can bring immediate value to your team.
${motivationBlock}
Please refer to my attached CV for details on my experience.

Best regards,
Sanket Mundle
`;

  fs.mkdirSync(path.dirname(mdPath), { recursive: true });
  fs.writeFileSync(mdPath, mdContent, 'utf-8');

  // Generate PDF
  const scriptPath = path.join(PROJECT_ROOT, 'scripts', 'generate-cover-letter-pdf.mjs');
  exec(`node "${scriptPath}" "${mdPath}" "${pdfPath}"`, { cwd: PROJECT_ROOT }, (err, _out, stderr) => {
    if (err) {
      return res.json({ success: true, md: mdPath, pdf: null, error: stderr || err.message, filename: path.basename(mdPath) });
    }
    res.json({ success: true, md: mdPath, pdf: pdfPath, filename: path.basename(pdfPath) });
  });
});

// GET: Quick company research (fetches an external About page).
// SSRF guard: http(s) only, private/loopback IPs denied (literal + DNS),
// optional host allowlist, redirects capped and re-validated on every hop.
const MAX_RESEARCH_REDIRECTS = 3;
const RESEARCH_HOSTS = (process.env.DASHBOARD_RESEARCH_HOSTS || '')
  .split(',')
  .map((host) => host.trim().toLowerCase())
  .filter(Boolean);

function isPrivateHost(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^(0|10|127)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  if (h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:')) return true;
  return false;
}

async function validateResearchUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    return { ok: false, status: 400, reason: 'Invalid URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, status: 400, reason: 'Only http(s) URLs are allowed' };
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isPrivateHost(host)) {
    return { ok: false, status: 400, reason: 'Private or loopback addresses are not allowed' };
  }
  if (RESEARCH_HOSTS.length && !RESEARCH_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
    return { ok: false, status: 400, reason: `Host not in allowlist (${RESEARCH_HOSTS.join(', ')})` };
  }
  try {
    const addresses = await dns.promises.lookup(host, { all: true });
    if (!addresses.length || addresses.some(({ address }) => isPrivateHost(address))) {
      return { ok: false, status: 400, reason: 'Host resolves to a private address' };
    }
  } catch {
    return { ok: false, status: 400, reason: 'Host could not be resolved' };
  }
  return { ok: true, url: parsed.toString() };
}

app.get('/api/company-research', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'url is required' });

  let current = String(url);
  for (let hop = 0; hop <= MAX_RESEARCH_REDIRECTS; hop += 1) {
    const guard = await validateResearchUrl(current);
    if (!guard.ok) return res.status(guard.status).json({ success: false, error: guard.reason, text: '' });
    current = guard.url;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let response;
    try {
      response = await fetch(current, {
        signal: controller.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CareerOpsBot/1.0)' },
      });
    } catch (err) {
      return res.status(504).json({ success: false, error: `Fetch failed: ${err.message}`, text: '' });
    } finally {
      clearTimeout(timeout);
    }

    if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.get('location')) {
      if (hop === MAX_RESEARCH_REDIRECTS) {
        return res.status(502).json({ success: false, error: 'Too many redirects', text: '' });
      }
      current = new URL(response.headers.get('location'), current).toString();
      continue;
    }
    if (!response.ok) {
      return res.status(502).json({ success: false, error: `Upstream returned ${response.status}`, text: '' });
    }
    if (Number(response.headers.get('content-length') || 0) > 2_000_000) {
      return res.status(413).json({ success: false, error: 'Upstream response too large', text: '' });
    }

    try {
      const html = await response.text();
      // Simple text extraction: strip tags, collapse whitespace
      const text = html
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 3000);
      return res.json({ success: true, text, url: current });
    } catch (err) {
      return res.status(502).json({ success: false, error: `Failed to read response: ${err.message}`, text: '' });
    }
  }
  return res.status(502).json({ success: false, error: 'Too many redirects', text: '' });
});

// GET: List output files (PDFs)
app.get('/api/output-files', (_req, res) => {
  const outputDir = path.join(PROJECT_ROOT, 'output');
  if (!fs.existsSync(outputDir)) return res.json({ files: [] });

  const files = fs.readdirSync(outputDir)
    .filter(f => f.endsWith('.pdf') || f.endsWith('.html') || f.endsWith('.md'))
    .map(f => {
      const fullPath = path.join(outputDir, f);
      let stat;
      try { stat = fs.statSync(fullPath); } catch { return null; }
      return { filename: f, modified: stat.mtime.toISOString(), size: stat.size, url: `/api/output-files/${encodeURIComponent(f)}` };
    })
    .filter(Boolean)
    .sort((a, b) => b.modified.localeCompare(a.modified));

  res.json({ files });
});

// Approved artifact routes — basename only, no directory traversal.
app.get('/api/output-files/:name', (req, res) =>
  serveArtifact(req, res, path.join(PROJECT_ROOT, 'output')));
app.get('/api/reports/:name', (req, res) =>
  serveArtifact(req, res, path.join(PROJECT_ROOT, 'reports')));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    project_root: PROJECT_ROOT,
    files_present: {
      applications: fs.existsSync(DATA.applications),
      burnList: fs.existsSync(DATA.burnList),
      session: fs.existsSync(DATA.session),
      knowledgeBase: fs.existsSync(DATA.knowledgeBase),
      profile: fs.existsSync(DATA.profile),
    }
  });
});

// Serve the built frontend SPA (must be after API routes)
const distDir = path.join(PROJECT_ROOT, 'dashboard', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.get('/{*path}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = process.env.API_PORT || 3001;
app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🚀 Career-Ops Dashboard running on http://127.0.0.1:${PORT}`);
  console.log(`   Project root: ${PROJECT_ROOT}`);
  if (!AUTH_TOKEN) {
    console.warn('   ⚠️  No API token configured — set DASHBOARD_API_TOKEN or create .dashboard-token to require auth on /api routes.');
  }
  console.log(`   Endpoints:`);
  console.log(`     GET  /api/applications`);
  console.log(`     GET  /api/burn-list`);
  console.log(`     GET  /api/pipeline`);
  console.log(`     GET  /api/session`);
  console.log(`     GET  /api/profile`);
  console.log(`     GET  /api/stats`);
  console.log(`     GET  /api/reports`);
  console.log(`     POST /api/gmail-sync`);
  console.log(`     POST /api/scan`);
  console.log(`     POST /api/applications`);
  console.log(`     PUT  /api/applications/:id`);
  console.log('');
});
