/**
 * Creates one sample fundraiser on the test network by driving the real site in a browser:
 * signs in with a key, fills the four steps, uploads the picture and publishes.
 *
 *   node scripts/testnet-create.mjs <baseUrl> <role> <sampleSlug>
 *
 * <role> names the state file of the identity that will own it (see provision-identity.mjs).
 */
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { readState } from './lib.mjs';

const [base, role, slug] = process.argv.slice(2);
const state = readState(role);
const samplesSource = readFileSync(new URL('../src/data/samples.ts', import.meta.url), 'utf8');
const samples = JSON.parse(samplesSource.slice(samplesSource.indexOf('= [') + 2, samplesSource.lastIndexOf(']') + 1));
const sample = samples.find((entry) => entry.slug === slug);
if (!state?.identityId || !sample) {
  console.error('usage: testnet-create.mjs <baseUrl> <role> <sampleSlug>');
  process.exit(2);
}
const scale = Number(process.env.SCALE ?? 1);
const scaled = (amount) => String(Math.round(amount * scale * 1e6) / 1e6);
const key = state.keys.find((entry) => entry.id === 2).wif;
const picture = new URL(`../public/samples/${slug}.webp`, import.meta.url).pathname;

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
page.on('pageerror', (error) => console.error('page error:', error.message));
try {
  await page.goto(`${base}/start`);
  await page.getByRole('button', { name: 'Sign in now' }).click();
  await page.getByRole('button', { name: 'Other ways to sign in' }).click();
  await page.getByLabel('Identity ID').fill(state.identityId);
  await page.getByLabel('High-level authentication key').fill(key);
  await page.getByRole('button', { name: 'Sign in with this key' }).click();
  await page.waitForSelector('.account-trigger', { timeout: 120_000 });

  await page.getByRole('button', { name: sample.kind === 'project' ? 'A project' : 'Someone in need' }).click();
  await page.getByRole('textbox', { name: /^Title/ }).fill(sample.title);
  await page.getByRole('textbox', { name: /^One-line summary/ }).fill(sample.summary);
  await page.getByRole('combobox', { name: /^Category/ }).selectOption(sample.category);
  if (sample.location) await page.getByRole('textbox', { name: /^Where/ }).fill(sample.location);
  await page.getByRole('textbox', { name: /^Goal in DASH/ }).fill(scaled(sample.goal));
  await page.getByRole('button', { name: 'Continue' }).click();

  if (existsSync(picture)) {
    await page.locator('input[type=file]').setInputFiles(picture);
    await page.waitForSelector('.dropzone-preview img', { timeout: 30_000 });
  }
  await page.getByRole('textbox', { name: /^Story/ }).fill(sample.story);
  for (const [index, [label, amount]] of sample.spending.entries()) {
    if (index > 0) await page.getByRole('button', { name: 'Add an item' }).click();
    await page.getByLabel(`Item ${index + 1}`, { exact: true }).fill(label);
    await page.getByLabel(`Amount for item ${index + 1}`).fill(scaled(amount));
  }
  if (sample.link) await page.getByRole('textbox', { name: /^Link/ }).fill(sample.link);
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByRole('textbox', { name: /^Shielded address/ }).fill(sample.address);
  if (process.env.WITHOUT_KEY === slug) {
    await page.getByText('Publish without a viewing key').click();
  } else {
    await page.getByRole('textbox', { name: /^Viewing key/ }).fill(sample.viewingKey);
    await page.getByText('I understand what publishing this key does.').click();
  }
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Publish fundraiser' }).click();
  await page.waitForURL(/\/f\/[1-9A-HJ-NP-Za-km-z]{32,44}$/, { timeout: 600_000 });
  console.log(JSON.stringify({ slug, role, campaignId: page.url().split('/f/')[1] }));
} catch (error) {
  await page.screenshot({ path: `/work/tmp/testnet-create-${slug}.png`, fullPage: true }).catch(() => {});
  const toast = await page.locator('.toast').textContent().catch(() => '');
  console.error(`FAILED ${slug}: ${String(error).split('\n')[0]} | toast: ${toast} | status: ${await page.locator('.wizard-status').textContent().catch(() => '')}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
