import { expect, SAMPLE_IDS, test, type Locator, type Page } from './fixtures';

/** Has the sample donations counted through the real tally store, a chunk of the pool every `chunkMs`. */
interface Rehearsal {
  chunkMs: number;
  published: boolean;
  failures?: number;
  /** Reads of the pool from here on wait until `release`. */
  holdFrom?: number | null;
  /** Reading the fundraisers fails while this is set. */
  listFails?: boolean;
  /** The pool answers as if it ended here while this is set. */
  lag?: number | null;
  /** No fundraiser publishes a viewing key. */
  keyless?: boolean;
}

async function rehearse(page: Page, settings: Rehearsal): Promise<void> {
  await page.addInitScript((value) => {
    (window as unknown as { __dashfundRehearsal: Rehearsal }).__dashfundRehearsal = value;
  }, settings);
}

async function release(page: Page): Promise<void> {
  await page.evaluate(() => void ((window as unknown as { __dashfundRehearsal: Rehearsal }).__dashfundRehearsal.holdFrom = null));
}

async function settle(page: Page, change: Partial<Rehearsal>): Promise<void> {
  await page.evaluate((value) => void Object.assign((window as unknown as { __dashfundRehearsal: Rehearsal }).__dashfundRehearsal, value), change);
}

/** A zero standing on its own: `0`, `0.00`, `0 donations`; not `40` or `0.5`. */
const ZERO = /(^|[^\d.,])0(\.0+)?(?![\d.,])/;

/** A number not known yet: a placeholder with nothing readable in it, read out as not counted. */
async function expectUncounted(figure: Locator, note = /not (counted|read) yet/): Promise<void> {
  const placeholder = figure.locator('.skeleton');
  await expect(placeholder).toHaveCount(1);
  await expect(placeholder).toHaveAttribute('aria-hidden', 'true');
  await expect(placeholder).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  const spoken = await figure.ariaSnapshot();
  expect(spoken).toMatch(note);
  expect(spoken).not.toMatch(ZERO);
}

/** A number on show, seen and read out the same, and not zero. */
async function expectShown(figure: Locator, value: RegExp): Promise<void> {
  await expect(figure.locator('.skeleton')).toHaveCount(0);
  await expect(figure).toHaveText(value);
  expect(await figure.innerText()).not.toMatch(ZERO);
  const spoken = await figure.ariaSnapshot();
  expect(spoken).toMatch(new RegExp(value.source.replace(/^\^|\$$/g, '')));
  expect(spoken).not.toMatch(/not (counted|read) yet/);
}

/** The amount and the donation count of every card that has a total. */
async function cardFigures(page: Page): Promise<{ amount: Locator; count: Locator; row: Locator }[]> {
  const rows = page.locator('a.ccard .card-tally-row').filter({ hasNotText: 'Total not published' });
  await expect(rows.first()).toBeVisible();
  return (await rows.all()).map((row) => ({ row, amount: row.locator('.card-raised'), count: row.locator('> span').last() }));
}

async function expectCardsUncounted(page: Page): Promise<void> {
  for (const { row, amount, count } of await cardFigures(page)) {
    for (const figure of [amount, count]) {
      await expect(figure).toHaveClass(/skeleton/);
      await expect(figure).toHaveAttribute('aria-hidden', 'true');
      await expect(figure).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    }
    const spoken = await row.ariaSnapshot();
    expect(spoken).toContain('Total not counted yet');
    expect(spoken).not.toMatch(ZERO);
  }
}

async function expectCardsShown(page: Page): Promise<void> {
  for (const { amount, count } of await cardFigures(page)) {
    await expectShown(amount, /\d+\.\d+ DASH/);
    await expectShown(count, /^\d+ donations?$/);
  }
}

/** Where an element sits on the page, wherever the page is scrolled to. */
async function box(page: Page, selector: string) {
  const found = await page.locator(selector).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x: x + scrollX, y: y + scrollY, width, height };
  });
  expect(found.height, `${selector} is laid out`).toBeGreaterThan(0);
  return found;
}

test.describe('Counting donations on a first visit', () => {
  test('shows the published totals at once, says they are being checked, then shows what was counted', async ({ page }) => {
    await rehearse(page, { chunkMs: 200, published: true, holdFrom: 0 });
    await page.goto('/');

    const stats = page.locator('.stats');
    const note = stats.locator('.count-note');
    await expect(note).toContainText('Totals published 2 hours ago. Checking them in your browser…', { useInnerText: true });
    await expect(note).toContainText('0 of about 9,061 payments', { useInnerText: true });
    await expectShown(stats.locator('.stats-total'), /^\d+(\.\d+)? DASH$/);
    expect(await stats.locator('.stats-total').innerText()).not.toContain('199.95');
    await expectShown(stats.locator('.stats-side dd').first(), /^\d+$/);
    await expectShown(page.locator('a.ledger .ledger-amount strong'), /^20\.90 DASH$/);
    await expectCardsShown(page);

    const status = stats.getByRole('status');
    const said = await status.ariaSnapshot();
    expect(said).toContain('Totals published 2 hours ago. Checking them in your browser…');
    expect(said).not.toContain('payments');
    const bar = stats.getByRole('progressbar', { name: 'Payments checked' });
    await expect(bar).toHaveAttribute('aria-valuemax', '9061');
    await expect(bar).toHaveAttribute('aria-valuenow', '0');
    const before = await box(page, '.stats');

    await release(page);
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys. Anyone can count it again.', { timeout: 15_000, useInnerText: true });
    await expect(stats.locator('.stats-total')).toContainText('199.95');
    await expectShown(stats.locator('.stats-side dd').first(), /^40$/);
    expect(await status.ariaSnapshot()).toContain('Counted in your browser');
    expect(await box(page, '.stats')).toEqual(before);
  });

  test('counts with nothing published, without showing a zero it has not counted', async ({ page }) => {
    await rehearse(page, { chunkMs: 200, published: false, holdFrom: 4096 });
    await page.goto('/');

    const stats = page.locator('.stats');
    const note = stats.locator('.count-note');
    await expect(page.locator('a.ccard').first()).toBeVisible();
    await expect(note).toContainText('Counting donations in your browser…', { useInnerText: true });
    await expect(note).toContainText('4,096 payments so far', { useInnerText: true });
    await expectUncounted(stats.locator('.stats-total'));
    await expectUncounted(stats.locator('.stats-side dd').first());
    await expectShown(stats.locator('.stats-side dd').nth(1), /^8$/);
    await expectUncounted(page.locator('a.ledger .ledger-amount strong'));
    await expectCardsUncounted(page);
    const bar = stats.getByRole('progressbar', { name: 'Payments checked' });
    await expect(bar).not.toHaveAttribute('aria-valuenow', /.*/);
    const before = await box(page, '.stats');

    await release(page);
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys.', { timeout: 15_000, useInnerText: true });
    await expect(stats.locator('.stats-total')).toContainText('199.95');
    await expectShown(stats.locator('.stats-total'), /^199\.95\d* DASH$/);
    await expectShown(stats.locator('.stats-side dd').first(), /^40$/);
    await expectShown(page.locator('a.ledger .ledger-amount strong'), /^20\.90 DASH$/);
    await expectCardsShown(page);
    expect(await box(page, '.stats')).toEqual(before);
  });

  test('checks a fundraiser’s published total on its page and replaces it with the count', async ({ page }) => {
    await rehearse(page, { chunkMs: 200, published: true, holdFrom: 0 });
    await page.goto(`/f/${SAMPLE_IDS.code}`);

    const sidebar = page.locator('.fside');
    const note = sidebar.locator('.count-note');
    await expect(note).toContainText('Total published 2 hours ago. Checking it in your browser…', { useInnerText: true });
    const published = await sidebar.locator('.fside-total').innerText();
    const before = await box(page, '.fside .count-note');

    await release(page);
    await expect(note).toContainText('Counted in your browser from the published viewing key.', { timeout: 15_000, useInnerText: true });
    await expect(sidebar.locator('.fside-total')).toContainText('73.00');
    expect(await sidebar.locator('.fside-total').innerText()).not.toEqual(published);
    expect(await box(page, '.fside .count-note')).toEqual(before);
  });

  test('says when the count could not be checked, keeps the published numbers, and tries again by itself', async ({ page }) => {
    await rehearse(page, { chunkMs: 100, published: true, failures: 1 });
    await page.goto('/');

    const note = page.locator('.stats .count-note');
    await expect(note).toContainText('Could not reach Dash Platform, so these numbers are not checked yet.', { useInnerText: true });
    await expect(note.getByRole('button', { name: /Try again/ })).toBeVisible();
    await expect(page.locator('.stats .stats-total .skeleton')).toHaveCount(0);
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys.', { timeout: 20_000, useInnerText: true });
    await expect(page.locator('.stats-total')).toContainText('199.95');
  });

  test('shows no total when neither the list nor published totals could be read, and counts once the network answers', async ({ page }) => {
    await rehearse(page, { chunkMs: 100, published: false, listFails: true });
    await page.goto('/');

    const stats = page.locator('.stats');
    const note = stats.locator('.count-note');
    await expect(note).toContainText('Could not reach Dash Platform to count the donations.', { timeout: 20_000, useInnerText: true });
    await expect(stats).not.toContainText('Counted in your browser', { useInnerText: true });
    await expectUncounted(stats.locator('.stats-total'));
    await expectUncounted(stats.locator('.stats-side dd').first());
    await expectUncounted(stats.locator('.stats-side dd').nth(1), /not read yet/);
    expect(await stats.getByRole('status').ariaSnapshot()).toContain('Could not reach Dash Platform to count the donations.');
    const before = await box(page, '.stats');

    await settle(page, { listFails: false });
    await note.getByRole('button', { name: 'Try again' }).click();
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys.', { timeout: 15_000, useInnerText: true });
    await expectShown(stats.locator('.stats-total'), /^199\.95\d* DASH$/);
    await expectShown(stats.locator('.stats-side dd').nth(1), /^8$/);
    expect(await box(page, '.stats')).toEqual(before);
  });

  test('says on Explore that the totals are published and being checked, then that they are counted', async ({ page }) => {
    await rehearse(page, { chunkMs: 200, published: true, holdFrom: 0 });
    await page.goto('/explore');

    const note = page.locator('.page > .count-note');
    await expect(note).toContainText('Totals published 2 hours ago. Checking them in your browser…', { useInnerText: true });
    await expectCardsShown(page);
    await expect(page.locator('a.ccard .ccard-verified')).toHaveCount(7);
    const before = await box(page, '.page > .count-note');
    const grid = await box(page, '.grid-cards');

    await release(page);
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys.', { timeout: 15_000, useInnerText: true });
    expect(await box(page, '.page > .count-note')).toEqual(before);
    expect((await box(page, '.grid-cards')).y).toEqual(grid.y);
  });
  test('says when a node answers with fewer payments than the pool holds that it is out of date, keeps the published numbers, then counts', async ({ page }) => {
    await rehearse(page, { chunkMs: 100, published: true, lag: 4096 });
    await page.goto('/');

    const stats = page.locator('.stats');
    const note = stats.locator('.count-note');
    await expect(note).toContainText('A Dash Platform node is out of date, so these numbers are not checked yet.', { timeout: 15_000, useInnerText: true });
    await expect(note).not.toContainText('Could not reach', { useInnerText: true });
    await expect(note.getByRole('button', { name: /Try again/ })).toBeVisible();
    await expectShown(stats.locator('.stats-total'), /^\d+(\.\d+)? DASH$/);
    expect(await stats.getByRole('status').ariaSnapshot()).toContain('A Dash Platform node is out of date');
    const before = await box(page, '.stats');

    await settle(page, { lag: null });
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys.', { timeout: 20_000, useInnerText: true });
    await expect(stats.locator('.stats-total')).toContainText('199.95');
    expect(await box(page, '.stats')).toEqual(before);
  });

  test('says on a fundraiser’s page that a node answered short of the pool, in the singular', async ({ page }) => {
    await rehearse(page, { chunkMs: 100, published: true, lag: 4096 });
    await page.goto(`/f/${SAMPLE_IDS.code}`);

    const note = page.locator('.fside .count-note');
    await expect(note).toContainText('A Dash Platform node is out of date, so this total is not checked yet.', { timeout: 15_000, useInnerText: true });
    await expect(note.getByRole('button', { name: /Try again/ })).toBeVisible();
    const before = await box(page, '.fside .count-note');
    await settle(page, { lag: null });
    await expect(note).toContainText('Counted in your browser from the published viewing key.', { timeout: 20_000, useInnerText: true });
    expect(await box(page, '.fside .count-note')).toEqual(before);
  });

  test('says there is no total to count when no listed fundraiser has a viewing key', async ({ page }) => {
    await rehearse(page, { chunkMs: 100, published: false, keyless: true });
    await page.goto('/');

    const stats = page.locator('.stats');
    const note = stats.locator('.count-note');
    const keyless = 'None of these fundraisers has published a viewing key yet, so there is no total to count.';
    await expect(note).toContainText(keyless, { useInnerText: true });
    await expect(note).not.toContainText('Counted in your browser', { useInnerText: true });
    await expect(note).not.toContainText('payments in the pool checked', { useInnerText: true });
    expect(await stats.getByRole('status').ariaSnapshot()).toContain(keyless);
    await expectUncounted(stats.locator('.stats-total'), /no total to count/);
    await expectUncounted(stats.locator('.stats-side dd').first(), /no total to count/);
    await expectShown(stats.locator('.stats-side dd').nth(1), /^8$/);

    await page.goto('/explore');
    const explore = page.locator('.page > .count-note');
    await expect(explore).toContainText(keyless, { useInnerText: true });
    await expect(explore).not.toContainText('Counted in your browser', { useInnerText: true });
    await expect(explore).not.toContainText('payments in the pool checked', { useInnerText: true });
  });
});
