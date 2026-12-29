import { expect, test } from './fixtures';

test.describe('Explore page', () => {
  test('lists all reviewed fundraisers and filters by kind', async ({ page }) => {
    await page.goto('/explore');

    const cards = page.locator('a.ccard');
    await expect(cards).toHaveCount(8);

    const kindGroup = page.getByRole('group', { name: 'Kind' });
    await kindGroup.getByRole('button', { name: 'Projects' }).click();
    await expect(page).toHaveURL(/kind=project/);
    await expect(kindGroup.getByRole('button', { name: 'Projects' })).toHaveAttribute('aria-pressed', 'true');
    await expect(cards).toHaveCount(5);

    await kindGroup.getByRole('button', { name: 'Causes' }).click();
    await expect(page).toHaveURL(/kind=cause/);
    await expect(cards).toHaveCount(3);

    await kindGroup.getByRole('button', { name: 'All' }).click();
    await expect(page).not.toHaveURL(/kind=/);
    await expect(cards).toHaveCount(8);
  });

  test('filters by category and verified totals only', async ({ page }) => {
    await page.goto('/explore');
    const cards = page.locator('a.ccard');
    await expect(cards).toHaveCount(8);

    await page.getByLabel('Category').selectOption('open-source');
    await expect(page).toHaveURL(/category=open-source/);
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText('A Dash point of sale for market vendors in Accra');
    await expect(cards.nth(1)).toContainText('An independent security review of an open-source wallet library');

    await page.getByLabel('Category').selectOption('');
    await expect(cards).toHaveCount(8);

    // Only fundraisers with a public viewing key: hides the meetup campaign, which has none
    const verifiedCheckbox = page.getByRole('checkbox', { name: 'With a public viewing key' });
    await verifiedCheckbox.click();
    await expect(verifiedCheckbox).toBeChecked();
    await expect(page).toHaveURL(/verified=1/);
    await expect(cards).toHaveCount(7);
    await expect(page.getByText('Six Dash evenings in Medellín')).toHaveCount(0);
  });

  test('sorts by Newest, Most raised, and Most donations', async ({ page }) => {
    await page.goto('/explore');
    const titles = page.locator('a.ccard .ccard-title');
    await expect(titles).toHaveCount(8);

    // Default sort is Newest (index 0 was created most recently)
    await expect(titles.first()).toHaveText('A Dash point of sale for market vendors in Accra');

    // Most raised: code (73 DASH) is first
    await page.getByLabel('Sort by').selectOption('raised');
    await expect(page).toHaveURL(/sort=raised/);
    await expect(titles.first()).toHaveText('An independent security review of an open-source wallet library');

    // Most donations: library (8 donations) is first
    await page.getByLabel('Sort by').selectOption('donations');
    await expect(page).toHaveURL(/sort=donations/);
    await expect(titles.first()).toHaveText('Rebuild the flooded reading room in Barangay Lahug');

    await page.getByLabel('Sort by').selectOption('new');
    await expect(page).not.toHaveURL(/sort=/);
    await expect(titles.first()).toHaveText('A Dash point of sale for market vendors in Accra');
  });

  test('shows empty result state and clears filters', async ({ page }) => {
    await page.goto('/explore');
    await expect(page.locator('a.ccard')).toHaveCount(8);

    // No project is in the Animals category
    await page.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Projects' }).click();
    await page.getByLabel('Category').selectOption('animals');

    await expect(page.getByRole('heading', { name: 'Nothing matches those filters' })).toBeVisible();
    await expect(page.locator('a.ccard')).toHaveCount(0);

    await page.getByRole('link', { name: 'Clear filters' }).click();
    await expect(page).toHaveURL(/\/explore$/);
    await expect(page.locator('a.ccard')).toHaveCount(8);
  });

  test('search by text filters fundraisers and combines with the other filters', async ({ page }) => {
    await page.goto('/explore');
    await expect(page.locator('a.ccard')).toHaveCount(8);

    const search = page.getByRole('searchbox', { name: 'Search fundraisers' });
    await search.fill('accra');
    await expect(page).toHaveURL(/q=accra/);
    await expect(page.locator('a.ccard')).toHaveCount(1);
    await expect(page.locator('a.ccard')).toContainText('market vendors in Accra');

    await search.fill('ACCRA vendors');
    await expect(page.locator('a.ccard')).toHaveCount(1);

    await page.getByRole('button', { name: 'Causes' }).click();
    await expect(page.getByRole('heading', { name: 'Nothing matches those filters' })).toBeVisible();

    await page.getByRole('link', { name: 'Clear filters' }).click();
    await expect(search).toHaveValue('');
    await expect(page.locator('a.ccard')).toHaveCount(8);

    await page.goto('/explore?q=luna');
    await expect(search).toHaveValue('luna');
    await expect(page.locator('a.ccard')).toHaveCount(1);
  });
});

test('two filter changes in the same moment both apply', async ({ page }) => {
  await page.goto('/explore');
  await expect(page.locator('a.ccard')).toHaveCount(8);
  await page.evaluate(() => {
    (document.querySelector('[aria-label="Kind"] button:nth-child(2)') as HTMLButtonElement).click();
    const select = document.querySelector('.filter-select select') as HTMLSelectElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(select, 'animals');
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page).toHaveURL(/kind=project/);
  await expect(page).toHaveURL(/category=animals/);
  await expect(page.getByRole('heading', { name: 'Nothing matches those filters' })).toBeVisible();
});
