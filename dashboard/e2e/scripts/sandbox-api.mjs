#!/usr/bin/env node
/**
 * Playwright webServer entry point: prepare the sandbox, then boot the
 * dashboard API from inside it.
 *
 * Booting the API from the sandbox (rather than the repo) is what keeps the
 * real data/applications.md safe — every write the suite performs lands in
 * the throwaway sandbox root.
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { prepareSandbox, SANDBOX_ROOT } from './sandbox.mjs';

prepareSandbox();
console.log(`[e2e] sandbox ready at ${SANDBOX_ROOT}`);

// Importing the sandbox copy boots the express server on API_PORT (3001).
await import(
  pathToFileURL(path.join(SANDBOX_ROOT, 'dashboard/server/api.mjs')).href
);
