import { expect, SAMPLE_IDS, signInAs, test } from './fixtures';

test.describe('Report fundraiser', () => {
  test('prompts signed-out visitor to sign in before sending a report', async ({ page }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.getByRole('button', { name: 'Report this fundraiser' }).click();
    const reportDialog = page.locator('dialog[open]');
    await expect(reportDialog.getByRole('heading', { name: 'Report this fundraiser' })).toBeVisible();
    await expect(reportDialog.getByRole('button', { name: 'Sign in and send report' })).toBeVisible();

    await reportDialog.getByRole('button', { name: 'Sign in and send report' }).click();

    const signInDialog = page.locator('dialog[open]').filter({ hasText: 'Sign in to Dashfund' });
    await expect(signInDialog).toBeVisible();
    await expect(signInDialog).toContainText('Sign in to send a report.');
  });

  test('signed-in user can submit a report with reason and details', async ({ page }) => {
    await page.goto(`/f/${SAMPLE_IDS.docs}`);
    await signInAs(page, 'organizer');

    await page.getByRole('button', { name: 'Report this fundraiser' }).click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog.getByRole('heading', { name: 'Report this fundraiser' })).toBeVisible();

    await dialog.getByRole('radio', { name: 'It pretends to be someone else' }).check();
    await expect(dialog).toContainText('A report is public on Dash Platform, with the identity you sign in with.');
    await dialog.getByLabel(/^What should the reviewer know/).fill('The organizer handle does not match the project repository.');
    await dialog.getByRole('button', { name: 'Send report' }).click();

    await expect(page.locator('.toast')).toContainText('Report sent');
    await expect(dialog).toHaveCount(0);
  });

  test('asks confirmation before discarding typed report details', async ({ page }) => {
    await page.goto(`/f/${SAMPLE_IDS.docs}`);
    await signInAs(page, 'organizer');

    await page.getByRole('button', { name: 'Report this fundraiser' }).click();
    const dialog = page.locator('dialog[open]');
    await dialog.getByLabel(/^What should the reviewer know/).fill('Draft report details');

    page.once('dialog', (confirm) => confirm.dismiss());
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeVisible();

    page.once('dialog', (confirm) => confirm.accept());
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
  });
});
