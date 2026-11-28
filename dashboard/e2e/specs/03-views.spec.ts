import { expect, test } from '@playwright/test';

test('the rail reaches the tracker, scans and profile', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: 'Applications' }).click();
  await expect(page.getByRole('heading', { name: 'Applications', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Sent/ })).toBeVisible();
  await expect(page.locator('.qrow').first()).toBeVisible();

  await page.getByRole('button', { name: 'Scans' }).click();
  await expect(page.getByRole('heading', { name: 'Scans', level: 1 })).toBeVisible();
  await expect(page.getByText('Awaiting evaluation')).toBeVisible();

  await page.getByRole('button', { name: 'Profile' }).click();
  await expect(page.getByRole('heading', { name: 'Profile', level: 1 })).toBeVisible();
  await expect(page.getByText('Candidate')).toBeVisible();
});

test('the workflow panel defaults to dry-run and requires a run id for later phases', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Scans' }).click();

  const dryRun = page.getByLabel('Dry run');
  const run = page.getByRole('button', { name: 'Run phase' });
  await expect(dryRun).toBeChecked();
  await expect(run).toBeEnabled();

  await page.getByRole('combobox', { name: 'Phase' }).selectOption('status');
  await expect(run).toBeDisabled();
  await page.getByLabel('Run ID').fill('2026-11-28-check');
  await expect(run).toBeEnabled();
  await expect(dryRun).toBeChecked();
});
