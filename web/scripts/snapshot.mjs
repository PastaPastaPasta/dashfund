/**
 * Writes what the site lists right now, and what it counted, into a built site, so a first
 * visit shows it before the network answers:
 *   node scripts/snapshot.mjs <baseUrl of the served build> <build dir> [minimum pool size]
 * It reads the list, the pictures and the totals through the site itself, so the snapshot is
 * exactly what the site would have remembered. Visitors' browsers show the totals as published
 * ones and count them again; `decodeSnapshot` in src/data/remembered.ts reads this format.
 * The totals are written once every fundraiser's count reaches the size of the pool the page
 * knows of. The minimum (or SNAPSHOT_MINIMUM) is how far the published snapshot's totals reach:
 * a count that reaches less came from a node that is behind, and the script fails rather than
 * write it.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { launchBrowser } from './lib.mjs';
import { settled } from './settled.mjs';

const [base, out, minimumArgument = process.env.SNAPSHOT_MINIMUM || '0'] = process.argv.slice(2);
if (!base || !out || !/^\d+$/.test(minimumArgument)) {
  console.error('usage: snapshot.mjs <baseUrl> <buildDir> [minimum pool size]');
  process.exit(2);
}
const minimum = BigInt(minimumArgument);
// An earlier snapshot in the build would be served to the page and read back as if it were live.
rmSync(`${out}/snapshot`, { recursive: true, force: true });
rmSync(`${out}/snapshot.json`, { force: true });

/**
 * Waits for the page to settle on a count of every listed fundraiser that has a key, then for
 * the dates of its donations, and returns what its tally store saved with when it settled. A
 * refresh that reads past the count meanwhile is waited for. Null when no count settled in time,
 * and `behind` when the counts never reached the minimum.
 */
async function countedTotals(page) {
  const read = () =>
    page.evaluate(() => {
      const find = (pattern) => Object.keys(localStorage).find((name) => pattern.test(name));
      const listKey = find(/:list:v1$/);
      const key = find(/:tallies:v\d+$/);
      if (!listKey || !key) return null;
      const wanted = JSON.parse(localStorage.getItem(listKey)).campaigns.filter((campaign) => campaign.viewingKey && !campaign.duplicate).map((campaign) => campaign.id);
      return { key, tallies: localStorage.getItem(key), wanted };
    });
  let takenAt = null;
  let taken = null;
  let datesBy = null;
  let behind = null;
  for (const deadline = Date.now() + 270_000; Date.now() < deadline; await page.waitForTimeout(500)) {
    const found = await read();
    const { state, coverage } = found ? settled(found.tallies, found.wanted, minimum) : { state: 'counting' };
    behind = state === 'behind' ? coverage : null;
    if (state === 'counting' || state === 'behind') {
      taken = null;
      continue;
    }
    if (coverage !== taken) takenAt = Date.now();
    taken = coverage;
    // Dates come from a public explorer a moment after the count; a donation it cannot date is shown without one.
    datesBy ??= Date.now() + 30_000;
    if (state === 'done' || Date.now() >= datesBy) return { key: found.key, tallies: found.tallies, takenAt, coverage };
  }
  if (behind !== null) return { behind };
  console.error('the count did not settle; the snapshot goes without totals');
  return null;
}

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  await page.goto(base);
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.endsWith(':list:v1')), null, { timeout: 180_000 });
  // A list that leaves out fundraisers the node failed to return must not replace a whole one.
  const listed = () =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => name.endsWith(':list:v1'));
      return { key, unread: JSON.parse(localStorage.getItem(key)).unread ?? 0 };
    });
  for (let attempt = 1, found = await listed(); found.unread > 0; attempt += 1, found = await listed()) {
    if (attempt === 4) {
      console.error(`no snapshot: ${found.unread} fundraisers could not be read`);
      await browser.close();
      process.exit(1);
    }
    await page.evaluate((key) => localStorage.removeItem(key), found.key);
    await page.reload();
    await page.waitForFunction((key) => localStorage.getItem(key), found.key, { timeout: 60_000 });
  }
  const { key, list, groups } = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.endsWith(':list:v1'));
    const list = localStorage.getItem(key);
    const groups = JSON.parse(list).campaigns.filter((campaign) => campaign.cover).map((campaign) => campaign.cover.group);
    return { key, list, groups };
  });
  const counted = await countedTotals(page);
  if (counted?.behind != null) {
    console.error(`no snapshot: the count covers ${counted.behind} notes, fewer than the ${minimum} already published`);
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
  console.log(JSON.stringify({ fundraisers: JSON.parse(list).campaigns.length, pictures: covers.length, counted: counted ? Object.keys(JSON.parse(counted.tallies).campaigns).length : 0, donations: totals.length, dash: Number(totals.reduce((sum, donation) => sum + BigInt(donation.credits), 0n)) / 1e11, coverage: counted ? Number(counted.coverage) : null }));
} finally {
  await browser.close();
}
