import { expect, openSignInFromHeader, test } from './fixtures';

test.describe('Sign-in dialog', () => {
  test('opens with QR code and dashpay://connect wallet link', async ({ page, isMobile }) => {
    await page.goto('/explore');
    await openSignInFromHeader(page, isMobile);

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Sign in to Dashfund' })).toBeVisible();

    // QR code SVG
    await expect(dialog.getByRole('img', { name: 'Sign-in code for your wallet' }).locator('svg')).toBeVisible();

    // Open in wallet link carries dashpay://connect?...
    const openWallet = dialog.getByRole('link', { name: 'Open in my wallet' });
    await expect(openWallet).toBeVisible();
    const href = await openWallet.getAttribute('href');
    expect(href).toMatch(/^dashpay:\/\/connect\?/);

    // Copy sign-in link copies the exact URI
    await dialog.getByRole('button', { name: 'Copy sign-in link' }).click();
    await expect(dialog).toContainText('Link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(href);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('Other ways to sign in key form validates bad input', async ({ page, isMobile }) => {
    await page.goto('/explore');
    await openSignInFromHeader(page, isMobile);

    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Other ways to sign in' }).click();

    const idInput = dialog.getByLabel('Identity ID');
    const keyInput = dialog.getByLabel('High-level authentication key');
    const submit = dialog.getByRole('button', { name: 'Sign in with this key' });

    await expect(idInput).toBeVisible();
    await expect(keyInput).toBeVisible();

    // Garbage key
    await idInput.fill('5YAVcQVGhDqf9ZZRVXJnk223ebaPt3gUVqFWGqvq3urW');
    await keyInput.fill('not-a-valid-key');
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText('That is not a private key. Paste the key in WIF or as 64 hex digits.');
    await expect(keyInput).toHaveAttribute('aria-invalid', 'true');

    // All-zero 64-hex key (invalid secp256k1 secret key)
    await keyInput.fill('0'.repeat(64));
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText('That is not a private key.');
    await expect(keyInput).toHaveAttribute('aria-invalid', 'true');

    // Bad WIF checksum (wrong last char)
    await keyInput.fill('cVt4o7BGAig1UXywgGSmARhxMdzP5qvQsxKkSsc1XEkw3tDTQFpZ');
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText('That is not a private key.');

    // Switching back returns to QR code sign-in
    await dialog.getByRole('button', { name: 'Back to signing in with a wallet' }).click();
    await expect(dialog.getByRole('img', { name: 'Sign-in code for your wallet' }).locator('svg')).toBeVisible();
  });

  test('sample organizer shortcut signs in and closes the dialog', async ({ page, isMobile }) => {
    await page.goto('/explore');
    await openSignInFromHeader(page, isMobile);

    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Sample data: approve as the sample organizer' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.account-trigger')).toBeVisible();
    await expect(page.locator('.account-trigger')).toContainText('@lahug-reads');
  });
});
