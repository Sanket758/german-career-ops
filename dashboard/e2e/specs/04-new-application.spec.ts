import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';
import { fetchApplications, resetSandboxTracker } from '../helpers/sandbox';

/**
 * Feature: Create a new application
 *
 * Creating an application is the only write path exposed in the UI, so it
 * is also the highest-risk journey: it appends a row to applications.md.
 * The suite runs against the sandboxed tracker, never the real one.
 */
test.describe('Feature: Create a new application', () => {
  let dash: Dashboard;

  test.beforeEach(async ({ page }) => {
    resetSandboxTracker();
    dash = new Dashboard(page);
    await dash.open();
    await dash.openTab('Applications');
  });

  test.afterEach(() => {
    resetSandboxTracker();
  });

  test('keeps the save button disabled until company and role are filled', async () => {
    await dash.openNewApplication();

    const create = dash.newApplicationDialog.getByRole('button', {
      name: 'Create Application',
    });
    await expect(create).toBeDisabled();

    await dash.newApplicationDialog.getByLabel(/Company/).fill('E2E Test GmbH');
    await expect(create).toBeDisabled();

    await dash.newApplicationDialog.getByLabel(/Role/).fill('Test Engineer');
    await expect(create).toBeEnabled();
  });

  test('creates an application and shows it in the tracker', async () => {
    const company = 'E2E Test GmbH';
    const role = 'Senior Test Engineer';

    await dash.openNewApplication();
    await dash.newApplicationDialog.getByLabel(/Company/).fill(company);
    await dash.newApplicationDialog.getByLabel(/Role/).fill(role);
    await dash.newApplicationDialog.getByLabel(/Job URL/).fill(
      'https://jobs.example.com/e2e-test-gmbh',
    );
    await dash.newApplicationDialog
      .getByRole('button', { name: 'Create Application' })
      .click();

    // The modal closes and the tracker reloads.
    await expect(dash.newApplicationDialog).toHaveCount(0);

    // The new row is visible without a manual refresh.
    const newRow = dash.dataRows.filter({ hasText: company });
    await expect(newRow).toHaveCount(1);
    await expect(newRow.first()).toContainText(role);

    // The write actually reached the tracker.
    const rows = await fetchApplications();
    const created = rows.find((a) => a.company === company);
    expect(created).toBeDefined();
    expect(created?.role).toBe(role);
    expect(created?.status).toBe('Evaluated');
    // The URL is persisted as its own column, not folded into notes.
    expect(created?.job_url).toBe('https://jobs.example.com/e2e-test-gmbh');
    expect(created?.notes ?? '').not.toContain('https://jobs.example.com');
  });

  test('creates an application with a chosen initial status', async () => {
    const company = 'E2E Status GmbH';

    await dash.openNewApplication();
    await dash.newApplicationDialog.getByLabel(/Company/).fill(company);
    await dash.newApplicationDialog.getByLabel(/Role/).fill('Applied Engineer');
    await dash.newApplicationDialog
      .getByRole('button', { name: 'Applied', exact: true })
      .click();
    await dash.newApplicationDialog
      .getByRole('button', { name: 'Create Application' })
      .click();

    await expect(dash.newApplicationDialog).toHaveCount(0);

    const rows = await fetchApplications();
    expect(rows.find((a) => a.company === company)?.status).toBe('Applied');

    const newRow = dash.dataRows.filter({ hasText: company });
    await expect(newRow.first().locator('td').nth(6)).toContainText('Applied');
  });

  test('surfaces an API error when the write is rejected', async ({ page }) => {
    await page.route('**/api/applications', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Tracker write failed' }),
      }),
    );

    await dash.openNewApplication();
    await dash.newApplicationDialog.getByLabel(/Company/).fill('E2E Failure GmbH');
    await dash.newApplicationDialog.getByLabel(/Role/).fill('Nope Engineer');
    await dash.newApplicationDialog
      .getByRole('button', { name: 'Create Application' })
      .click();

    await expect(dash.newApplicationDialog.getByText('Tracker write failed')).toBeVisible();
    // The modal stays open so the data is not lost.
    await expect(dash.newApplicationDialog).toBeVisible();
  });

  test('closes the modal without creating anything', async () => {
    const before = await fetchApplications();

    await dash.openNewApplication();
    await dash.newApplicationDialog.getByLabel(/Company/).fill('E2E Discarded GmbH');
    await dash.newApplicationDialog.getByLabel(/Role/).fill('Discarded Engineer');
    await dash.newApplicationDialog.getByRole('button', { name: 'Cancel' }).click();

    await expect(dash.newApplicationDialog).toHaveCount(0);
    expect(await fetchApplications()).toHaveLength(before.length);
  });
});
