/**
 * Exercises the write paths on the live site with real identities:
 *   node scripts/testnet-smoke.mjs <baseUrl> <organizerRole> <reporterRole> <reviewerRole> <fundraiser title>
 * The organizer closes and reopens their fundraiser, the reporter reports it, the reviewer
 * sees the report and approves the changes, and a signed-out visitor sees it listed again.
 */
import { chromium } from 'playwright-core';
import { readState } from './lib.mjs';

const [base, organizerRole, reporterRole, reviewerRole, title] = process.argv.slice(2);
const WAIT = { timeout: 180_000 };
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const steps = [];
const step = (name) => {
  steps.push(name);
  console.log(`ok: ${name}`);
};

async function visitor(role) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    throw new Error(`page error: ${error.message}`);
  });
  await page.goto(`${base}/`);
  if (role) {
    const state = readState(role);
    await page.locator('header').getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('button', { name: 'Other ways to sign in' }).click();
    await page.getByLabel('Identity ID').fill(state.identityId);
    await page.getByLabel('High-level authentication key').fill(state.keys.find((entry) => entry.id === 2).wif);
    await page.getByRole('button', { name: 'Sign in with this key' }).click();
    await page.waitForSelector('.account-trigger', WAIT);
  }
  return { context, page };
}

async function editOwn(page, change) {
  await page.locator('.account-trigger').click();
  await page.getByRole('menuitem', { name: 'Your fundraisers' }).click();
  const row = page.locator('.own-list .own').filter({ hasText: title });
  await row.getByRole('link', { name: 'Edit' }).click(WAIT);
  await page.getByRole('heading', { level: 1, name: 'Edit fundraiser' }).waitFor();
  await page.getByRole('textbox', { name: /^Title/ }).waitFor(WAIT);
  await page.locator('.wizard-steps button').nth(3).click();
  await change();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForURL(/\/f\//, WAIT);
}

let failed = false;
try {
  const organizer = await visitor(organizerRole);
  await editOwn(organizer.page, () => organizer.page.getByRole('checkbox', { name: /Close this fundraiser/ }).check());
  await organizer.page.locator('.fchips').getByText('Closed').waitFor(WAIT);
  await organizer.page.locator('.fside').getByRole('button', { name: 'This fundraiser is closed' }).waitFor();
  step('organizer closed the fundraiser; its page says so and stops taking donations');

  await editOwn(organizer.page, () => organizer.page.getByRole('checkbox', { name: /Close this fundraiser/ }).uncheck());
  await organizer.page.locator('.fchips').getByText('Changed since review').waitFor(WAIT);
  await organizer.page.locator('.account-trigger').click();
  await organizer.page.getByRole('menuitem', { name: 'Your fundraisers' }).click();
  await organizer.page.locator('.own-list .own').filter({ hasText: title }).getByText('Changes in review').waitFor(WAIT);
  step('organizer reopened it; page and dashboard show it waiting for review again');
  await organizer.context.close();

  const outsider = await visitor(null);
  await outsider.page.goto(`${base}/explore`);
  await outsider.page.locator('a.ccard').first().waitFor(WAIT);
  if (await outsider.page.locator('a.ccard').filter({ hasText: title }).count()) throw new Error('an edited fundraiser is still listed before re-review');
  step('a signed-out visitor no longer finds it in the listings');
  await outsider.context.close();

  const reporter = await visitor(reporterRole);
  const reviewer = await visitor(reviewerRole);
  await reviewer.page.goto(`${base}/review`);
  await reviewer.page.locator('.review-tabs').waitFor(WAIT);
  const waiting = reviewer.page.locator('.rrow').filter({ hasText: title });
  await waiting.getByText('Edited since it was approved').waitFor(WAIT);
  step('reviewer sees it back in the queue, marked as edited');
  const link = await waiting.locator('h3 a').getAttribute('href');

  await reporter.page.goto(new URL(link, base).href);
  if (!(await reporter.page.locator('.account-trigger').count())) throw new Error('the reporter was signed out by a page load');
  await reporter.page.getByRole('button', { name: 'Report this fundraiser' }).click(WAIT);
  const dialog = reporter.page.locator('dialog[open]');
  await dialog.getByRole('radio', { name: 'Something else' }).check();
  await dialog.getByLabel(/^What should the reviewer know/).fill('Automated testnet check. Please ignore.');
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await reporter.page.locator('.toast').getByText('Report sent').waitFor(WAIT);
  step('a signed-in reader reported it');
  await reporter.context.close();

  await reviewer.page.reload();
  if (!(await reviewer.page.locator('.account-trigger').count())) throw new Error('the reviewer was signed out by a reload');
  await reviewer.page.locator('.review-tabs').waitFor(WAIT);
  await reviewer.page.getByRole('button', { name: /Reported/ }).click();
  await reviewer.page.locator('.rrow').filter({ hasText: title }).getByText('Automated testnet check. Please ignore.').waitFor(WAIT);
  step('reviewer sees the report with its text');

  await reviewer.page.getByRole('button', { name: /Waiting/ }).click();
  const row = reviewer.page.locator('.rrow').filter({ hasText: title });
  await row.getByText('Organizer can read payments to the address').click();
  await row.getByRole('button', { name: 'Approve changes' }).click();
  await reviewer.page.getByText('Approved and listed').waitFor(WAIT);
  await row.waitFor({ state: 'detached', ...WAIT });
  step('reviewer approved the changes and the row left the queue at once');
  await reviewer.context.close();

  const visitorAgain = await visitor(null);
  await visitorAgain.page.goto(`${base}/explore`);
  await visitorAgain.page.locator('a.ccard').filter({ hasText: title }).waitFor(WAIT);
  step('a signed-out visitor finds it listed again');
  await visitorAgain.context.close();
} catch (error) {
  failed = true;
  for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: `/work/tmp/testnet-smoke-${steps.length}.png`, fullPage: true }).catch(() => {});
  console.error(`FAILED after "${steps.at(-1) ?? 'start'}": ${String(error).split('\n')[0]}`);
} finally {
  await browser.close();
}
console.log(JSON.stringify({ passed: steps.length, failed }));
process.exit(failed ? 1 : 0);
