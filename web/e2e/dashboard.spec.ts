import { assertNoOverflow, expect, openAccountMenuItem, openNavLink, SAMPLE_IDS, signInAs, test } from './fixtures';

test.describe('Dashboard', () => {
  test('shows signed-out state and opens sign-in dialog', async ({ page }) => {
    await page.goto('/dashboard');

    await expect(page.getByRole('heading', { level: 1, name: 'Your fundraisers' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sign in to see your fundraisers' })).toBeVisible();

    await page.locator('.empty').getByRole('button', { name: 'Sign in' }).click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    await expect(page.locator('dialog[open]')).toContainText('Sign in to see your fundraisers.');
    await page.keyboard.press('Escape');
  });

  test('lists organizer fundraisers with status and copies share link', async ({ page }) => {
    await page.goto('/dashboard');
    await signInAs(page, 'organizer');

    const items = page.locator('.own-list .own');
    await expect(items).toHaveCount(1);
    await expect(items.first()).toContainText('Live');
    await expect(items.first()).toContainText('Rebuild the flooded reading room in Barangay Lahug');
    await expect(items.first()).toContainText('Listed and open for donations.');

    await items.first().getByRole('button', { name: 'Copy link' }).click();
    await expect(items.first()).toContainText('Link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`/f/${SAMPLE_IDS.library}`);
  });

  test('editing a fundraiser updates its public page', async ({ page }) => {
    await page.goto('/dashboard');
    await signInAs(page, 'organizer');

    await page.locator('.own-list .own').first().getByRole('link', { name: 'Edit' }).click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/${SAMPLE_IDS.library}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Edit fundraiser' })).toBeVisible();
    await assertNoOverflow(page, 'dashboard-edit');

    const titleInput = page.getByRole('textbox', { name: /^Title/ });
    await expect(titleInput).toHaveValue('Rebuild the flooded reading room in Barangay Lahug');
    await titleInput.fill('Rebuild the Barangay Lahug reading room (phase 2)');

    await page.locator('.wizard-steps button').nth(3).click();
    await expect(page.getByText(/Saving sends this fundraiser back to review/)).toBeVisible();
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(page).toHaveURL(new RegExp(`/f/${SAMPLE_IDS.library}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Rebuild the Barangay Lahug reading room (phase 2)' })).toBeVisible();
    await expect(page.locator('.fchips')).toContainText('Changed since review');
    await expect(page.locator('.fwarn')).toContainText('This fundraiser changed after it was reviewed.');
  });

  test('closing a fundraiser disables donations and updates status in dashboard and Explore', async ({ page, isMobile }) => {
    await page.goto('/dashboard');
    await signInAs(page, 'organizer');

    await page.locator('.own-list .own').first().getByRole('link', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit fundraiser' })).toBeVisible();

    await page.locator('.wizard-steps button').nth(3).click();
    await page.getByRole('checkbox', { name: /Close this fundraiser/ }).check();
    await page.getByRole('button', { name: 'Save changes' }).click();

    // Public page shows Closed badge and disables Donate button
    await expect(page).toHaveURL(new RegExp(`/f/${SAMPLE_IDS.library}$`));
    await expect(page.locator('.fchips')).toContainText('Closed');
    await expect(page.locator('.fside').getByRole('button', { name: 'This fundraiser is closed' })).toBeDisabled();
    await assertNoOverflow(page, 'closed-fundraiser');

    // Dashboard shows Closed status (via SPA navigation to preserve in-memory fixture state)
    await openAccountMenuItem(page, 'Your fundraisers');
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator('.own-list .own').first()).toContainText('Closed');
    await expect(page.locator('.own-list .own').first()).toContainText('Not asking for donations.');

    // Explore no longer lists the closed fundraiser
    await openNavLink(page, 'Explore', isMobile);
    await expect(page.locator('a.ccard')).toHaveCount(7);
    await expect(page.getByText('Rebuild the flooded reading room in Barangay Lahug')).toHaveCount(0);
  });
});
