/**
 * Writes what the site lists right now into a built site, so a first visit shows it before
 * the network answers: node scripts/snapshot.mjs <baseUrl of the served build> <build dir>
 * It reads the list and the pictures through the site itself, so the snapshot is exactly
 * what the site would have remembered. Totals are not part of it.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [base, out] = process.argv.slice(2);
if (!base || !out) {
  console.error('usage: snapshot.mjs <baseUrl> <buildDir>');
  process.exit(2);
}
// An earlier snapshot in the build would be served to the page and read back as if it were live.
rmSync(`${out}/snapshot`, { recursive: true, force: true });
rmSync(`${out}/snapshot.json`, { force: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
try {
  const page = await browser.newPage();
  await page.goto(base);
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.endsWith(':list:v1')), null, { timeout: 180_000 });
  const { key, list, groups } = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.endsWith(':list:v1'));
    const list = localStorage.getItem(key);
    const groups = JSON.parse(list).campaigns.filter((campaign) => campaign.cover).map((campaign) => campaign.cover.group);
    return { key, list, groups };
  });
  // The Explore page shows every listed fundraiser, so every picture gets loaded there.
  await page.goto(new URL('explore', base.endsWith('/') ? base : `${base}/`).href);
  const wanted = new Set(groups).size;
  const stored = () => page.evaluate(async () => (await (await caches.open('dashfund-covers-v1')).keys()).length);
  for (const deadline = Date.now() + 120_000; (await stored()) < wanted; ) {
    if (Date.now() > deadline) {
      console.error('some pictures did not load; the snapshot goes without them');
      break;
    }
    await page.evaluate(() => window.scrollBy(0, 600));
    await page.waitForTimeout(500);
  }
  const covers = await page.evaluate(async () => {
    const cache = await caches.open('dashfund-covers-v1');
    const found = [];
    for (const request of await cache.keys()) {
      const bytes = new Uint8Array(await (await cache.match(request)).arrayBuffer());
      found.push({ group: new URL(request.url).pathname.split('/').at(-2), base64: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')) });
    }
    return found;
  });
  mkdirSync(`${out}/snapshot`, { recursive: true });
  for (const cover of covers) {
    if (!/^[0-9a-f]{64}$/.test(cover.group)) continue;
    writeFileSync(`${out}/snapshot/${cover.group}.webp`, Buffer.from(cover.base64, 'base64'));
  }
  writeFileSync(`${out}/snapshot.json`, JSON.stringify({ key, list, takenAt: Date.now() }));
  console.log(JSON.stringify({ fundraisers: JSON.parse(list).campaigns.length, pictures: covers.length }));
} finally {
  await browser.close();
}
