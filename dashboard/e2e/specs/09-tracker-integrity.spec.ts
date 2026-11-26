import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';
import { appendTrackerRow, resetSandboxTracker } from '../helpers/sandbox';

/**
 * Feature: Tracker integrity
 *
 * applications.md is a hand-edited markdown table. The dashboard has to
 * survive rows that do not match the canonical contract — a status outside
 * the 8 canonical values, a missing score, or a broken report link.
 */
test.describe('Feature: Tracker integrity', () => {
  let dash: Dashboard;

  test.beforeEach(async ({ page }) => {
    resetSandboxTracker();
    dash = new Dashboard(page);
  });

  test.afterEach(() => {
    resetSandboxTracker();
  });

  test('renders a row whose status is outside the canonical set', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    appendTrackerRow(
      '| 9001 | 2026-10-20 | Oddity GmbH | Weird Status Role | 3.0/5 | In Progress | ❌ | N/A | hand-edited row |',
    );

    await dash.open();
    await dash.openTab('Applications');

    // The table renders and the shell survives.
    await expect(dash.dataRows.filter({ hasText: 'Oddity GmbH' })).toHaveCount(1);
    await expect(dash.page.locator('main h2')).toHaveText('All Applications');
    expect(pageErrors).toEqual([]);
  });

  test('renders a row with a missing score', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    // The shared tracker-store parser keeps empty cells in place, so an
    // empty score column no longer shifts "Applied" into the PDF column.
    appendTrackerRow(
      '| 9002 | 2026-10-20 | Score-less GmbH | No Score Role |  | Applied | ❌ | N/A | no score |',
    );

    await dash.open();
    await dash.openTab('Applications');

    const row = dash.dataRows.filter({ hasText: 'Score-less GmbH' });
    await expect(row).toHaveCount(1);
    await expect(row.first().locator('td').nth(6)).toContainText('Applied');
    expect(pageErrors).toEqual([]);
  });

  test('renders a row whose report link is missing', async () => {
    appendTrackerRow(
      '| 9003 | 2026-10-20 | Report-less GmbH | No Report Role | 4.1/5 | Evaluated | ❌ | N/A | no report |',
    );

    await dash.open();
    await dash.openTab('Applications');

    await expect(
      dash.dataRows.filter({ hasText: 'Report-less GmbH' }),
    ).toHaveCount(1);
  });
});
