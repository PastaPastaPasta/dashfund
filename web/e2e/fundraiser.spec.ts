import { donateButton, expect, SAMPLE_IDS, TEST_CRYPTO, test } from './fixtures';

test.describe('Fundraiser page', () => {
  test('renders verified fundraiser details, progress, spending breakdown, messages, and badges', async ({ page }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);

    await expect(page.getByRole('heading', { level: 1, name: 'A Dash point of sale for market vendors in Accra' })).toBeVisible();
    await expect(page.getByText('A free, offline-friendly checkout app so stallholders can take Dash without a card terminal.')).toBeVisible();
    await expect(page.locator('.forganizer')).toContainText('@kofi-builds is organizing this fundraiser');
    await expect(page.locator('.forganizer')).toContainText('Accra, Ghana');
    await expect(page.locator('.forganizer')).toContainText('Project');

    const sidebar = page.locator('aside.fside');
    await expect(sidebar.locator('.fside-total')).toContainText('42.25');
    await expect(sidebar).toContainText('raised of 120.00 DASH goal');
    const progress = sidebar.getByRole('progressbar', { name: 'Raised so far' });
    await expect(progress).toHaveAttribute('aria-valuenow', '35');
    await expect(sidebar.locator('.fside-stats')).toContainText('7');
    await expect(sidebar.locator('.fside-stats')).toContainText('35%');

    await expect(page.getByRole('heading', { level: 2, name: 'How the funds will be used' })).toBeVisible();
    const spending = page.locator('.spending li');
    await expect(spending).toHaveCount(4);
    await expect(spending.nth(0)).toContainText('Translation into Twi and Ga');
    await expect(spending.nth(0)).toContainText('18.00 DASH');
    await expect(page.getByText('The organizer’s own plan, 120.00 DASH in all.')).toBeVisible();

    await expect(page.getByRole('heading', { level: 2, name: /Words of support\s*4/ })).toBeVisible();
    const words = page.locator('.words li');
    await expect(words).toHaveCount(4);
    await expect(page.locator('.words')).toContainText('For the tomato stalls');
    await expect(page.locator('.words')).toContainText('Ship the Twi version first!');

    const reviewBtn = page.getByRole('button', { name: 'Reviewed by Dashfund' });
    await expect(reviewBtn).toBeVisible();
    await reviewBtn.click();
    const popover = page.getByRole('dialog', { name: 'What was checked' });
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('A reviewer read this fundraiser and found it within the rules.');
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);

    const verifiedBtn = page.getByRole('button', { name: /Verified with a viewing key/ });
    await expect(verifiedBtn).toBeVisible();
    await verifiedBtn.click();
    await expect(page.locator('.vbox-body')).toBeVisible();
    await expect(page.locator('.vbox-facts')).toContainText('Key fingerprint');
  });

  test('share and copy controls copy the fundraiser URL, address, and viewing key', async ({ page }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Remove navigator.share if present so clipboard fallback runs deterministically
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });

    await page.locator('.fside').getByRole('button', { name: 'Share this fundraiser' }).click();
    await expect(page.locator('.toast')).toContainText('Link copied');
    const sharedUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(sharedUrl).toContain(`/f/${SAMPLE_IDS.market}`);

    await page.getByRole('button', { name: /Verified with a viewing key/ }).click();
    await page.locator('.vbox-actions').getByRole('button', { name: 'Copy address' }).click();
    await expect(page.locator('.vbox-actions')).toContainText('Address copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(TEST_CRYPTO.marketAddress);

    await page.locator('.vbox-actions').getByRole('button', { name: 'Copy viewing key' }).click();
    await expect(page.locator('.vbox-actions')).toContainText('Key copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(TEST_CRYPTO.marketViewingKeyBech32);
  });

  test('unverified fundraiser (without viewing key) shows not-verified state and warning', async ({ page, isMobile }) => {
    await page.goto(`/f/${SAMPLE_IDS.meetup}`);

    await expect(page.getByRole('heading', { level: 1, name: 'Six Dash evenings in Medellín' })).toBeVisible();
    await expect(page.locator('.fside')).toContainText('Total not published');
    await expect(page.locator('.vbox')).toContainText('Not verified');
    await expect(page.locator('.vbox')).toContainText('This fundraiser has no usable viewing key, so the total cannot be counted.');
    await expect(page.locator('.words-empty')).toContainText('Messages cannot be shown because this fundraiser has no usable viewing key.');

    await donateButton(page, isMobile).click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toContainText('This fundraiser is not verified.');
    await expect(dialog).toContainText('It becomes public if they publish a viewing key later');
    await expect(dialog).not.toContainText('Shown on the page without your name');
    await expect(dialog).not.toContainText('shows up here');
    await page.keyboard.press('Escape');
  });

  test('unreviewed fundraiser shows caution warning banner and Not reviewed yet chip', async ({ page }) => {
    await page.goto(`/f/${SAMPLE_IDS.students}`);

    await expect(page.getByRole('heading', { level: 1, name: 'Coding scholarships for ten students in Nairobi' })).toBeVisible();
    await expect(page.locator('.fchips')).toContainText('Not reviewed yet');
    await expect(page.locator('.fwarn')).toContainText('This fundraiser has not been reviewed.');
    await expect(page.locator('.fwarn')).toContainText('Only give if you know the organizer.');
  });

  test('recent donations keep each row inside the card and the time on one line on a 320px screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    const rows = page.locator('.recent li');
    await expect(rows.first().locator('.anon')).toBeVisible();
    await page.evaluate(() => {
      for (const time of document.querySelectorAll('.recent-who .muted')) time.textContent = '12 minutes ago';
      for (const amount of document.querySelectorAll('.recent li strong')) amount.textContent = '0.1234 DASH';
    });
    const card = (await page.locator('aside.fside').boundingBox())!;
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      const row = rows.nth(index);
      const box = (await row.boundingBox())!;
      const amount = (await row.locator('strong').boundingBox())!;
      const time = (await row.locator('.recent-who .muted').boundingBox())!;
      expect(amount.x + amount.width, `row ${index} amount`).toBeLessThanOrEqual(card.x + card.width + 0.5);
      expect(box.x + box.width, `row ${index} edge`).toBeLessThanOrEqual(card.x + card.width + 0.5);
      expect(time.height, `row ${index} time`).toBeLessThan(26);
      expect(time.x + time.width, `row ${index} time edge`).toBeLessThanOrEqual(amount.x);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test('unknown fundraiser id shows not-found state', async ({ page }) => {
    await page.goto('/f/this-id-does-not-exist');

    await expect(page.getByRole('heading', { name: 'Fundraiser not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Explore fundraisers' })).toHaveAttribute('href', '/explore');
  });
});
