import { expect, test } from '@playwright/test';

test('the queue ranks evaluated roles, not pre-scores', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Queue', level: 1 })).toBeVisible();
  await expect(page.getByText('At 4.0 or above')).toBeVisible();

  const first = page.locator('.qrow').first();
  await expect(first).toContainText('Bliq');
  await expect(first.locator('.qscore')).toContainText('4.3');
  await expect(first.locator('.qscore')).toContainText('Apply');

  expect(await page.locator('.qrow').count()).toBeGreaterThan(10);
  expect(await page.locator('.ladder__dot').count()).toBeGreaterThan(0);
});

test('score tabs and search narrow the queue without losing the row', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: /^Apply/ }).click();
  await expect(page.locator('.qrow').first()).toContainText('Bliq');

  await page.getByRole('textbox', { name: 'Search postings' }).fill('sunhat');
  await expect(page.locator('.qrow')).toHaveCount(1);
  await expect(page.locator('.qrow').first()).toContainText('Sunhat');

  await page.getByRole('textbox', { name: 'Search postings' }).fill('no-such-role');
  await expect(page.getByText(/No roles match these filters/)).toBeVisible();
});
