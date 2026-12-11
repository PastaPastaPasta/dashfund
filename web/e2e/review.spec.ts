import { assertNoOverflow, expect, openAccountMenuItem, openNavLink, SAMPLE_IDS, signInAs, test } from './fixtures';

test.describe('Review console', () => {
  test('signed-out visitor sees no review console', async ({ page }) => {
    await page.goto('/review');

    await expect(page.getByRole('heading', { name: 'Sign in as a reviewer' })).toBeVisible();
    await expect(page.locator('.review-tabs')).toHaveCount(0);
    await expect(page.locator('.rlist')).toHaveCount(0);
  });

  test('non-curator (organizer) sees no review console and no Review queue menu link', async ({ page }) => {
    await page.goto('/review');
    await signInAs(page, 'organizer');

    await expect(page.getByRole('heading', { name: 'This page is for reviewers' })).toBeVisible();
    await expect(page.getByText('The identity you signed in with does not review fundraisers here.')).toBeVisible();
    await expect(page.locator('.review-tabs')).toHaveCount(0);

    // Account menu omits Review queue for non-curators
    await page.locator('.account-trigger').click();
    await expect(page.getByRole('menuitem', { name: 'Your fundraisers' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Review queue' })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('curator sees pending queue and approving lists fundraiser as reviewed/verified on its page', async ({ page, isMobile }) => {
    await page.goto('/review');
    await signInAs(page, 'curator');

    await expect(page.getByRole('heading', { level: 1, name: 'Review queue' })).toBeVisible();

    const tabs = page.getByRole('group', { name: 'Queue' });
    await expect(tabs.getByRole('button', { name: /Waiting\s*1/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(tabs.getByRole('button', { name: /Listed\s*8/ })).toBeVisible();
    await expect(tabs.getByRole('button', { name: /Reported\s*0/ })).toBeVisible();

    const pendingRow = page.locator('.rrow').first();
    await expect(pendingRow).toContainText('Coding scholarships for ten students in Nairobi');
    await expect(pendingRow).toContainText('Viewing key matches the address');

    await pendingRow.getByRole('checkbox', { name: 'Organizer can read payments to the address' }).check();
    await pendingRow.getByRole('checkbox', { name: 'Spoke with the organizer' }).check();
    await pendingRow.getByRole('button', { name: 'Approve and list' }).click();

    await expect(page.locator('.toast')).toContainText('Approved and listed');
    await expect(tabs.getByRole('button', { name: /Waiting\s*0/ })).toBeVisible();
    await expect(tabs.getByRole('button', { name: /Listed\s*9/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Nothing is waiting' })).toBeVisible();

    // Open the newly approved fundraiser via the Listed tab
    await tabs.getByRole('button', { name: /Listed\s*9/ }).click();
    await page.locator('.rrow').getByRole('link', { name: 'Coding scholarships for ten students in Nairobi' }).click();

    await expect(page).toHaveURL(new RegExp(`/f/${SAMPLE_IDS.students}$`));
    await expect(page.getByRole('button', { name: 'Reviewed by Dashfund' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Verified with a viewing key/ })).toBeVisible();
    await expect(page.locator('.fwarn')).toHaveCount(0);
    await assertNoOverflow(page, 'approved-fundraiser');

    // Now also appears in Explore (9 listed)
    await openNavLink(page, 'Explore', isMobile);
    await expect(page.locator('a.ccard')).toHaveCount(9);
  });

  test('edited fundraiser falls back to needing review in the curator queue', async ({ page }) => {
    // Organizer edits a live fundraiser
    await page.goto('/dashboard');
    await signInAs(page, 'organizer');

    await page.locator('.own-list .own').first().getByRole('link', { name: 'Edit' }).click();
    await page.getByRole('textbox', { name: /^One-line summary/ }).fill('Updated flood recovery summary for reviewers.');
    await page.locator('.wizard-steps button').nth(3).click();
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(page).toHaveURL(new RegExp(`/f/${SAMPLE_IDS.library}$`));
    await expect(page.locator('.fchips')).toContainText('Changed since review');

    // Switch to curator without reloading so in-memory fixture state persists
    await signInAs(page, 'curator');
    await openAccountMenuItem(page, 'Review queue');
    await expect(page).toHaveURL(/\/review$/);

    const tabs = page.getByRole('group', { name: 'Queue' });
    await expect(tabs.getByRole('button', { name: /Waiting\s*2/ })).toBeVisible();

    const editedRow = page.locator('.rrow', { hasText: 'Rebuild the flooded reading room in Barangay Lahug' });
    await expect(editedRow).toBeVisible();
    await expect(editedRow).toContainText('Edited since it was approved');
    await expect(editedRow.getByRole('button', { name: 'Approve changes' })).toBeVisible();
    await assertNoOverflow(page, 'review-edited');
  });

  test('reports submitted by users are listed in the Reported tab', async ({ page }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    await signInAs(page, 'organizer');

    await page.getByRole('button', { name: 'Report this fundraiser' }).click();
    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('radio', { name: 'It looks like a scam' }).check();
    await dialog.getByLabel(/^What should the reviewer know/).fill('Suspicious external link claim.');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await expect(page.locator('.toast')).toContainText('Report sent');
    await expect(dialog).toHaveCount(0);

    // Switch to curator via SPA navigation
    await signInAs(page, 'curator');
    await openAccountMenuItem(page, 'Review queue');
    await expect(page).toHaveURL(/\/review$/);

    const tabs = page.getByRole('group', { name: 'Queue' });
    await expect(tabs.getByRole('button', { name: /Reported\s*1/ })).toBeVisible();
    await tabs.getByRole('button', { name: /Reported\s*1/ }).click();

    const reportedRow = page.locator('.rrow', { hasText: 'A Dash point of sale for market vendors in Accra' });
    await expect(reportedRow).toBeVisible();
    await expect(reportedRow).toContainText('1 report');
    await expect(reportedRow).toContainText('It looks like a scam.');
    await expect(reportedRow).toContainText('Suspicious external link claim.');
  });
});
