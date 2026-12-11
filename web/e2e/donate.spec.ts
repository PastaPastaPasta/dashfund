import { expect, SAMPLE_IDS, TEST_CRYPTO, test } from './fixtures';

test.describe('Donate dialog', () => {
  test('opens from sidebar on desktop and sticky bar on mobile, and handles preset amounts', async ({ page, isMobile }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const trigger = isMobile
      ? page.locator('.fsticky').getByRole('button', { name: 'Donate privately' })
      : page.locator('.fside').getByRole('button', { name: 'Donate privately' });

    await expect(trigger).toBeVisible();
    if (isMobile) {
      await expect(page.locator('.fsticky')).toBeVisible();
    } else {
      await expect(page.locator('.fsticky')).toBeHidden();
    }

    await trigger.click();

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Donate privately' })).toBeVisible();
    await expect(dialog).toContainText('Address checked in your browser.');

    // Default preset is 1 DASH
    await expect(dialog.getByRole('button', { name: '1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const walletLink = dialog.locator('.donate-actions a');
    await expect(walletLink).toHaveAttribute('href', `dash:${TEST_CRYPTO.marketAddress}?amount=1`);

    for (const preset of ['0.1', '0.5', '5']) {
      await dialog.getByRole('button', { name: preset, exact: true }).click();
      await expect(dialog.getByRole('button', { name: preset, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(walletLink).toHaveAttribute('href', `dash:${TEST_CRYPTO.marketAddress}?amount=${preset}`);
    }
  });

  test('validates custom amounts (zero, negative, non-numeric, too many decimals)', async ({ page, isMobile }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    const trigger = isMobile
      ? page.locator('.fsticky').getByRole('button', { name: 'Donate privately' })
      : page.locator('.fside').getByRole('button', { name: 'Donate privately' });
    await trigger.click();

    const dialog = page.locator('dialog[open]');
    const otherInput = dialog.getByLabel('Other amount in DASH');
    const walletLink = dialog.locator('.donate-actions a');

    // Empty custom input disables wallet link
    await otherInput.focus();
    await expect(walletLink).toHaveAttribute('aria-disabled', 'true');
    await expect(walletLink).toContainText('Enter an amount');

    for (const invalid of ['0', '0.00', '-5', 'abc', '1.123456789']) {
      await otherInput.fill(invalid);
      await expect(otherInput, `Expected "${invalid}" to be invalid`).toHaveAttribute('aria-invalid', 'true');
      await expect(walletLink, `Expected "${invalid}" to disable link`).toHaveAttribute('aria-disabled', 'true');
      await expect(walletLink).not.toHaveAttribute('href', /.+/);
    }

    // Valid custom amount with up to 8 decimals
    await otherInput.fill('2.12345678');
    await expect(otherInput).toHaveAttribute('aria-invalid', 'false');
    await expect(walletLink).toHaveAttribute('aria-disabled', 'false');
    await expect(walletLink).toHaveAttribute('href', `dash:${TEST_CRYPTO.marketAddress}?amount=2.12345678`);
    await expect(walletLink).toContainText('Open in my wallet · 2.12345678 DASH');
  });

  test('enforces 32-byte UTF-8 message limit including multi-byte characters', async ({ page, isMobile }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    const trigger = isMobile
      ? page.locator('.fsticky').getByRole('button', { name: 'Donate privately' })
      : page.locator('.fside').getByRole('button', { name: 'Donate privately' });
    await trigger.click();

    const dialog = page.locator('dialog[open]');
    const messageInput = dialog.getByLabel(/^Message/);
    const counter = dialog.locator('.donate-counter');
    const walletLink = dialog.locator('.donate-actions a');

    // 32 ASCII bytes: valid
    await messageInput.fill('a'.repeat(32));
    await expect(counter).toContainText('32 / 32');
    await expect(messageInput).toHaveAttribute('aria-invalid', 'false');
    await expect(walletLink).toHaveAttribute('aria-disabled', 'false');

    // 33 ASCII bytes: invalid
    await messageInput.fill('a'.repeat(33));
    await expect(counter).toContainText('33 / 32');
    await expect(messageInput).toHaveAttribute('aria-invalid', 'true');
    await expect(counter).toContainText('That is too long for a payment note.');
    await expect(walletLink).toHaveAttribute('aria-disabled', 'true');

    // Multi-byte 2-byte characters: 16x 'é' = 32 bytes (valid), 17x 'é' = 34 bytes (invalid)
    await messageInput.fill('é'.repeat(16));
    await expect(counter).toContainText('32 / 32');
    await expect(messageInput).toHaveAttribute('aria-invalid', 'false');
    await expect(walletLink).toHaveAttribute('aria-disabled', 'false');

    await messageInput.fill('é'.repeat(17));
    await expect(counter).toContainText('34 / 32');
    await expect(messageInput).toHaveAttribute('aria-invalid', 'true');
    await expect(walletLink).toHaveAttribute('aria-disabled', 'true');

    // Multi-byte 4-byte emoji: 8x '😀' = 32 bytes (valid), 9x '😀' = 36 bytes (invalid)
    await messageInput.fill('😀'.repeat(8));
    await expect(counter).toContainText('32 / 32');
    await expect(messageInput).toHaveAttribute('aria-invalid', 'false');

    await messageInput.fill('😀'.repeat(9));
    await expect(counter).toContainText('36 / 32');
    await expect(messageInput).toHaveAttribute('aria-invalid', 'true');
    await expect(walletLink).toHaveAttribute('aria-disabled', 'true');
  });

  test('payment link and copied address match fundraiser address and carry amount and message', async ({ page, isMobile }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    const trigger = isMobile
      ? page.locator('.fsticky').getByRole('button', { name: 'Donate privately' })
      : page.locator('.fside').getByRole('button', { name: 'Donate privately' });
    await trigger.click();

    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: '5', exact: true }).click();
    await dialog.getByLabel(/^Message/).fill('Go Accra!');

    const walletLink = dialog.locator('.donate-actions a');
    await expect(walletLink).toHaveAttribute('href', `dash:${TEST_CRYPTO.marketAddress}?amount=5&memo=Go%20Accra!`);

    await dialog.getByRole('button', { name: 'Copy address' }).click();
    await expect(dialog).toContainText('Address copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(TEST_CRYPTO.marketAddress);

    // QR code expands and displays SVG + full address
    await dialog.getByRole('button', { name: /Paying from another device/ }).click();
    await expect(dialog.getByRole('img', { name: 'Payment code' }).locator('svg')).toBeVisible();
    await expect(dialog.locator('.address-full')).toHaveText(TEST_CRYPTO.marketAddress);
  });

  test('closes with Escape and returns focus to trigger button', async ({ page, isMobile }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    const trigger = isMobile
      ? page.locator('.fsticky').getByRole('button', { name: 'Donate privately' })
      : page.locator('.fside').getByRole('button', { name: 'Donate privately' });
    await trigger.click();

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
