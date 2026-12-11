import { assertNoOverflow, expect, openNavLink, test } from './fixtures';

test.describe('Home page', () => {
  test('renders hero, featured ledger, totals, shelves, and testnet notice', async ({ page }) => {
    await page.goto('/');

    // Testnet notice bar
    const testnetBar = page.getByRole('note');
    await expect(testnetBar).toBeVisible();
    await expect(testnetBar).toContainText('Test network.');
    await expect(testnetBar).toContainText('Fundraisers here are examples and the DASH is test money.');

    // Hero
    await expect(page.getByRole('heading', { level: 1, name: 'Give without a name. Raise with proof.' })).toBeVisible();
    await expect(page.locator('.hero-actions').getByRole('link', { name: 'Start a fundraiser' })).toHaveAttribute('href', '/start');
    await expect(page.locator('.hero-actions').getByRole('link', { name: 'Explore fundraisers' })).toHaveAttribute('href', '/explore');

    // Featured fundraiser ledger (library has 8 donations, the most of any verified listed campaign)
    const ledger = page.locator('a.ledger');
    await expect(ledger).toBeVisible();
    await expect(ledger).toContainText('Rebuild the flooded reading room in Barangay Lahug');
    await expect(ledger).toContainText('Verified');
    await expect(ledger).toContainText('20.90 DASH');

    // Site-wide totals settle (7 verified reviewed fundraisers sum to 199.95 DASH across 40 donations; 8 live)
    await expect(page.locator('.stats-total')).toContainText('199.95');
    await expect(page.locator('.stats-total')).toContainText('DASH');
    await expect(page.locator('.stats-side')).toContainText('40');
    await expect(page.locator('.stats-side')).toContainText('8');

    // Ticker of latest donations
    await expect(page.getByLabel('Latest donations')).toBeVisible();

    // Featured shelves
    await expect(page.getByRole('heading', { level: 2, name: 'Support a project' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Help someone in need' })).toBeVisible();
    await expect(page.locator('a.ccard')).toHaveCount(6);
  });

  test('navigation links reach Explore, How it works, About, Start, and back Home', async ({ page, isMobile }) => {
    await page.goto('/');
    await expect(page.locator('a.ccard').first()).toBeVisible();
    await assertNoOverflow(page, 'home');

    await openNavLink(page, 'Explore', isMobile);
    await expect(page).toHaveURL(/\/explore$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Explore fundraisers' })).toBeVisible();
    await assertNoOverflow(page, 'explore');

    await openNavLink(page, 'How it works', isMobile);
    await expect(page).toHaveURL(/\/how-it-works$/);
    await expect(page.getByRole('heading', { level: 1, name: 'How privacy works here' })).toBeVisible();
    await assertNoOverflow(page, 'how-it-works');

    await openNavLink(page, 'About', isMobile);
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Private giving, checked by people' })).toBeVisible();
    await assertNoOverflow(page, 'about');

    await openNavLink(page, 'Start a fundraiser', isMobile);
    await expect(page).toHaveURL(/\/start$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Start a fundraiser' })).toBeVisible();
    await assertNoOverflow(page, 'start');

    await page.locator('header').getByRole('link', { name: 'Dashfund home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Give without a name. Raise with proof.' })).toBeVisible();
  });

  test('theme toggle switches theme and persists across reload', async ({ page }) => {
    await page.goto('/');

    const toDark = page.getByRole('button', { name: 'Use dark theme' });
    await expect(toDark).toBeVisible();
    await toDark.click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Use light theme' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('dashfund:theme'))).toBe('dark');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Use light theme' })).toBeVisible();

    await page.getByRole('button', { name: 'Use light theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Use dark theme' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('dashfund:theme'))).toBe('light');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('FAQ accordion opens and closes answers', async ({ page }) => {
    await page.goto('/');
    const question = page.getByRole('button', { name: 'How do I donate?' });
    await expect(question).toHaveAttribute('aria-expanded', 'false');
    await question.click();
    await expect(question).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#faq-0')).toBeVisible();
    await question.click();
    await expect(question).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#faq-0')).toBeHidden();
  });
});
