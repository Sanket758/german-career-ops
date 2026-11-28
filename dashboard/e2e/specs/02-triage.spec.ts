import { expect, test } from '@playwright/test';
import { fetchApplications, resetSandboxTracker } from '../helpers/sandbox';

test.beforeEach(() => {
  resetSandboxTracker();
});

test('mark applied writes one canonical tracker row', async ({ page }) => {
  await page.goto('/');
  await page.locator('.qrow').filter({ hasText: 'Bliq' }).first().click();

  const drawer = page.getByRole('complementary');
  await expect(drawer).toContainText('Autonomous Driving Engineer');
  await drawer.getByRole('button', { name: 'Mark applied' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Bliq' })).toBeVisible();

  const rows = await fetchApplications();
  const row = rows.find((item) => item.company === 'Bliq');
  expect(row?.status).toBe('Applied');
  expect(row?.report).toContain('reports/001-bliq-2026-11-26.md');
  expect(row?.job_url).toContain('bliq.jobs.personio.com');
});

test('the status dropdown records not relevant as SKIP with a reason', async ({ page }) => {
  await page.goto('/');
  await page.locator('.qrow').filter({ hasText: 'Sunhat' }).first().click();

  const drawer = page.getByRole('complementary');
  await drawer.getByRole('button', { name: 'Not relevant' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Sunhat' })).toBeVisible();

  const rows = await fetchApplications();
  const row = rows.find((item) => item.company === 'Sunhat');
  expect(row?.status).toBe('SKIP');
  expect(row?.notes).toContain('Not relevant');
});

test('the drawer shows the report and the pre-score breakdown', async ({ page }) => {
  await page.goto('/');
  await page.locator('.qrow').filter({ hasText: 'Bliq' }).first().click();

  const drawer = page.getByRole('complementary');
  await expect(drawer.getByText('Pre-score breakdown')).toBeVisible();
  await expect(drawer.getByText('Gaps worth naming')).toBeVisible();

  await drawer.getByRole('button', { name: /Full evaluation/ }).click();
  await expect(drawer.locator('.md')).toContainText('Pre-score (deterministic)');
});

test('a second status change updates the same row', async ({ page }) => {
  await page.goto('/');
  await page.locator('.qrow').filter({ hasText: 'Bliq' }).first().click();
  const drawer = page.getByRole('complementary');
  await drawer.getByRole('button', { name: 'Mark applied' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Bliq' })).toBeVisible();

  await drawer.getByRole('button', { name: /Applied/ }).click();
  await drawer.getByRole('menuitem', { name: /Interview/ }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Interview' })).toBeVisible();

  const rows = (await fetchApplications()).filter((item) => item.company === 'Bliq');
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe('Interview');
});
