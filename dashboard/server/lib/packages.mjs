/**
 * packages.mjs — build the two application PDFs, separately.
 *
 * Rules this module deliberately follows:
 *   - CV and cover letter are never merged into one PDF.
 *   - The CV is copied from config/resume-source.yml (the user-owned v6
 *     targeted PDFs), never re-rendered from cv.md. That config is the
 *     "explicitly configured external source" in AGENTS.md; a missing PDF is
 *     an error for the human to fix, not a substitute CV.
 *   - The cover letter is only an existing, already-humanized
 *     output/cover-letter-*.md draft for that company, rendered through
 *     scripts/generate-cover-letter-pdf.mjs (which runs lint-style-guide).
 *     If no draft exists, the package is CV-only and says so. This job never
 *     writes candidate prose.
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DIR, FILE, PROJECT_ROOT, relativeToProject } from './paths.mjs';
import { agentError } from './log.mjs';
import { setPostingPdf } from './mutations.mjs';
import { loadResumeSource } from '../../../scripts/resume-source.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_TIMEOUT_MS = 180_000;

export function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function tail(text, lines = 16) {
  return String(text || '')
    .split('\n')
    .filter(Boolean)
    .slice(-lines)
    .join('\n');
}

/**
 * Pick the newest existing cover-letter draft that names this company.
 * Exported for tests; does no rendering.
 *
 * @param {string} company
 * @param {string} [dir]
 * @param {string} [role] reject a draft whose Position header names another role
 * @returns {{absolute: string, filename: string, modified: string}|null}
 */
export function selectCoverLetter(company, dir = DIR.output, role = '') {
  const fullKey = slugify(company).replace(/-/g, '');
  if (fullKey.length < 3) return null;
  // "home24 SE" should find a draft named cover-letter-home24-*. Legal-form
  // suffixes are not part of the company's searchable identity.
  const baseKey = slugify(
    String(company).replace(/\b(se|gmbh|mbh|ag|ug|kg|ohg|inc|ltd|llc|corp|co)\b\.?/gi, ' '),
  ).replace(/-/g, '');
  const keys = [...new Set([fullKey, baseKey])].filter((key) => key.length >= 3);

  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }

  const candidates = [];
  for (const filename of names) {
    if (!/^cover-letter-.*\.md$/i.test(filename)) continue;
    const fileKey = slugify(filename.replace(/\.md$/i, '')).replace(/-/g, '');
    let score = 0;
    for (const key of keys) {
      if (fileKey.startsWith(`coverletter${key}`)) score = Math.max(score, 3);
      else if (fileKey.includes(key)) score = Math.max(score, 1);
    }
    if (!score) continue;
    const absolute = path.join(dir, filename);
    try {
      const stat = fs.statSync(absolute);
      if (!stat.isFile()) continue;

      // A draft written for a different role at the same company must not be
      // shipped as this posting's cover letter.
      if (role) {
        const header = fs.readFileSync(absolute, 'utf8').slice(0, 4000);
        const position =
          header.match(/\*\*Position:\*\*\s*(.+)/i)?.[1] ||
          header.match(/\*\*Role:\*\*\s*(.+)/i)?.[1] ||
          '';
        if (position) {
          const a = slugify(position).replace(/-/g, '');
          const b = slugify(role).replace(/-/g, '');
          if (!(a.includes(b) || b.includes(a))) continue;
        }
      }

      candidates.push({ absolute, filename, modified: stat.mtime.toISOString(), score });
    } catch {
      // Ignore unreadable candidates.
    }
  }

  candidates.sort((a, b) => b.score - a.score || b.modified.localeCompare(a.modified));
  return candidates[0] || null;
}

/**
 * Pick the curated CV variant that fits the role. The keys mirror
 * config/resume-source.yml → targeted. Vision/robotics first, then AI/ML/data,
 * then software/platform, then the master PDF.
 *
 * @param {object} posting
 * @param {ReturnType<typeof loadResumeSource>} source
 * @returns {{key: string, absolute: string}}
 */
export function selectResumeCv(posting, source) {
  const role = `${posting?.role || ''} ${posting?.archetype || ''}`.toLowerCase();
  const targeted = source?.targeted || {};
  const order = [];
  if (/\b(computer vision|vision|perception|robotics?|slam|autonomous|image)\b/.test(role)) {
    order.push('computer_vision');
  }
  if (/\b(annotat)/.test(role)) order.push('data_annotation');
  if (/\b(ai|ki|ml|mlops|machine learning|deep learning|data scien|data engineer|llm|genai|nlp|agent|research)\b/.test(role)) {
    order.push('ai_cv_agentic');
  }
  if (/\bpython\b/.test(role)) order.push('python_software_ai');
  if (/\b(software|backend|front.?end|full.?stack|platform|devops|infrastructure|automation)\b/.test(role)) {
    order.push('software_engineer');
  }
  const preferred = [...new Set(order)];
  const fallbacks = ['software_engineer', 'ai_cv_agentic', 'python_software_ai', 'computer_vision', 'data_annotation'];
  const candidates = preferred.length ? [...preferred, ...fallbacks] : [];

  for (const key of [...new Set(candidates)]) {
    const absolute = targeted[key];
    if (absolute && fs.existsSync(absolute)) return { key, absolute };
  }
  return { key: 'master', absolute: source?.pdfPath || '' };
}

function assertPdfSource(file, label) {
  let header = '';
  try {
    const fd = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(5);
    fs.readSync(fd, buffer, 0, 5, 0);
    fs.closeSync(fd);
    header = buffer.toString('latin1');
  } catch {
    header = '';
  }
  if (header !== '%PDF-') {
    throw agentError(`The selected resume PDF is missing or not a PDF: ${label}`, {
      code: 'CV_SOURCE_INVALID',
      hint: 'Check config/resume-source.yml and run `bash build_resume.sh`, then retry.',
      details: { source: label },
    });
  }
}

async function runNode(script, args, ctx, what) {
  const display = [script, ...args].map((part) =>
    part.startsWith(PROJECT_ROOT) ? relativeToProject(part) : part,
  );
  ctx?.log('info', `Running ${what}: node ${display.join(' ')}`);
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [script, ...args], {
      cwd: PROJECT_ROOT,
      timeout: SCRIPT_TIMEOUT_MS,
      maxBuffer: 12 * 1024 * 1024,
    });
    return { stdout, stderr };
  } catch (err) {
    const output = tail(err.stderr || err.stdout || err.message);
    throw agentError(`${what} failed.`, {
      code: 'COVER_LETTER_RENDER_FAILED',
      hint: 'The style gate rejected the draft. Run `node scripts/lint-style-guide.mjs <draft.md>` and fix the listed violations, then rerun.',
      details: {
        output,
        exitCode: err.code,
        script: relativeToProject(script),
      },
    });
  }
}

function fileInfo(absolute) {
  try {
    const stat = fs.statSync(absolute);
    if (!stat.isFile() || stat.size === 0) return null;
    return {
      filename: path.basename(absolute),
      path: relativeToProject(absolute),
      size: stat.size,
      modified: stat.mtime.toISOString(),
    };
  } catch {
    return null;
  }
}

/**
 * Generate a CV and, when a humanized draft exists, the matching cover letter.
 * @param {object} posting a posting model from buildPostings
 * @param {{log: Function, progress?: Function, cancelled?: boolean}} [ctx]
 */
export async function generatePackage(posting, ctx = { log: () => {} }) {
  if (!posting?.company) {
    throw agentError('This posting has no company name, so the output files cannot be named.', {
      code: 'MISSING_COMPANY',
      hint: 'Add the company to the report frontmatter or tracker row, then retry.',
    });
  }
  if (!fs.existsSync(FILE.applications)) {
    ctx.log('warn', 'Tracker file is missing; the PDFs will be generated but no row can be updated.');
  }

  const slug = slugify(posting.company) || 'company';
  const date = new Date().toISOString().slice(0, 10);
  fs.mkdirSync(DIR.output, { recursive: true });

  const cvAbsolute = path.join(DIR.output, `cv-${slug}-${date}.pdf`);
  const cvRelative = relativeToProject(cvAbsolute);

  let resumeSource;
  try {
    resumeSource = loadResumeSource();
  } catch (err) {
    throw agentError('The resume source config could not be read.', {
      code: 'CV_SOURCE_CONFIG',
      hint: 'Check config/resume-source.yml, then retry.',
      details: { error: err.message },
    });
  }
  const chosen = selectResumeCv(posting, resumeSource);
  if (!chosen.absolute) {
    throw agentError('No resume PDF is configured for this package.', {
      code: 'CV_SOURCE_MISSING',
      hint: 'Set master.pdf or a targeted PDF in config/resume-source.yml, or run `bash build_resume.sh`, then retry.',
    });
  }
  assertPdfSource(chosen.absolute, relativeToProject(chosen.absolute));
  try {
    fs.copyFileSync(chosen.absolute, cvAbsolute);
  } catch (err) {
    throw agentError('The selected resume PDF could not be copied into output/.', {
      code: 'CV_COPY_FAILED',
      hint: 'Check that the configured resume path is readable and output/ is writable, then retry.',
      details: { source: relativeToProject(chosen.absolute), error: err.message },
    });
  }
  const cv = fileInfo(cvAbsolute);
  if (!cv) {
    throw agentError('The resume copy produced no readable PDF.', {
      code: 'CV_MISSING',
      hint: 'Check output/ permissions and retry.',
      details: { source: relativeToProject(chosen.absolute) },
    });
  }
  ctx.log(
    'info',
    `CV ready: ${cvRelative} (${cv.size} bytes) from ${relativeToProject(chosen.absolute)} (${chosen.key}).`,
    { variant: chosen.key },
  );

  const draft = selectCoverLetter(posting.company, DIR.output, posting.role);
  let coverLetter = null;
  let coverLetterSource = null;
  let coverLetterError = null;
  let coverLetterMissing = false;

  if (draft) {
    coverLetterSource = relativeToProject(draft.absolute);
    const clAbsolute = path.join(DIR.output, `cover-letter-${slug}-${date}.pdf`);
    try {
      await runNode(
        path.join(DIR.scripts, 'generate-cover-letter-pdf.mjs'),
        [draft.absolute, clAbsolute, '--lang=de'],
        ctx,
        'Cover letter rendering',
      );
      coverLetter = fileInfo(clAbsolute);
      if (!coverLetter) throw new Error('renderer wrote no PDF');
      ctx.log('info', `Cover letter ready: ${coverLetter.path}`);
    } catch (err) {
      coverLetterError = {
        code: err.code || 'COVER_LETTER_RENDER_FAILED',
        message: err.message,
        hint: err.hint,
        details: err.details,
      };
      ctx.log('error', `Cover letter was not rendered: ${err.message}`, {
        hint: err.hint,
        details: err.details,
      });
    }
  } else {
    coverLetterMissing = true;
    ctx.log(
      'warn',
      `No cover-letter draft matches "${posting.company}" and "${posting.role}". The package is CV-only; author and humanize a draft, then generate again.`,
      { company: posting.company, role: posting.role, lookedIn: relativeToProject(DIR.output) },
    );
  }

  let trackerUpdated = false;
  try {
    const trackerId = setPostingPdf(posting, cvRelative);
    trackerUpdated = Boolean(trackerId);
    if (trackerUpdated) ctx.log('info', `Tracker row #${trackerId} now points at ${cvRelative}.`);
  } catch (err) {
    ctx.log('warn', `CV was generated but the tracker PDF cell was not updated: ${err.message}`, {
      hint: 'The tracker may be locked by another process. Update the row manually or rerun.',
    });
  }

  return {
    id: posting.id,
    company: posting.company,
    role: posting.role,
    cv,
    coverLetter,
    coverLetterSource,
    coverLetterMissing,
    coverLetterError,
    trackerUpdated,
    generatedAt: new Date().toISOString(),
  };
}
