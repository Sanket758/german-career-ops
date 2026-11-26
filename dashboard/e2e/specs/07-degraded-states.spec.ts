import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';

/**
 * Feature: Degraded and empty states
 *
 * The dashboard renders demo data when the API cannot be reached. That
 * fallback is a safety net for the user, but it must never be mistaken for
 * live data — hence the explicit DEMO indicator and the offline banner.
 */
test.describe('Feature: Degraded and empty states', () => {
  test('falls back to demo data when the API is unreachable', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.route('**/api/**', (route) => route.abort());

    const dash = new Dashboard(page);
    await dash.open({ expectLive: false });

    await expect(dash.demoPill).toBeVisible();
    await expect(dash.demoPill).toContainText('DEMO');
    await expect(dash.offlineBanner).toBeVisible();
    await expect(dash.livePill).toHaveCount(0);

    // Demo rows are rendered instead of an empty table — and the shell must
    // survive the switch (regression: an unmapped demo status used to throw
    // inside ApplicationTable and white-screen the whole dashboard).
    await dash.openTab('Applications');
    await expect(dash.dataRows.first()).toBeVisible();
    await expect(dash.page.locator('main h2')).toHaveText('All Applications');
    expect(pageErrors).toEqual([]);
  });

  test('shows the empty state when the tracker holds no applications', async ({
    page,
  }) => {
    await page.route('**/api/applications', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ applications: [] }),
      }),
    );

    const dash = new Dashboard(page);
    await dash.open();
    await dash.openTab('Applications');

    await expect(dash.dataRows).toHaveCount(0);
    await expect(dash.page.getByText('No applications found')).toBeVisible();
    await expect(dash.shownCounter).toHaveText('0 / 0 shown');

    // The overview metrics agree with the empty tracker.
    await dash.openTab('Overview');
    await expect(dash.metricValue('All applications')).toHaveText('0');
    await expect(dash.metricValue('In pipeline')).toHaveText('0');
  });

  test('keeps the shell usable when the API returns a server error', async ({
    page,
  }) => {
    await page.route('**/api/applications', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'boom' }),
      }),
    );

    const dash = new Dashboard(page);
    await dash.open();
    await dash.openTab('Applications');

    // A failed payload degrades to an empty list, but the app must not crash.
    await expect(dash.dataRows).toHaveCount(0);
    await expect(dash.page.getByText('No applications found')).toBeVisible();
    await expect(dash.title).toHaveText('All Applications');
  });

  test('reports an error when creating an application fails', async ({ page }) => {
    await page.route('**/api/applications', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Service unavailable' }),
      }),
    );

    const dash = new Dashboard(page);
    await dash.open();
    await dash.openNewApplication();

    await dash.newApplicationDialog.getByLabel(/Company/).fill('Down GmbH');
    await dash.newApplicationDialog.getByLabel(/Role/).fill('Down Engineer');
    await dash.newApplicationDialog
      .getByRole('button', { name: 'Create Application' })
      .click();

    await expect(
      dash.newApplicationDialog.getByText('Service unavailable'),
    ).toBeVisible();
  });
});
