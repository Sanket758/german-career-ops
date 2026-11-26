import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';
import { fetchApplications } from '../helpers/sandbox';

/**
 * Feature: Dashboard shell and navigation
 *
 * The shell is the entry point for every other journey — if the API probe,
 * the metric readouts or the tab rail break, nothing downstream works.
 */
test.describe('Feature: Dashboard shell and navigation', () => {
  let dash: Dashboard;

  test.beforeEach(async ({ page }) => {
    dash = new Dashboard(page);
    await dash.open();
  });

  test('connects to the career-ops API and reports a live connection', async () => {
    await expect(dash.livePill).toBeVisible();
    await expect(dash.livePill).toContainText('LIVE');
    await expect(dash.demoPill).toHaveCount(0);
    await expect(dash.offlineBanner).toHaveCount(0);
  });

  test('metric cards agree with the tracker served by the API', async () => {
    const apps = await fetchApplications();
    expect(apps.length).toBeGreaterThan(0);

    await expect(dash.metricValue('All applications')).toHaveText(
      String(apps.length),
    );

    const inactive = apps.filter((a) =>
      ['Rejected', 'Discarded', 'SKIP'].includes(a.status),
    ).length;
    await expect(dash.metricValue('In pipeline')).toHaveText(
      String(apps.length - inactive),
    );
  });

  test('navigates to every primary tab from the header rail', async () => {
    const tabs: Array<[string, string]> = [
      ['Overview', 'Dashboard Overview'],
      ['Pipeline', 'Application Pipeline'],
      ['Applications', 'All Applications'],
      ['Burn List', 'Burn List'],
      ['Generate', 'Generate Documents'],
      ['Settings', 'Settings'],
    ];

    for (const [tab, heading] of tabs) {
      await dash.openTab(tab);
      await expect(dash.title).toHaveText(heading);
      await expect(dash.headerNav.getByRole('button', { name: tab })).toHaveAttribute(
        'aria-current',
        'page',
      );
    }
  });

  test('navigates between tabs from the sidebar rail', async () => {
    await dash.openSidebarTab('Applications');
    await expect(dash.title).toHaveText('All Applications');

    await dash.openSidebarTab('Pipeline');
    await expect(dash.title).toHaveText('Application Pipeline');

    await dash.openSidebarTab('Overview');
    await expect(dash.title).toHaveText('Dashboard Overview');
  });

  test('collapses and expands the sidebar rail', async () => {
    await expect(dash.sidebar).toHaveCSS('width', '288px');

    await dash.page.getByTitle('Collapse sidebar').click();
    await expect(dash.sidebar).toHaveCSS('width', '64px');
    await expect(dash.page.getByTitle('Expand sidebar')).toBeVisible();

    await dash.page.getByTitle('Expand sidebar').click();
    await expect(dash.sidebar).toHaveCSS('width', '288px');
  });

  test('keeps the header search reachable with the keyboard shortcut', async () => {
    await dash.page.keyboard.press('Control+k');
    await expect(dash.searchInput).toBeFocused();
  });
});
