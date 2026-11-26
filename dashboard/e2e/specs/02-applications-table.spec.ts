import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';
import { fetchApplications, type RawApplication } from '../helpers/sandbox';

/**
 * Feature: Applications table
 *
 * The table is the working surface of the tracker: filtering, searching and
 * sorting all have to agree with the data the API serves.
 */

/** Rows hidden by the default sidebar configuration (SKIP is off by default). */
const DEFAULT_HIDDEN = ['SKIP'];

function visibleByDefault(apps: RawApplication[]): RawApplication[] {
  return apps.filter((a) => !DEFAULT_HIDDEN.includes(a.status));
}

/** The search box matches company, role AND notes (case-insensitive). */
function matchesQuery(app: RawApplication, query: string): boolean {
  const q = query.toLowerCase();
  return (
    app.company.toLowerCase().includes(q) ||
    app.role.toLowerCase().includes(q) ||
    (app.notes ?? '').toLowerCase().includes(q)
  );
}

test.describe('Feature: Applications table', () => {
  let dash: Dashboard;
  let apps: RawApplication[];

  test.beforeEach(async ({ page }) => {
    dash = new Dashboard(page);
    await dash.open();
    apps = await fetchApplications();
    await dash.openTab('Applications');
  });

  test('lists every tracked application that is not filtered out', async () => {
    const expected = visibleByDefault(apps);
    await expect(dash.dataRows).toHaveCount(expected.length);
    await expect(dash.shownCounter).toHaveText(
      `${expected.length} / ${apps.length} shown`,
    );

    // A known row from the tracker must be present with its company name.
    const sample = expected[0];
    await expect(
      dash.dataRows.filter({ hasText: sample.company }).first(),
    ).toBeVisible();
  });

  test('filters rows by status chip', async () => {
    const applied = visibleByDefault(apps).filter((a) => a.status === 'Applied');
    test.skip(applied.length === 0, 'tracker has no Applied rows');

    await dash.filterChip('Applied').click();

    await expect(dash.dataRows).toHaveCount(applied.length);
    await expect(dash.shownCounter).toHaveText(
      `${applied.length} / ${apps.length} shown`,
    );

    // Every visible row carries the Applied status badge (7th column).
    for (const row of await dash.dataRows.all()) {
      await expect(row.locator('td').nth(6)).toContainText('Applied');
    }
  });

  test('filters rows by search query', async () => {
    const query = apps[0].company;
    const expected = visibleByDefault(apps).filter((a) =>
      matchesQuery(a, query),
    );

    await dash.searchInput.fill(query);

    await expect(dash.dataRows).toHaveCount(expected.length);
    await expect(dash.page.getByText(`filter: “${query}”`)).toBeVisible();
  });

  test('shows the empty state when a search matches nothing', async () => {
    await dash.searchInput.fill('zzz-no-such-company-xyz');

    await expect(dash.dataRows).toHaveCount(0);
    await expect(dash.page.getByText('No applications found')).toBeVisible();
    await expect(dash.shownCounter).toHaveText(`0 / ${apps.length} shown`);
  });

  test('sorts by company in both directions', async () => {
    const sorted = [...visibleByDefault(apps)].sort((a, b) =>
      a.company.localeCompare(b.company),
    );

    const companyHeader = dash.table.getByRole('button', { name: 'Company' });
    const firstCompany = () => dash.dataRows.first().locator('td').nth(1);

    // First click on a new sort key sorts descending.
    await companyHeader.click();
    await expect(firstCompany()).toHaveText(sorted[sorted.length - 1].company);

    // Second click flips to ascending.
    await companyHeader.click();
    await expect(firstCompany()).toHaveText(sorted[0].company);
  });

  test('hides rejected rows when the sidebar toggle is switched off', async () => {
    const rejected = visibleByDefault(apps).filter((a) => a.status === 'Rejected');

    await expect(dash.toggle('Show Rejected')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await dash.toggle('Show Rejected').click();

    await expect(dash.toggle('Show Rejected')).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(dash.dataRows).toHaveCount(
      visibleByDefault(apps).length - rejected.length,
    );
  });

  test('reveals skipped rows when the sidebar toggle is switched on', async () => {
    const skipped = apps.filter((a) => a.status === 'SKIP');
    test.skip(skipped.length === 0, 'tracker has no SKIP rows');

    await expect(dash.dataRows).toHaveCount(visibleByDefault(apps).length);

    await dash.toggle('Show Skipped').click();

    await expect(dash.dataRows).toHaveCount(apps.length);
    await expect(
      dash.dataRows.filter({ hasText: skipped[0].company }).first(),
    ).toBeVisible();
  });
});
