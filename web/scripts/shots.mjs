/**
 * Screenshots of a running build: node scripts/shots.mjs <baseUrl> <outDir> [filter]
 * Meant for the sample-data build (VITE_FIXTURE=1), where every state is reachable.
 */
import { chromium } from 'playwright-core';

const [base, out, filter] = process.argv.slice(2);
const FIRST = '1111111111111111111111111111111211111111111';
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const sizes = { desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 }, mobile: { width: 390, height: 844 } };
const problems = [];

const pages = {
  home: async (page) => { await page.goto(`${base}/`); await page.waitForSelector('.ccard-title:not(:has(.skeleton))'); },
  explore: async (page) => { await page.goto(`${base}/explore`); await page.waitForSelector('a.ccard'); },
  fundraiser: async (page) => { await page.goto(`${base}/`); await page.waitForSelector('a.ccard'); await page.locator('a.ccard').nth(4).click(); await page.waitForSelector('.words li, .words-empty'); },
  donate: async (page) => { await page.goto(`${base}/`); await page.waitForSelector('a.ccard'); await page.locator('a.ccard').nth(4).click(); await page.waitForSelector('.fside .btn'); await page.locator('.fside .btn, .fsticky .btn').locator('visible=true').first().click(); await page.waitForSelector('dialog[open] .notice'); },
  signin: async (page) => { await page.goto(`${base}/dashboard`); await page.locator('.empty .btn').click(); await page.waitForSelector('dialog[open] .qr svg'); },
  start: async (page) => { await page.goto(`${base}/start`); await page.waitForSelector('.wizard'); },
  start3: async (page) => { await page.goto(`${base}/start`); await page.waitForSelector('.wizard'); await page.locator('.wizard-steps button').nth(2).click(); await page.waitForSelector('.textarea-key'); },
  dashboard: async (page) => { await page.goto(`${base}/dashboard`); await page.evaluate(() => window.__dashfundFixture.signInAs('organizer')); await page.waitForSelector('.own h3 a'); },
  review: async (page) => { await page.goto(`${base}/review`); await page.evaluate(() => window.__dashfundFixture.signInAs('curator')); await page.waitForSelector('.rrow h3 a'); },
  how: async (page) => { await page.goto(`${base}/how-it-works`); await page.waitForSelector('.journey'); },
  about: async (page) => { await page.goto(`${base}/about`); await page.waitForSelector('.prose'); },
};

for (const scheme of ['light', 'dark']) {
  for (const [name, viewport] of Object.entries(sizes)) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: name === 'mobile' ? 2 : 1, colorScheme: scheme });
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(`${name}/${scheme}: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') problems.push(`${name}/${scheme}: ${message.text()}`); });
    for (const [key, open] of Object.entries(pages)) {
      if (filter && !filter.split(',').includes(key) && !filter.split(',').includes(`${key}-${name}-${scheme}`)) continue;
      try {
        await open(page);
        const modal = ['donate', 'signin'].includes(key);
        if (!modal) {
          await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
        }
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${out}/${key}-${name}-${scheme}.png`, fullPage: !modal });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 0) problems.push(`${name}/${scheme}: ${key} overflows by ${overflow}px`);
      } catch (error) {
        problems.push(`${name}/${scheme}: ${key} failed: ${String(error).split('\n')[0]}`);
      }
    }
    await context.close();
  }
}
await browser.close();
console.log(problems.length ? problems.join('\n') : 'no console errors, no overflow');
void FIRST;
