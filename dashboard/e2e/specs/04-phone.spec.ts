import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

test('the phone keeps the queue usable and folds navigation to the bottom', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Queue', level: 1 })).toBeVisible();

  const rail = await page.locator('.rail').boundingBox();
  expect(rail?.y ?? 0).toBeGreaterThan(700);

  await page.locator('.qrow').first().click();
  const drawer = page.getByRole('complementary');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Close details' })).toBeVisible();

  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflows).toBe(false);
});
