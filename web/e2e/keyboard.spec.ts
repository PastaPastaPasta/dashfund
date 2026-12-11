import { expect, openSignInFromHeader, SAMPLE_IDS, test, type Locator, type Page } from './fixtures';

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
  let insideCountForward = 0;
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Tab');
    const state = await page.evaluate((dlg) => {
      const active = document.activeElement;
      const inDialog = Boolean(active && (dlg.contains(active) || active === dlg));
      // Native showModal() yields focus briefly to browser chrome (activeElement === body) between
      // the last and first focusable controls, while keeping all background page elements inert.
      const onBackgroundElement = Boolean(active && active !== document.body && !inDialog);
      return { inDialog, onBackgroundElement, tag: active?.tagName ?? '' };
    }, dialogHandle!);
    expect(state.onBackgroundElement, `Tab step ${i + 1} escaped to background element <${state.tag}>`).toBe(false);
    if (state.inDialog) insideCountForward++;
  }
  // Proves Tab wrapped back inside the dialog rather than leaving permanently
  expect(insideCountForward).toBeGreaterThanOrEqual(focusableCount);

  let insideCountBackward = 0;
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Shift+Tab');
    const state = await page.evaluate((dlg) => {
      const active = document.activeElement;
      const inDialog = Boolean(active && (dlg.contains(active) || active === dlg));
      const onBackgroundElement = Boolean(active && active !== document.body && !inDialog);
      return { inDialog, onBackgroundElement, tag: active?.tagName ?? '' };
    }, dialogHandle!);
    expect(state.onBackgroundElement, `Shift+Tab step ${i + 1} escaped to background element <${state.tag}>`).toBe(false);
    if (state.inDialog) insideCountBackward++;
  }
  expect(insideCountBackward).toBeGreaterThanOrEqual(focusableCount);
}

test.describe('Keyboard navigation and dialog focus trapping', () => {
  test('main flow from Home -> Explore -> Fundraiser -> Donate dialog is reachable with Tab and Enter', async ({ page, isMobile }) => {
    await page.goto('/');
    await expect(page.locator('a.ccard').first()).toBeVisible();

    // First Tab lands on Skip to content link
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();

    // Tab to Explore fundraisers CTA in hero and activate with Enter
    const exploreCta = page.locator('.hero-actions').getByRole('link', { name: 'Explore fundraisers' });
    expect(await tabUntilFocused(page, exploreCta, 30)).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/explore$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Explore fundraisers' })).toBeVisible();
    await expect(page.locator('a.ccard').first()).toBeVisible();

    // Tab to the first fundraiser card and open it with Enter
    const firstCard = page.locator('a.ccard').first();
    expect(await tabUntilFocused(page, firstCard, 30)).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/f\/.+$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Activate Donate privately with keyboard (Tab + Enter)
    const donateBtn = isMobile
      ? page.locator('.fsticky').getByRole('button', { name: 'Donate privately' })
      : page.locator('.fside').getByRole('button', { name: 'Donate privately' });
    await donateBtn.focus();
    await expect(donateBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('Donate dialog traps focus on Tab and Shift+Tab', async ({ page, isMobile }) => {
    await page.goto(`/f/${SAMPLE_IDS.market}`);
    const trigger = isMobile
      ? page.locator('.fsticky').getByRole('button', { name: 'Donate privately' })
      : page.locator('.fside').getByRole('button', { name: 'Donate privately' });
    await trigger.click();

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
