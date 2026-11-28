import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for the JobTrackr dashboard E2E suite.
 *
 * Two servers are started:
 *   1. the dashboard API, booted from a throwaway sandbox root so writes
 *      never touch the real data/applications.md tracker
 *   2. the Vite dev server that serves the React app under test
 *
 * Run with:  npm run test:e2e          (from dashboard/)
 * Artifacts: dashboard/e2e/artifacts/
 */
const API_PORT = process.env.E2E_API_PORT || '3102';
const API_BASE = `http://127.0.0.1:${API_PORT}`;

export default defineConfig({
  testDir: './e2e/specs',
  outputDir: './e2e/artifacts/test-results',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: [
    ['list'],
    ['html', { outputFolder: './e2e/artifacts/html-report', open: 'never' }],
    ['junit', { outputFile: './e2e/artifacts/junit.xml' }],
  ],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    video: 'on',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 20_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: [
    {
      command: 'node e2e/scripts/sandbox-api.mjs',
      url: `${API_BASE}/api/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { API_PORT },
    },
    {
      command: 'npx vite --port 5173 --strictPort',
      url: 'http://localhost:5173',
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: { VITE_DASHBOARD_API_URL: API_BASE },
    },
  ],
});
