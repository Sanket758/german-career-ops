import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';
import { fetchApplications, type RawApplication } from '../helpers/sandbox';

/**
 * Feature: Pipeline board (kanban)
 *
 * The pipeline board is the visual funnel of the tracker — every stage must
 * carry exactly the applications the API reports for that status.
 */
/** Company names can contain regex characters (e.g. "Searchability®"). */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test.describe('Feature: Pipeline board', () => {
  let dash: Dashboard;
  let apps: RawApplication[];

  test.beforeEach(async ({ page }) => {
    dash = new Dashboard(page);
    await dash.open();
    apps = await fetchApplications();
    await dash.openTab('Pipeline');
  });

  test('renders one column per visible stage', async () => {
    // SKIP is hidden by default, Discarded and Rejected stay visible.
    await expect(dash.page.getByText('7 stages')).toBeVisible();

    const visible = apps.filter((a) => a.status !== 'SKIP');
    await expect(dash.page.getByText(`${visible.length} cards`)).toBeVisible();

    for (const stage of ['Evaluated', 'Applied', 'Interview', 'Rejected']) {
      await expect(dash.pipelineColumn(stage)).toBeVisible();
    }
    await expect(dash.pipelineColumn('SKIP')).toHaveCount(0);
  });

  test('places every application in its status column', async () => {
    for (const stage of ['Evaluated', 'Applied', 'Responded', 'Interview', 'Offer']) {
      const expected = apps.filter((a) => a.status === stage);
      if (expected.length === 0) continue;
      await expect(dash.pipelineCards(stage)).toHaveCount(expected.length);
    }
  });

  test('opens the detail modal from a pipeline card', async ({ page }) => {
    const stage = ['Evaluated', 'Applied', 'Responded', 'Interview', 'Offer'].find(
      (s) => apps.some((a) => a.status === s),
    );
    test.skip(!stage, 'tracker has no populated stage');

    const card = dash.pipelineCards(stage!).first();
    const company = (await card.locator('p').first().innerText()).trim();

    await card.click();

    const dialog = page.getByRole('dialog', { name: new RegExp(escapeRegExp(company)) });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: company })).toBeVisible();
  });

  test('respects the sidebar Show Skipped switch on the board', async () => {
    const skipped = apps.filter((a) => a.status === 'SKIP');
    test.skip(skipped.length === 0, 'tracker has no SKIP rows');

    // The board now consumes the shared SidebarConfig (App.tsx wires `config`):
    // SKIP is hidden by default and appears when the sidebar toggle is on.
    await expect(dash.pipelineColumn('SKIP')).toHaveCount(0);
    await expect(dash.page.getByText('7 stages')).toBeVisible();
    await dash.toggle('Show Skipped').click();
    await expect(dash.pipelineColumn('SKIP')).toBeVisible();
    await expect(dash.page.getByText('8 stages')).toBeVisible();
  });
});
