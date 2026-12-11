import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeCache, encodeCache, mergeDonations, raised, settleSharedAddresses } from './tally.js';

const gift = (position, credits, text = null) => ({ position: BigInt(position), credits: BigInt(credits), text, reference: null });

test('a rescan of the last chunk never counts a donation twice', () => {
  const known = [gift(5, 100), gift(2050, 30)];
  const merged = mergeDonations(known, [gift(2050, 30), gift(2051, 7)]);
  assert.deepEqual(merged.map((donation) => donation.position), [2051n, 2050n, 5n]);
  assert.equal(raised(merged), 137n);
});

test('the cache round-trips amounts beyond 2^53, text and references', () => {
  const reference = Uint8Array.from({ length: 32 }, (_, index) => index);
  const donations = [{ position: 9007199254740993n, credits: 18446744073709551615n, text: 'héllo', reference }];
  const cache = decodeCache(encodeCache(4096n, [{ id: 'a', fingerprint: 'f', donations }]));
  assert.equal(cache.next, 4096n);
  assert.deepEqual(cache.campaigns.get('a'), { fingerprint: 'f', donations });
});

test('a damaged cache reads as empty rather than failing the page', () => {
  for (const text of [null, '', '{', '{"next":"x","campaigns":{}}', '{"next":"1","campaigns":{"a":{"fingerprint":"f","donations":[{"position":"-1","credits":"1"}]}}}']) {
    const cache = decodeCache(text);
    assert.equal(cache.next, 0n);
    assert.equal(cache.campaigns.size, 0);
  }
});

test('one campaign per address keeps the total: reviewed first, then the earliest', () => {
  const campaign = (id, addressHex, createdAt, reviewed = null) => ({ id, addressHex, createdAt, reviewed });
  const settled = settleSharedAddresses([
    campaign('clone', 'aa', 5),
    campaign('original', 'aa', 1),
    campaign('other', 'bb', 9),
    campaign('unreviewed-early', 'cc', 1, false),
    campaign('reviewed-late', 'cc', 8, true),
  ]);
  assert.deepEqual(
    Object.fromEntries(settled.map((entry) => [entry.id, entry.duplicate])),
    { clone: true, original: false, other: false, 'unreviewed-early': true, 'reviewed-late': false },
  );
});
