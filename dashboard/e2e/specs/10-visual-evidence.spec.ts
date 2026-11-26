import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';

/**
 * Feature: Visual evidence
 *
 * Captures a screenshot of every major view so a change to the dashboard can
 * be reviewed side by side. Not a pixel-diff suite — the PNGs are review
 * material that lands in dashboard/e2e/artifacts/screenshots/.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCREENSHOT_DIR = path.join(HERE, '..', 'artifacts', 'screenshots');

test.describe('Feature: Visual evidence', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test('captures every major view at desktop and phone width', async ({ page }) => {
    const dash = new Dashboard(page);
    await dash.open();

    const desktopViews: Array<[string, string]> = [
      ['Overview', 'overview'],
      ['Pipeline', 'pipeline'],
      ['Applications', 'applications'],
      ['Burn List', 'burn-list'],
      ['Generate', 'generate'],
      ['Settings', 'settings'],
    ];

    for (const [tab, slug] of desktopViews) {
      await dash.openTab(tab);
      await expect(dash.title).toBeVisible();
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `desktop-${slug}.png`),
        fullPage: true,
      });
    }

    // The create-application modal.
    await dash.openNewApplication();
    await expect(dash.newApplicationDialog).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'desktop-new-application-modal.png'),
    });
    await page.keyboard.press('Escape');

    // The detail modal.
    await dash.openTab('Applications');
    await dash.dataRows.first().click();
    await expect(dash.detailDialog).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'desktop-detail-modal.png'),
    });
    await page.keyboard.press('Escape');

    // Phone layout with the collapsed rail.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(dash.title).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'mobile-overview.png'),
      fullPage: true,
    });
  });
});
