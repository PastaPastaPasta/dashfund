import { donateButton, expect, openSignInFromHeader, SAMPLE_IDS, test, type Locator, type Page } from './fixtures';

async function tabUntilFocused(page: Page, target: Locator, maxTabs = 40): Promise<boolean> {
  const handle = await target.elementHandle();
  if (!handle) return false;
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    const matched = await page.evaluate((el) => document.activeElement === el, handle);
    if (matched) return true;
  }
  return false;
}

async function assertFocusTrappedInDialog(page: Page, dialog: Locator): Promise<void> {
  const dialogHandle = await dialog.elementHandle();
  expect(dialogHandle).not.toBeNull();

  const focusableCount = await dialog.evaluate((el) =>
    el.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])').length,
  );
  expect(focusableCount).toBeGreaterThan(1);

  const steps = focusableCount + 4;
  for (const key of ['Tab', 'Shift+Tab']) {
    let insideCount = 0;
    for (let i = 0; i < steps; i++) {
      await page.keyboard.press(key);
      const state = await page.evaluate((dlg) => {
        const active = document.activeElement;
        const inDialog = Boolean(active && (dlg.contains(active) || active === dlg));
        // Native showModal() yields focus briefly to browser chrome (activeElement === body) between
        // the last and first focusable controls, while keeping all background page elements inert.
        const onBackgroundElement = Boolean(active && active !== document.body && !inDialog);
        return { inDialog, onBackgroundElement, tag: active?.tagName ?? '' };
      }, dialogHandle!);
      expect(state.onBackgroundElement, `${key} step ${i + 1} escaped to background element <${state.tag}>`).toBe(false);
      if (state.inDialog) insideCount++;
    }
    // Proves focus wrapped back inside the dialog rather than leaving permanently
    expect(insideCount).toBeGreaterThanOrEqual(focusableCount);
  }
}

test.describe('Keyboard navigation and dialog focus trapping', () => {
  test('main flow from Home -> Explore -> Fundraiser -> Donate dialog is reachable with Tab and Enter', async ({ page, isMobile }) => {
    await page.goto('/');
    await expect(page.locator('a.ccard').first()).toBeVisible();

    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();

    const exploreCta = page.locator('.hero-actions').getByRole('link', { name: 'Explore fundraisers' });
    expect(await tabUntilFocused(page, exploreCta, 30)).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/explore$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Explore fundraisers' })).toBeVisible();
    await expect(page.locator('a.ccard').first()).toBeVisible();

    const firstCard = page.locator('a.ccard').first();
    expect(await tabUntilFocused(page, firstCard, 30)).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/f\/.+$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const donateBtn = donateButton(page, isMobile);
    await donateBtn.focus();
    await expect(donateBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('Donate dialog traps focus on Tab and Shift+Tab', async ({ page, isMobile }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    await donateButton(page, isMobile).click();

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await assertFocusTrappedInDialog(page, dialog);
  });

  test('Sign-in dialog traps focus on Tab and Shift+Tab', async ({ page, isMobile }) => {
    await page.goto('/explore');
    await openSignInFromHeader(page, isMobile);

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await assertFocusTrappedInDialog(page, dialog);
  });

  test('Report dialog traps focus on Tab and Shift+Tab', async ({ page }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Report this fundraiser' }).click();

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await assertFocusTrappedInDialog(page, dialog);
  });
});
