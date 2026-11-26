import { expect, test } from '@playwright/test';

import { Dashboard } from '../helpers/dashboard';
import { API_BASE } from '../helpers/sandbox';

/**
 * Feature: Burn list
 *
 * The burn list blocks companies that rejected the candidate. The seeded
 * sandbox covers all three cooldown states.
 */

/** Days-left as the dashboard computes it (local midnight anchors). */
function expectedDaysLeft(reapplyIso: string): number {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const [y, m, d] = reapplyIso.split('-').map(Number);
  const reapply = new Date(y, m - 1, d).getTime();
  return Math.ceil((reapply - startOfToday) / 86_400_000);
}

interface BurnListEntry {
  company: string;
  rejection_date: string;
  role: string;
  reason: string;
  earliest_reapply: string;
}

async function fetchBurnList(): Promise<BurnListEntry[]> {
  const res = await fetch(`${API_BASE}/api/burn-list`);
  const body = (await res.json()) as { entries?: BurnListEntry[] };
  return body.entries ?? [];
}

test.describe('Feature: Burn list', () => {
  let dash: Dashboard;

  test.beforeEach(async ({ page }) => {
    dash = new Dashboard(page);
    await dash.open();
    await dash.openTab('Burn List');
  });

  test('summarises burned companies by cooldown state', async () => {
    const entries = await fetchBurnList();
    const inCooldown = entries.filter(
      (e) => expectedDaysLeft(e.earliest_reapply) > 0,
    ).length;

    // The tile label sits in a nested div; its value is the following sibling
    // span of that wrapper.
    const tileValue = (label: string) =>
      dash.page
        .getByText(label, { exact: true })
        .locator('xpath=../following-sibling::span[1]');

    await expect(tileValue('Total burned')).toHaveText(
      String(entries.length).padStart(2, '0'),
    );
    await expect(tileValue('In cooldown')).toHaveText(
      String(inCooldown).padStart(2, '0'),
    );
    await expect(tileValue('Reapply ready')).toHaveText(
      String(entries.length - inCooldown).padStart(2, '0'),
    );
  });

  test('lists the burned companies with their countdown', async () => {
    const entries = await fetchBurnList();

    for (const entry of entries) {
      await expect(dash.page.getByText(entry.company, { exact: true })).toBeVisible();
    }

    // Countdown matches the seeded reapply dates (DST-safe: computed, not hardcoded).
    const blocked = entries.find(
      (e) => expectedDaysLeft(e.earliest_reapply) > 30,
    );
    const warming = entries.find((e) => {
      const d = expectedDaysLeft(e.earliest_reapply);
      return d > 0 && d <= 30;
    });
    const ready = entries.find((e) => expectedDaysLeft(e.earliest_reapply) <= 0);

    if (blocked) {
      await expect(dash.page.getByText(`${expectedDaysLeft(blocked.earliest_reapply)}D`)).toBeVisible();
      await expect(dash.page.getByText('Deep cooldown')).toBeVisible();
    }
    if (warming) {
      await expect(dash.page.getByText(`${expectedDaysLeft(warming.earliest_reapply)}D`)).toBeVisible();
      await expect(dash.page.getByText('Warming up')).toBeVisible();
    }
    if (ready) {
      await expect(dash.page.getByText('NOW')).toBeVisible();
      await expect(dash.page.getByText('Reapply window open')).toBeVisible();
    }
  });

  test('filters to companies whose reapply window is open', async () => {
    const entries = await fetchBurnList();
    const ready = entries.filter((e) => expectedDaysLeft(e.earliest_reapply) <= 0);

    // The filter label and its count are separate elements, so the accessible
    // name has no whitespace between them ("Ready1").
    await dash.page
      .getByRole('button', { name: new RegExp(`^Ready\\s*${ready.length}$`) })
      .click();

    for (const entry of ready) {
      await expect(dash.page.getByText(entry.company, { exact: true })).toBeVisible();
    }
    for (const entry of entries.filter((e) => !ready.includes(e))) {
      await expect(dash.page.getByText(entry.company, { exact: true })).toHaveCount(0);
    }
  });

  test('filters to companies still in cooldown', async () => {
    const entries = await fetchBurnList();
    const cooling = entries.filter((e) => expectedDaysLeft(e.earliest_reapply) > 0);

    await dash.page
      .getByRole('button', { name: new RegExp(`^Cooldown\\s*${cooling.length}$`) })
      .click();

    for (const entry of cooling) {
      await expect(dash.page.getByText(entry.company, { exact: true })).toBeVisible();
    }
    for (const entry of entries.filter((e) => !cooling.includes(e))) {
      await expect(dash.page.getByText(entry.company, { exact: true })).toHaveCount(0);
    }
  });
});
