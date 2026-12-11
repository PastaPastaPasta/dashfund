import { expect, SAMPLE_IDS, test, type Page } from './fixtures';

/** Has the sample donations counted through the real tally store, a chunk of the pool every `chunkMs`. */
interface Rehearsal {
  chunkMs: number;
  published: boolean;
  failures?: number;
  /** Reads of the pool from here on wait until `release`. */
  holdFrom?: number | null;
}

async function rehearse(page: Page, settings: Rehearsal): Promise<void> {
  await page.addInitScript((value) => {
    (window as unknown as { __dashfundRehearsal: Rehearsal }).__dashfundRehearsal = value;
  }, settings);
}

async function release(page: Page): Promise<void> {
  await page.evaluate(() => void ((window as unknown as { __dashfundRehearsal: Rehearsal }).__dashfundRehearsal.holdFrom = null));
}

/** Every amount on screen that reads as zero, unless it is a loading placeholder. */
function zeroAmounts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const zeros: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      const element = node.parentElement;
      if (!/(^|\s)0\.00(00)?(\s|$)/.test(text) || !element || element.closest('.skeleton') || element.closest('[inert]')) continue;
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) zeros.push(`${element.className}: ${text}`);
    }
    return zeros;
  });
}

async function box(page: Page, selector: string) {
  const found = await page.locator(selector).boundingBox();
  expect(found, `${selector} is on screen`).not.toBeNull();
  return found!;
}

test.describe('Counting donations on a first visit', () => {
  test('shows the published totals at once, says they are being checked, then shows what was counted', async ({ page }) => {
    await rehearse(page, { chunkMs: 200, published: true, holdFrom: 0 });
    await page.goto('/');

    const stats = page.locator('.stats');
    const note = stats.locator('.count-note-variant[data-active="true"]');
    await expect(note).toContainText('Totals published 2 hours ago. Checking them in your browser…');
    await expect(note).toContainText('0 of about 9,061 payments');
    await expect(stats.locator('.stats-total .skeleton')).toHaveCount(0);
    const published = await stats.locator('.stats-total').innerText();
    expect(published).not.toContain('199.95');
    await expect(page.locator('a.ledger')).toContainText('20.90 DASH');
    expect(await zeroAmounts(page)).toEqual([]);
    const before = await box(page, '.stats');

    await release(page);
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys. Anyone can count it again.', { timeout: 15_000 });
    await expect(stats.locator('.stats-total')).toContainText('199.95');
    await expect(stats.locator('.stats-side')).toContainText('40');
    expect(await box(page, '.stats')).toEqual(before);
  });

  test('counts with nothing published, without showing a zero it has not counted', async ({ page }) => {
    await rehearse(page, { chunkMs: 200, published: false, holdFrom: 4096 });
    await page.goto('/');

    const stats = page.locator('.stats');
    const note = stats.locator('.count-note-variant[data-active="true"]');
    await expect(page.locator('a.ccard').first()).toBeVisible();
    await expect(note).toContainText('Counting donations in your browser…');
    await expect(stats.locator('.stats-total .skeleton')).toHaveCount(1);
    await expect(page.locator('a.ledger .ledger-amount .skeleton')).toHaveCount(1);
    await expect(note).toContainText('4,096 payments so far');
    expect(await zeroAmounts(page)).toEqual([]);
    const before = await box(page, '.stats');

    await release(page);
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys.', { timeout: 15_000 });
    await expect(stats.locator('.stats-total')).toContainText('199.95');
    await expect(stats.locator('.stats-total .skeleton')).toHaveCount(0);
    await expect(page.locator('a.ledger')).toContainText('20.90 DASH');
    expect(await box(page, '.stats')).toEqual(before);
  });

  test('checks a fundraiser’s published total on its page and replaces it with the count', async ({ page }) => {
    await rehearse(page, { chunkMs: 200, published: true, holdFrom: 0 });
    await page.goto(`/f/${SAMPLE_IDS.code}`);

    const sidebar = page.locator('.fside');
    const note = sidebar.locator('.count-note-variant[data-active="true"]');
    await expect(note).toContainText('Total published 2 hours ago. Checking it in your browser…');
    const published = await sidebar.locator('.fside-total').innerText();
    const before = await box(page, '.fside .count-note');

    await release(page);
    await expect(note).toContainText('Counted in your browser from the published viewing key.', { timeout: 15_000 });
    await expect(sidebar.locator('.fside-total')).toContainText('73.00');
    expect(await sidebar.locator('.fside-total').innerText()).not.toEqual(published);
    expect(await box(page, '.fside .count-note')).toEqual(before);
  });

  test('says when the count could not be checked, keeps the published numbers, and tries again by itself', async ({ page }) => {
    await rehearse(page, { chunkMs: 100, published: true, failures: 1 });
    await page.goto('/');

    const note = page.locator('.stats .count-note-variant[data-active="true"]');
    await expect(note).toContainText('Could not reach Dash Platform, so these numbers are not checked yet.');
    await expect(note.getByRole('button', { name: /Try again/ })).toBeVisible();
    await expect(page.locator('.stats .stats-total .skeleton')).toHaveCount(0);
    await expect(note).toContainText('Counted in your browser from the fundraisers’ public viewing keys.', { timeout: 20_000 });
    await expect(page.locator('.stats-total')).toContainText('199.95');
  });
});
