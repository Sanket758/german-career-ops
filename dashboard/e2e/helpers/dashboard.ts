import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Page object for the JobTrackr dashboard.
 *
 * The app ships no data-testid attributes, so every locator here is built
 * from roles, accessible names or stable text — never from Tailwind classes.
 */
export class Dashboard {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  // ── Shell ────────────────────────────────────────────────────────────────

  /** The h2 page title (changes with the active tab). */
  get title(): Locator {
    return this.page.locator('main h2').first();
  }

  /** Sidebar rail. */
  get sidebar(): Locator {
    return this.page.locator('aside').first();
  }

  /** Header navigation rail. */
  get headerNav(): Locator {
    return this.page.locator('nav[aria-label="Primary navigation"]');
  }

  /** Connection pill — "LIVE" when the API answers, "DEMO" when it does not. */
  get livePill(): Locator {
    return this.page.locator('[title="Connected to career-ops API"]');
  }

  get demoPill(): Locator {
    return this.page.locator('[title*="API offline"]');
  }

  /** Banner shown when the API is unreachable. */
  get offlineBanner(): Locator {
    return this.page.getByText(/API server offline/i);
  }

  /** Open the app and wait until the API health probe has resolved. */
  async open(options: { expectLive?: boolean } = {}): Promise<void> {
    const { expectLive = true } = options;
    await this.page.goto('/');
    await expect(this.title).toBeVisible();
    if (expectLive) {
      await expect(this.livePill).toBeVisible();
      await expect(this.offlineBanner).toHaveCount(0);
    }
  }

  // ── Navigation ───────────────────────────────────────────────────────────

  /** Click a header tab by its visible label. */
  async openTab(label: string): Promise<void> {
    await this.headerNav.getByRole('button', { name: label }).click();
  }

  /** Click a sidebar nav entry by its visible label. */
  async openSidebarTab(label: string): Promise<void> {
    await this.sidebar.getByRole('button', { name: label, exact: true }).click();
  }

  // ── Metric cards ─────────────────────────────────────────────────────────

  /**
   * Locate an overview metric card by its unique subtitle
   * ("All applications", "In pipeline", …). Substrings avoid the numeric
   * value, which changes with the tracker contents.
   */
  metricCard(subtitle: string): Locator {
    return this.page
      .locator('div[class*="rounded-panel"]')
      .filter({ hasText: subtitle })
      .first();
  }

  /** Numeric value of a metric card. */
  metricValue(subtitle: string): Locator {
    return this.metricCard(subtitle).locator('div[class*="text-[26px]"]');
  }

  // ── Applications table ───────────────────────────────────────────────────

  get table(): Locator {
    return this.page.locator('table');
  }

  get tableRows(): Locator {
    return this.page.locator('table tbody tr');
  }

  /**
   * Data rows only — the "no applications found" placeholder is a <tr> with a
   * single colspan cell, so it is excluded explicitly.
   */
  get dataRows(): Locator {
    return this.page.locator('table tbody tr:has(td):not(:has(td[colspan]))');
  }

  /** "N / M shown" counter in the table panel header. */
  get shownCounter(): Locator {
    return this.page.getByText(/\d+\s*\/\s*\d+\s+shown/i);
  }

  /** Status filter chip, e.g. "Applied (12)". */
  filterChip(label: string): Locator {
    return this.page.getByRole('button', { name: new RegExp(`^${label}\\s*\\(`) });
  }

  /** Header search box (only rendered at ≥1280px). */
  get searchInput(): Locator {
    return this.page.getByPlaceholder('Search companies, roles…');
  }

  /** Sidebar display toggle, e.g. "Show Rejected". */
  toggle(label: string): Locator {
    return this.sidebar.getByRole('switch', { name: label });
  }

  // ── Modals ───────────────────────────────────────────────────────────────

  get newApplicationDialog(): Locator {
    return this.page.getByRole('dialog', { name: 'New Application' });
  }

  get detailDialog(): Locator {
    return this.page.getByRole('dialog');
  }

  /** Open the "New Application" modal. */
  async openNewApplication(): Promise<void> {
    await this.page.getByRole('button', { name: /New Application/ }).click();
    await expect(this.newApplicationDialog).toBeVisible();
  }

  // ── Pipeline board ───────────────────────────────────────────────────────

  /** A kanban column for the given status. */
  pipelineColumn(status: string): Locator {
    return this.page
      .locator('section')
      .filter({ has: this.page.locator('span', { hasText: new RegExp(`^${status}$`) }) })
      .first();
  }

  /** Cards inside a kanban column. */
  pipelineCards(status: string): Locator {
    return this.pipelineColumn(status).locator('button.group');
  }

  // ── Utilities ────────────────────────────────────────────────────────────

  /** Width of the sidebar rail in CSS pixels. */
  async sidebarWidth(): Promise<number> {
    const box = await this.sidebar.boundingBox();
    return box ? Math.round(box.width) : -1;
  }
}
