import { expect, test } from '@playwright/test';

test('the queue sorts by the displayed score, pre-scores included', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Queue', level: 1 })).toBeVisible();
  await expect(page.getByText('At 4.0 or above')).toBeVisible();

  const rows = page.locator('.qrow');
  const first = rows.first();
  await expect(first).toContainText('Clera');
  await expect(first.locator('.qscore')).toContainText('4.5');
  await expect(first.locator('.qscore')).toContainText('pre-score');
  await expect(rows.nth(1)).toContainText('Bliq');

  expect(await rows.count()).toBeGreaterThan(10);
  expect(await page.locator('.ladder__dot').count()).toBeGreaterThan(0);
});

test('score tabs and search narrow the queue without losing the row', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: /^Apply/ }).click();
  await expect(page.locator('.qrow').first()).toContainText('Bliq');

  // Sunhat's surviving evaluation is 3.5 (Consider) after dedup collapsed
  // the older 4.0 report, so switch tabs before searching for it.
  await page.getByRole('tab', { name: /^Consider/ }).click();
  await page.getByRole('textbox', { name: 'Search postings' }).fill('sunhat');
  await expect(page.locator('.qrow')).toHaveCount(1);
  await expect(page.locator('.qrow').first()).toContainText('Sunhat');

  await page.getByRole('textbox', { name: 'Search postings' }).fill('no-such-role');
  await expect(page.getByText(/No roles match these filters/)).toBeVisible();
});
