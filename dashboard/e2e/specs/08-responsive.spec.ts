import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';

/**
 * Feature: Responsive layout
 *
 * The rail auto-collapses below 768px so the header keeps a usable width on
 * phones. The collapsed rail must stay navigable and must not cover the
 * main content.
 */
test.describe('Feature: Responsive layout', () => {
  test('collapses the sidebar on a phone viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const dash = new Dashboard(page);
    await dash.open();

    await expect(dash.sidebar).toHaveCSS('width', '64px');
    await expect(dash.page.locator('main')).toHaveCSS('margin-left', '64px');
    await expect(dash.page.locator('header')).toHaveCSS('left', '64px');
  });

  test('keeps the collapsed rail navigable on a phone viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const dash = new Dashboard(page);
    await dash.open();

    // Collapsed nav buttons expose their label through the title attribute.
    await dash.sidebar.getByTitle('Applications').click();
    await expect(dash.title).toHaveText('All Applications');

    await dash.sidebar.getByTitle('Pipeline').click();
    await expect(dash.title).toHaveText('Application Pipeline');
  });

  test('expands the rail again on a phone viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const dash = new Dashboard(page);
    await dash.open();

    await dash.page.getByTitle('Expand sidebar').click();
    await expect(dash.sidebar).toHaveCSS('width', '288px');
    await expect(dash.page.locator('main')).toHaveCSS('margin-left', '288px');
  });

  test('keeps the full rail on a tablet viewport', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });

    const dash = new Dashboard(page);
    await dash.open();

    await expect(dash.sidebar).toHaveCSS('width', '288px');
    await expect(dash.page.locator('main')).toHaveCSS('margin-left', '288px');
  });

  test('reflows to a single column on a phone viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const dash = new Dashboard(page);
    await dash.open();
    // On phones the header tab labels are hidden — the collapsed rail keeps
    // the navigation reachable through its title attributes.
    await dash.sidebar.getByTitle('Applications').click();
    await expect(dash.title).toHaveText('All Applications');

    const table = dash.table;
    await expect(table).toBeVisible();

    // The table keeps its 9 columns but lives in a horizontal scroll
    // container, so the page itself never scrolls sideways.
    const overflow = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(overflow.document).toBeLessThanOrEqual(overflow.viewport);
    await expect(table.locator('xpath=..')).toHaveCSS('overflow-x', 'auto');
  });
});
