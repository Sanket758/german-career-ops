import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';
import { fetchApplications, resetSandboxTracker } from '../helpers/sandbox';

/**
 * Feature: Application detail modal
 *
 * The detail modal is how a single application is inspected and how a
 * status transition is recorded back into the tracker.
 */
/** Company/role strings contain regex characters like parentheses. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test.describe('Feature: Application detail modal', () => {
  let dash: Dashboard;

  test.beforeEach(async ({ page }) => {
    // The status-change test writes to the tracker — start from a clean slate.
    resetSandboxTracker();
    dash = new Dashboard(page);
    await dash.open();
    await dash.openTab('Applications');
  });

  test.afterEach(() => {
    resetSandboxTracker();
  });

  test('opens the detail modal from a table row', async ({ page }) => {
    const apps = await fetchApplications();
    const target = apps.find((a) => a.status !== 'SKIP') ?? apps[0];

    await dash.dataRows.filter({ hasText: target.company }).first().click();

    const dialog = page.getByRole('dialog', {
      name: new RegExp(`${escapeRegExp(target.company)} — ${escapeRegExp(target.role)}`),
    });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: target.company })).toBeVisible();
    await expect(dialog).toContainText(target.role);
    await expect(dialog).toContainText(target.score);
    await expect(dialog).toContainText(`ID ${target.id}`);
    await expect(dialog).toContainText(target.status);
  });

  test('closes the modal with the Escape key', async ({ page }) => {
    const apps = await fetchApplications();
    const target = apps.find((a) => a.status !== 'SKIP') ?? apps[0];

    await dash.dataRows.filter({ hasText: target.company }).first().click();
    await expect(dash.detailDialog).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dash.detailDialog).toHaveCount(0);
  });

  test('persists a status change to the tracker', async () => {
    const apps = await fetchApplications();
    const target = apps.find((a) => a.status === 'Evaluated') ?? apps[0];
    const nextStatus = target.status === 'Interview' ? 'Offer' : 'Interview';

    await dash.dataRows.filter({ hasText: target.company }).first().click();

    const dialog = dash.detailDialog;
    await expect(dialog).toBeVisible();

    // Open the status dropdown (the trigger mirrors the current status).
    await dialog.getByRole('button', { name: target.status, exact: true }).first().click();
    await dialog.getByRole('button', { name: nextStatus, exact: true }).click();

    // Optimistic UI update.
    await expect(dialog.getByRole('button', { name: nextStatus, exact: true }).first()).toBeVisible();

    // The change reached the tracker on disk.
    await expect
      .poll(async () => {
        const rows = await fetchApplications();
        return rows.find((a) => a.id === target.id)?.status;
      }, { timeout: 10_000 })
      .toBe(nextStatus);
  });

  test('shows the notes of the selected application', async () => {
    const apps = await fetchApplications();
    const target = apps.find((a) => (a.notes ?? '').length > 20) ?? apps[0];

    await dash.dataRows.filter({ hasText: target.company }).first().click();

    const dialog = dash.detailDialog;
    await expect(dialog).toBeVisible();
    if ((target.notes ?? '').length > 0) {
      await expect(dialog).toContainText(target.notes.slice(0, 40));
    } else {
      await expect(dialog).toContainText('No notes added.');
    }
  });

  test('reports an error when the status update cannot be persisted', async ({
    page,
  }) => {
    const apps = await fetchApplications();
    const target = apps.find((a) => a.status === 'Evaluated') ?? apps[0];

    // Simulate a failing tracker write.
    await page.route('**/api/applications/*', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Tracker write failed' }),
      }),
    );

    await dash.dataRows.filter({ hasText: target.company }).first().click();

    const dialog = dash.detailDialog;
    await dialog.getByRole('button', { name: target.status, exact: true }).first().click();
    await dialog.getByRole('button', { name: 'Interview', exact: true }).click();

    await expect(dialog.getByText('Tracker write failed')).toBeVisible();
  });
});
