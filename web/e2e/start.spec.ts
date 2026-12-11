import { fileURLToPath } from 'node:url';
import { expect, signInAs, TEST_CRYPTO, test } from './fixtures';

const SAMPLE_IMAGE = fileURLToPath(new URL('../public/samples/market.webp', import.meta.url));

test.describe('Start wizard', () => {
  test('validates required fields on each step and supports step navigation', async ({ page }) => {
    await page.goto('/start');
    await signInAs(page, 'organizer');

    // Step 1 (Basics): missing title and summary blocks Continue
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Give the fundraiser a title.');
    await expect(page.getByRole('textbox', { name: /^Title/ })).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('textbox', { name: /^One-line summary/ })).toHaveAttribute('aria-invalid', 'true');

    // Invalid goal also blocks Continue
    await page.getByRole('textbox', { name: /^Title/ }).fill('Community Solar Microgrid');
    await page.getByRole('textbox', { name: /^One-line summary/ }).fill('Shared solar panels for twelve homes.');
    await page.getByRole('textbox', { name: /^Goal in DASH/ }).fill('-10');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('The goal should be an amount like 25.');

    // Valid Basics advances to Step 2 (Story)
    await page.getByRole('textbox', { name: /^Goal in DASH/ }).fill('50');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Step 2 of 4');

    // Step 2 (Story): empty story blocks Continue
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Tell the story.');
    await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveAttribute('aria-invalid', 'true');

    // Invalid non-https link blocks Continue
    await page.getByRole('textbox', { name: /^Story/ }).fill('We are building a shared solar array for twelve households.');
    await page.getByRole('textbox', { name: /^Link/ }).fill('http://example.org/insecure');
    await expect(page.getByRole('alert')).toContainText('Use a link that starts with https://');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Use a link that starts with https://');

    // Fix link and advance to Step 3 (Receiving)
    await page.getByRole('textbox', { name: /^Link/ }).fill('https://example.org/solar');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Step 3 of 4');

    // Step 3 (Receiving): empty address & viewing key block Continue
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Add the address donations go to.');

    // Step navigation via step bar and Back button
    await page.locator('.wizard-steps button').nth(3).click();
    await expect(page.locator('.wizard-status')).toContainText('Step 4 of 4');
    await expect(page.getByText('A few things are missing.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish fundraiser' })).toBeDisabled();

    // Clicking a problem link jumps directly to that step
    await page.locator('.problem-list').getByRole('button', { name: 'Receiving' }).first().click();
    await expect(page.locator('.wizard-status')).toContainText('Add the address donations go to.');

    // Back button returns to Step 2
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Step 2 of 4');
    await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveValue(
      'We are building a shared solar array for twelve households.',
    );
  });

  test('draft survives page reload', async ({ page }) => {
    await page.goto('/start');
    await signInAs(page, 'organizer');

    await page.getByRole('button', { name: 'Someone in need' }).click();
    await page.getByRole('textbox', { name: /^Title/ }).fill('Reload Persistent Fundraiser');
    await page.getByRole('textbox', { name: /^One-line summary/ }).fill('Saved locally while editing.');
    await page.getByRole('combobox', { name: /^Category/ }).selectOption('medical');
    await page.getByRole('textbox', { name: /^Where/ }).fill('Lisbon, Portugal');
    await page.getByRole('textbox', { name: /^Goal in DASH/ }).fill('35');

    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('textbox', { name: /^Story/ }).fill('This draft story must survive reload.');

    await page.reload();

    await expect(page.getByRole('button', { name: 'Someone in need' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('textbox', { name: /^Title/ })).toHaveValue('Reload Persistent Fundraiser');
    await expect(page.getByRole('textbox', { name: /^One-line summary/ })).toHaveValue('Saved locally while editing.');
    await expect(page.getByRole('combobox', { name: /^Category/ })).toHaveValue('medical');
    await expect(page.getByRole('textbox', { name: /^Where/ })).toHaveValue('Lisbon, Portugal');
    await expect(page.getByRole('textbox', { name: /^Goal in DASH/ })).toHaveValue('35');

    await page.locator('.wizard-steps button').nth(1).click();
    await expect(page.getByRole('textbox', { name: /^Story/ })).toHaveValue('This draft story must survive reload.');
  });

  test('validates shielded address and viewing key (wrong network, garbage, default, mismatched)', async ({ page }) => {
    await page.goto('/start');
    await signInAs(page, 'organizer');
    await page.locator('.wizard-steps button').nth(2).click();

    const addressInput = page.getByRole('textbox', { name: /^Shielded address/ });
    const keyInput = page.getByRole('textbox', { name: /^Viewing key/ });

    // Garbage address
    await addressInput.fill('not-a-shielded-address');
    await expect(page.getByRole('alert').first()).toContainText('That is not a shielded address on this network. It starts with tdash1z.');
    await expect(addressInput).toHaveAttribute('aria-invalid', 'true');

    // Wrong-network (mainnet) address
    await addressInput.fill(TEST_CRYPTO.mainnetAddress);
    await expect(page.getByRole('alert').first()).toContainText('That is not a shielded address on this network. It starts with tdash1z.');
    await expect(addressInput).toHaveAttribute('aria-invalid', 'true');

    // Valid testnet address clears address error
    await addressInput.fill(TEST_CRYPTO.freshAddress);
    await expect(addressInput).toHaveAttribute('aria-invalid', 'false');

    // Garbage viewing key
    await keyInput.fill('garbage-key-text');
    await expect(page.getByRole('alert')).toContainText('That is not a viewing key. Copy it again from your wallet.');
    await expect(keyInput).toHaveAttribute('aria-invalid', 'true');

    // Wrong-network (mainnet) viewing key
    await keyInput.fill(TEST_CRYPTO.mainnetViewingKey);
    await expect(page.getByRole('alert')).toContainText('That key is for the other network.');
    await expect(keyInput).toHaveAttribute('aria-invalid', 'true');

    // Valid testnet viewing key that does not match the address
    await keyInput.fill(TEST_CRYPTO.otherViewingKeyHex);
    await expect(page.getByRole('alert')).toContainText('This key does not belong to the address above.');
    await expect(keyInput).toHaveAttribute('aria-invalid', 'true');

    // Account default address (index 0) with matching key is rejected with specific warning
    await addressInput.fill(TEST_CRYPTO.defaultAddress);
    await keyInput.fill(TEST_CRYPTO.marketViewingKeyHex);
    await expect(page.getByRole('alert')).toContainText('This is the account’s main address');
    await expect(keyInput).toHaveAttribute('aria-invalid', 'true');

    // Valid matching fundraising address + viewing key succeeds and requires understanding checkbox
    await addressInput.fill(TEST_CRYPTO.freshAddress);
    await expect(keyInput).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('.hint-ok')).toContainText('Checked: this key reads the address above.');

    // Trying to continue without checking the understanding checkbox blocks
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Confirm that you understand what the key shows.');

    await page.getByText('I understand what publishing this key does.').click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.locator('.wizard-status')).toContainText('Step 4 of 4');
  });

  test('picture upload accepts an image and rejects a non-image', async ({ page }) => {
    await page.goto('/start');
    await signInAs(page, 'organizer');
    await page.locator('.wizard-steps button').nth(1).click();

    const fileInput = page.locator('input[type="file"]');

    // Reject a non-image file
    await fileInput.setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('definitely not an image'),
    });
    await expect(page.getByRole('alert')).toContainText('That file is not a picture this browser can read.');
    await expect(page.locator('.dropzone-preview img')).toHaveCount(0);

    // Accept a valid image file
    await fileInput.setInputFiles(SAMPLE_IMAGE);
    await expect(page.locator('.dropzone-preview img')).toBeVisible();
    await expect(page.locator('.dropzone-text')).toContainText('Your picture');

    // Removing the picture clears the preview
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('.dropzone-preview img')).toHaveCount(0);
    await expect(page.locator('.dropzone-text')).toContainText('No picture yet');
  });

  test('spending items add, remove, and sum on the published fundraiser page', async ({ page }) => {
    await page.goto('/start');
    await signInAs(page, 'organizer');

    // Step 1: Basics
    await page.getByRole('button', { name: 'A project' }).click();
    await page.getByRole('textbox', { name: /^Title/ }).fill('Neighborhood Tool Library');
    await page.getByRole('textbox', { name: /^One-line summary/ }).fill('Borrow drills, ladders, and repair tools for free.');
    await page.getByRole('combobox', { name: /^Category/ }).selectOption('community');
    await page.getByRole('textbox', { name: /^Where/ }).fill('Bologna, Italy');
    await page.getByRole('textbox', { name: /^Goal in DASH/ }).fill('45');
    await page.getByRole('button', { name: 'Continue' }).click();

    // Step 2: Story, picture, spending items (add/remove)
    await page.locator('input[type="file"]').setInputFiles(SAMPLE_IMAGE);
    await expect(page.locator('.dropzone-preview img')).toBeVisible();

    await page.getByRole('textbox', { name: /^Story/ }).fill('A shared shelf of reliable tools anyone on the block can borrow.');

    // Initially 1 item; remove button is disabled
    await expect(page.getByRole('button', { name: 'Remove item 1' })).toBeDisabled();
    await page.getByLabel('Item 1', { exact: true }).fill('Cordless drills');
    await page.getByLabel('Amount for item 1').fill('20');

    await page.getByRole('button', { name: 'Add an item' }).click();
    await page.getByLabel('Item 2', { exact: true }).fill('Temporary item to remove');
    await page.getByLabel('Amount for item 2').fill('99');

    await page.getByRole('button', { name: 'Add an item' }).click();
    await page.getByLabel('Item 3', { exact: true }).fill('Shelving and locks');
    await page.getByLabel('Amount for item 3').fill('25');

    // Remove the middle item
    await page.getByRole('button', { name: 'Remove item 2' }).click();
    await expect(page.getByLabel('Item 2', { exact: true })).toHaveValue('Shelving and locks');
    await expect(page.getByLabel('Amount for item 2')).toHaveValue('25');
    await expect(page.getByLabel('Item 3', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Continue' }).click();

    // Step 3: Receiving
    await page.getByRole('textbox', { name: /^Shielded address/ }).fill(TEST_CRYPTO.freshAddress);
    await page.getByRole('textbox', { name: /^Viewing key/ }).fill(TEST_CRYPTO.marketViewingKeyBech32);
    await expect(page.locator('.hint-ok')).toContainText('Checked: this key reads the address above.');
    await page.getByText('I understand what publishing this key does.').click();
    await page.getByRole('button', { name: 'Continue' }).click();

    // Step 4: Review & publish
    await expect(page.locator('.review-preview')).toContainText('Neighborhood Tool Library');
    await expect(page.locator('.review-preview')).toContainText('Goal 45.00 DASH · Verified total');
    await page.getByRole('button', { name: 'Publish fundraiser' }).click();

    // Lands on the new fundraiser's public page
    await expect(page).toHaveURL(/\/f\/[1-9A-HJ-NP-Za-km-z]+$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Neighborhood Tool Library' })).toBeVisible();
    await expect(page.getByText('A shared shelf of reliable tools anyone on the block can borrow.')).toBeVisible();

    // Spending items and their sum (20 + 25 = 45 DASH) appear on the published page
    await expect(page.locator('.spending li')).toHaveCount(2);
    await expect(page.locator('.spending')).toContainText('Cordless drills');
    await expect(page.locator('.spending')).toContainText('Shelving and locks');
    await expect(page.getByText('The organizer’s own plan, 45.00 DASH in all.')).toBeVisible();

    // Draft was cleared on publish
    const remainingDraft = await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.endsWith(':draft:v1')),
    );
    expect(remainingDraft).toHaveLength(0);
  });

  test('shows the planned total as spending items change, against the goal', async ({ page }) => {
    await page.goto('/start');
    await signInAs(page, 'organizer');
    await page.getByRole('button', { name: 'A project' }).click();
    await page.getByRole('textbox', { name: /^Title/ }).fill('Neighborhood Tool Library');
    await page.getByRole('textbox', { name: /^One-line summary/ }).fill('Borrow drills, ladders, and repair tools for free.');
    await page.getByRole('combobox', { name: /^Category/ }).selectOption('community');
    await page.getByRole('textbox', { name: /^Goal in DASH/ }).fill('45');
    await page.getByRole('button', { name: 'Continue' }).click();

    const total = page.locator('.spending-edit-total');
    await expect(total).toHaveCount(0);
    await page.getByLabel('Item 1', { exact: true }).fill('Cordless drills');
    await page.getByLabel('Amount for item 1').fill('20');
    await expect(total).toHaveText('20.00 DASH planned, your goal is 45.00 DASH');
    await page.getByRole('button', { name: 'Add an item' }).click();
    await page.getByLabel('Item 2', { exact: true }).fill('Shelving and locks');
    await page.getByLabel('Amount for item 2').fill('25');
    await expect(total).toHaveText('45.00 DASH planned, the same as your goal');
    await page.getByRole('button', { name: 'Remove item 1' }).click();
    await expect(total).toHaveText('25.00 DASH planned, your goal is 45.00 DASH');
  });
});
