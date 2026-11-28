/**
 * reveal.mjs — open a whitelisted project path in the desktop file manager.
 *
 * The browser cannot open a local folder, so the server does it: `xdg-open`
 * on Linux, `open` on macOS, `explorer` on Windows. Only paths inside the
 * report, output and job-description roots are eligible, and the caller always
 * gets the display path back so it can be copied even when no desktop session
 * is attached.
 */

import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { relativeToProject, withinRevealRoot } from './paths.mjs';

function opener() {
  if (process.platform === 'darwin') return 'open';
  if (process.platform === 'win32') return 'explorer';
  return 'xdg-open';
}

/**
 * @param {string} absolutePath
 * @returns {Promise<{ok:boolean, path:string, message:string}>}
 */
export async function reveal(absolutePath) {
  const safe = withinRevealRoot(absolutePath);
  const displayPath = relativeToProject(absolutePath);
  if (!safe) {
    return { ok: false, path: displayPath, message: 'Path is outside the dashboard roots' };
  }
  try {
    if (!fs.statSync(safe).isDirectory() && !fs.statSync(safe).isFile()) throw new Error('not a file');
  } catch {
    return { ok: false, path: displayPath, message: 'Path does not exist' };
  }

  return new Promise((resolve) => {
    let settled = false;
    const child = spawn(opener(), [safe], { detached: true, stdio: 'ignore' });
    child.on('error', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, path: displayPath, message: 'No file manager available — path copied instead' });
    });
    child.on('spawn', () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolve({ ok: true, path: displayPath, message: 'Opened in the file manager' });
    });
    setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: true, path: displayPath, message: 'Open request sent' });
    }, 1500);
  });
}
