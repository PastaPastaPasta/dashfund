import { assertNoOverflow, expect, SAMPLE_IDS, signInAs, test } from './fixtures';

test.describe('Static pages, not-found route, and document landmarks', () => {
  test('How it works page renders all sections', async ({ page }) => {
    await page.goto('/how-it-works');

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1, name: 'How privacy works here' })).toBeVisible();
    await expect(page.locator('.journey li')).toHaveCount(4);
    await expect(page.getByRole('heading', { level: 2, name: 'Viewing keys' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'For donors' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'For organizers' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'What a verified total proves' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Questions, answered' })).toBeVisible();
    expect(await page.title()).toContain('Dashfund');
  });

  test('About page renders all sections', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1, name: 'Private giving, checked by people' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Nobody holds your money' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'How fundraisers are reviewed' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'What “Verified” means' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Reports' })).toBeVisible();
    expect(await page.title()).toContain('Dashfund');
  });

  test('unknown route renders NotFound state with link home', async ({ page }) => {
    await page.goto('/this-route-does-not-exist');

    await expect(page.getByRole('heading', { name: 'That page does not exist' })).toBeVisible();
    await expect(page.getByText('The link may be old, or mistyped.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to the home page' })).toHaveAttribute('href', '/');
    expect(await page.title()).toContain('Dashfund');
  });

  test('every main route has exactly one h1, a document title, and no horizontal overflow', async ({ page }) => {
    const publicRoutes: { path: string; titleContains: string; waitFor: string }[] = [
      { path: '/explore', titleContains: 'Dashfund', waitFor: 'a.ccard' },
      { path: `/f/${SAMPLE_IDS.market}`, titleContains: 'A Dash point of sale for market vendors in Accra', waitFor: '.words li' },
      { path: '/start', titleContains: 'Dashfund', waitFor: '.wizard' },
      { path: '/dashboard', titleContains: 'Dashfund', waitFor: '.empty' },
      { path: '/how-it-works', titleContains: 'Dashfund', waitFor: '.journey' },
      { path: '/about', titleContains: 'Dashfund', waitFor: '.prose' },
    ];

    for (const route of publicRoutes) {
      await page.goto(route.path);
      await expect(page.locator(route.waitFor).first()).toBeVisible();
      await expect(page.locator('h1'), `Expected exactly 1 h1 on ${route.path}`).toHaveCount(1);
      expect(await page.title(), `Expected title on ${route.path}`).toContain(route.titleContains);
      await assertNoOverflow(page, route.path);
    }

    // Authenticated organizer routes: /dashboard and /dashboard/:id
    await page.goto('/dashboard');
    await signInAs(page, 'organizer');
    await expect(page.locator('.own-list .own').first()).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.title()).toContain('Dashfund');
    await assertNoOverflow(page, '/dashboard (signed in)');

    await page.goto(`/dashboard/${SAMPLE_IDS.library}`);
    await signInAs(page, 'organizer');
    await expect(page.locator('.wizard')).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.title()).toContain('Dashfund');
    await assertNoOverflow(page, `/dashboard/${SAMPLE_IDS.library}`);

    // Authenticated curator route: /review
    await page.goto('/review');
    await signInAs(page, 'curator');
    await expect(page.locator('.rrow').first()).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.title()).toContain('Dashfund');
    await assertNoOverflow(page, '/review (curator)');
  });

  test('Home route has exactly one h1, a document title, and no horizontal overflow', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('a.ccard').first()).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.title()).toContain('Dashfund');
    await assertNoOverflow(page, '/');
  });

  test('NotFound route has exactly one h1', async ({ page }) => {
    await page.goto('/this-route-does-not-exist');
    await expect(page.getByText('That page does not exist')).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
  });

  test('unknown fundraiser page has exactly one h1', async ({ page }) => {
    await page.goto('/f/unknown-fundraiser-id');
    await expect(page.getByText('Fundraiser not found')).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
  });

  test('Review page when signed out has exactly one h1', async ({ page }) => {
    await page.goto('/review');
    await expect(page.getByText('Sign in as a reviewer')).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
  });
});
