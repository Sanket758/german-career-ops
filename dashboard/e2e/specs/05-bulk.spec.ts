import { expect, test } from '@playwright/test';
import { fetchApplications, resetSandboxTracker } from '../helpers/sandbox';

test.beforeEach(() => {
  resetSandboxTracker();
});

test('bulk selection marks several roles applied in one confirmed pass', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Select', exact: true }).click();

  await page.locator('.qrow').filter({ hasText: 'Bliq' }).first().click();
  await page.locator('.qrow').filter({ hasText: 'Sunhat' }).first().click();

  const bar = page.getByRole('region', { name: 'Bulk triage' });
  await expect(bar).toContainText('2 selected');
  await bar.getByRole('button', { name: 'Mark applied' }).click();
  await expect(bar).toContainText('Apply Mark applied to 2 postings?');
  await bar.getByRole('button', { name: 'Apply to 2' }).click();

  await expect(page.locator('.toast').filter({ hasText: '2 marked Applied' })).toBeVisible();

  const rows = await fetchApplications();
  const bliq = rows.filter((row) => row.company === 'Bliq');
  const sunhat = rows.filter((row) => row.company === 'Sunhat');
  expect(bliq).toHaveLength(1);
  expect(sunhat).toHaveLength(1);
  expect(bliq[0].status).toBe('Applied');
  expect(sunhat[0].status).toBe('Applied');
});

test('the profile exposes an agent-readable diagnostics bundle', async ({ page }) => {
  await page.goto('/#/profile');
  await expect(page.getByText('Diagnostics for the agent')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy AI debug bundle' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh diagnostics' })).toBeVisible();
  await expect(page.getByText('Latest jobs')).toBeVisible();
});
