/**
 * Approves every fundraiser waiting in the review queue, as the reviewer, by driving the real
 * site: node scripts/testnet-approve.mjs <baseUrl> <reviewerRole>
 * Ticks "organizer can read payments" only where the viewing key matches the address.
 */
import { chromium } from 'playwright-core';
import { readState } from './lib.mjs';

const [base, role] = process.argv.slice(2);
const state = readState(role);
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
page.on('pageerror', (error) => console.error('page error:', error.message));
try {
  await page.goto(`${base}/review`);
  await page.getByRole('button', { name: 'Sign in' }).last().click();
  await page.getByRole('button', { name: 'Other ways to sign in' }).click();
  await page.getByLabel('Identity ID').fill(state.identityId);
  await page.getByLabel('High-level authentication key').fill(state.keys.find((entry) => entry.id === 2).wif);
  await page.getByRole('button', { name: 'Sign in with this key' }).click();
  await page.waitForSelector('.review-tabs', { timeout: 120_000 });
  await page.waitForSelector('.rrow h3 a, .empty', { timeout: 120_000 });
  let approved = 0;
  for (;;) {
    const row = page.locator('.rrow').filter({ has: page.getByRole('button', { name: /Approve/ }) }).first();
    if (!(await row.count())) break;
    const title = await row.locator('h3').textContent();
    await row.locator('.rrow-facts .chip').first().waitFor();
    await page.waitForTimeout(1500);
    if (await row.locator('.chip-verified').count()) await row.getByText('Organizer can read payments to the address').click();
    await row.getByRole('button', { name: /Approve/ }).click();
    await page.getByText('Approved and listed').waitFor({ timeout: 180_000 });
    await page.waitForFunction((heading) => ![...document.querySelectorAll('.rrow h3')].some((node) => node.textContent === heading), title, { timeout: 120_000 });
    approved += 1;
    console.log(`approved: ${title}`);
  }
  console.log(JSON.stringify({ approved }));
} catch (error) {
  await page.screenshot({ path: '/work/tmp/testnet-approve.png', fullPage: true }).catch(() => {});
  console.error(`FAILED: ${String(error).split('\n')[0]} | toast: ${await page.locator('.toast').textContent().catch(() => '')}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
