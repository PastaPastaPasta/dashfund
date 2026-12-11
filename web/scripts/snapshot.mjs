/**
 * Writes what the site lists right now, and what it counted, into a built site, so a first
 * visit shows it before the network answers:
 *   node scripts/snapshot.mjs <baseUrl of the served build> <build dir> [minimum pool size]
 * It reads the list, the pictures and the totals through the site itself, so the snapshot is
 * exactly what the site would have remembered. Visitors' browsers show the totals as published
 * ones and count them again; `decodeSnapshot` in src/data/remembered.ts reads this format.
 * The minimum (or SNAPSHOT_MINIMUM) is the pool size the published snapshot covers: a count that
 * covers less came from a node that is behind, so it is taken again, and the script fails rather
 * than write it.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { launchBrowser } from './lib.mjs';

const [base, out, minimumArgument = process.env.SNAPSHOT_MINIMUM || '0'] = process.argv.slice(2);
if (!base || !out || !/^\d+$/.test(minimumArgument)) {
  console.error('usage: snapshot.mjs <baseUrl> <buildDir> [minimum pool size]');
  process.exit(2);
}
const minimum = BigInt(minimumArgument);
const ATTEMPTS = 3;
// An earlier snapshot in the build would be served to the page and read back as if it were live.
rmSync(`${out}/snapshot`, { recursive: true, force: true });
rmSync(`${out}/snapshot.json`, { force: true });
/**
 * Waits for the page to finish counting every listed fundraiser that has a key, then for the
 * dates of the donations, and returns what its tally store saved. Null when counting did not
 * finish: the snapshot then goes without totals.
 */
async function countedTotals(page) {
  const done = () =>
    page.evaluate(() => {
      const listKey = Object.keys(localStorage).find((name) => name.endsWith(':list:v1'));
      const key = Object.keys(localStorage).find((name) => name.endsWith(':tallies:v2'));
      if (!listKey || !key) return null;
      const wanted = JSON.parse(localStorage.getItem(listKey)).campaigns.filter((campaign) => campaign.viewingKey && !campaign.duplicate).map((campaign) => campaign.id);
      const tallies = localStorage.getItem(key);
      const campaigns = JSON.parse(tallies).campaigns;
      if (!wanted.every((id) => id in campaigns)) return null;
      const undated = Object.values(campaigns).some((campaign) => campaign.donations.some((donation) => donation.at == null));
      return { key, tallies, undated };
    });
  let found = null;
  for (const deadline = Date.now() + 240_000; !found && Date.now() < deadline; ) {
    found = await done();
    if (!found) await page.waitForTimeout(500);
  }
  if (!found) {
    console.error('the count did not finish; the snapshot goes without totals');
    return null;
  }
  const takenAt = Date.now();
  // Dates come from a public explorer a moment after the count; a donation it cannot date is shown without one.
  for (const deadline = Date.now() + 30_000; found.undated && Date.now() < deadline; ) {
    await page.waitForTimeout(500);
    found = (await done()) ?? found;
  }
  return { key: found.key, tallies: found.tallies, takenAt };
}

/** How many notes of the pool a stored count covers. */
function coverage(tallies) {
  const { next, size } = JSON.parse(tallies);
  return BigInt(size ?? next);
}

/**
 * The count, taken again in a fresh page with empty storage while it covers less than `minimum`,
 * with the page that took it. The count is false when it never covers enough.
 */
async function countedAtLeast(browser, page) {
  for (let attempt = 1; ; attempt += 1) {
    const counted = await countedTotals(page);
    if (!counted || coverage(counted.tallies) >= minimum) return { page, counted };
    console.error(`the count covers ${coverage(counted.tallies)} notes, fewer than the ${minimum} already published (attempt ${attempt} of ${ATTEMPTS})`);
    if (attempt === ATTEMPTS) return { page, counted: false };
    await page.close();
    page = await browser.newPage();
    await page.goto(base);
  }
}

const browser = await launchBrowser();
try {
  const first = await browser.newPage();
  await first.goto(base);
  await first.waitForFunction(() => Object.keys(localStorage).some((key) => key.endsWith(':list:v1')), null, { timeout: 180_000 });
  const { key, list, groups } = await first.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.endsWith(':list:v1'));
    const list = localStorage.getItem(key);
    const groups = JSON.parse(list).campaigns.filter((campaign) => campaign.cover).map((campaign) => campaign.cover.group);
    return { key, list, groups };
  });
  const { page, counted } = await countedAtLeast(browser, first);
  if (counted === false) {
    console.error('no snapshot: every count came from a node behind the published one');
    await browser.close();
    process.exit(1);
  }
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
  writeFileSync(`${out}/snapshot.json`, JSON.stringify({ version: 2, listKey: key, list, talliesKey: counted?.key ?? null, tallies: counted?.tallies ?? null, takenAt: counted?.takenAt ?? Date.now() }));
  const totals = counted ? Object.values(JSON.parse(counted.tallies).campaigns).flatMap((campaign) => campaign.donations) : [];
  console.log(JSON.stringify({ fundraisers: JSON.parse(list).campaigns.length, pictures: covers.length, counted: counted ? Object.keys(JSON.parse(counted.tallies).campaigns).length : 0, donations: totals.length, dash: Number(totals.reduce((sum, donation) => sum + BigInt(donation.credits), 0n)) / 1e11 }));
} finally {
  await browser.close();
}
