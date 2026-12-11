/** Screenshots of the built site: node scripts/shots.mjs <baseUrl> <outDir> [campaignId] [hiddenCampaignId] */
import { chromium } from 'playwright-core';

const [base, out, campaignId, hiddenId] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const sizes = { desktop: { width: 1440, height: 900 }, narrow: { width: 900, height: 800 }, mobile: { width: 390, height: 844 } };
const problems = [];
for (const scheme of ['light', 'dark']) {
  for (const [name, viewport] of Object.entries(sizes)) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: scheme });
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(`${name}/${scheme}: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') problems.push(`${name}/${scheme}: ${message.text()}`); });
    await page.goto(`${base}/#/`);
    await page.waitForSelector('.chip-verified, .chip-plain, .notice', { timeout: 90_000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/home-${name}-${scheme}.png`, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) problems.push(`${name}/${scheme}: home overflows by ${overflow}px`);
    if (campaignId) {
      await page.goto(`${base}/#/f/${campaignId}`);
      await page.waitForSelector('.panel .chip-verified, .panel .chip-plain', { timeout: 90_000 });
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${out}/campaign-${name}-${scheme}.png`, fullPage: true });
      const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (pageOverflow > 0) problems.push(`${name}/${scheme}: campaign overflows by ${pageOverflow}px`);
      await page.click('.panel .button');
      await page.waitForSelector('dialog[open] .qr svg');
      await page.screenshot({ path: `${out}/donate-${name}-${scheme}.png` });
    }
    if (hiddenId && name === 'desktop') {
      await page.goto(`${base}/#/`);
      await page.waitForSelector('.chip-verified, .chip-plain, .notice', { timeout: 90_000 });
      if (await page.locator(`a[href="#/f/${hiddenId}"]`).count()) problems.push(`${scheme}: ${hiddenId} is listed on the home page`);
      await page.goto(`${base}/#/f/${hiddenId}`);
      await page.waitForSelector('.panel .chip-verified, .panel .chip-plain', { timeout: 90_000 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/hidden-${name}-${scheme}.png`, fullPage: true });
      if (await page.locator('.panel .chip-verified').count()) problems.push(`${scheme}: ${hiddenId} shows a verified total`);
    }
    await context.close();
  }
}
await browser.close();
console.log(problems.length ? problems.join('\n') : 'no console errors, no overflow');
