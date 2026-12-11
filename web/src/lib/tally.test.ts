import { describe, expect, it } from 'vitest';
import type { Donation } from '@/data/types';
import { decodeCache, encodeCache, mergeDonations, raised, settleSharedAddresses } from './tally';

const gift = (position: number, credits: number, at: number | null = null): Donation => ({
  position: BigInt(position),
  credits: BigInt(credits),
  text: null,
  commitment: position.toString(16).padStart(64, '0'),
  at,
});

describe('donation bookkeeping', () => {
  it('never counts a donation twice when the last chunk is read again', () => {
    const merged = mergeDonations([gift(5, 100), gift(2050, 30)], [gift(2050, 30), gift(2051, 7)]);
    expect(merged.map((donation) => donation.position)).toEqual([2051n, 2050n, 5n]);
    expect(raised(merged)).toBe(137n);
  });

  it('keeps a date it already found when a rescan brings the donation without one', () => {
    const merged = mergeDonations([gift(7, 1, 1_800_000_000_000)], [gift(7, 1)]);
    expect(merged[0]?.at).toBe(1_800_000_000_000);
  });

  it('round-trips amounts beyond 2^53, text and dates through the cache', () => {
    const donations: Donation[] = [
      { position: 9007199254740993n, credits: 18446744073709551615n, text: 'héllo', commitment: 'ab'.repeat(32), at: 1_800_000_000_000 },
    ];
    const cache = decodeCache(encodeCache({ next: 9007199254740992n, size: 9007199254740996n, campaigns: new Map([['a', { fingerprint: 'f', donations }]]) }));
    expect(cache.next).toBe(9007199254740992n);
    expect(cache.size).toBe(9007199254740996n);
    expect(cache.campaigns.get('a')).toEqual({ fingerprint: 'f', donations });
  });

  it('reads a cache stored before it carried the pool size', () => {
    const cache = decodeCache('{"next":"2048","campaigns":{}}');
    expect(cache.next).toBe(2048n);
    expect(cache.size).toBeNull();
  });

  it('reads a damaged cache as empty rather than failing the page', () => {
    const bad = [
      null,
      '',
      '{',
      '{"next":"x","campaigns":{}}',
      '{"next":"1","campaigns":{"a":{"fingerprint":"f","donations":[{"position":"-1","credits":"1","commitment":"00"}]}}}',
    ];
    for (const text of bad) {
      const cache = decodeCache(text);
      expect(cache.size).toBeNull();
      expect(cache.next).toBe(0n);
      expect(cache.campaigns.size).toBe(0);
    }
  });

  it('reads a cache that contradicts itself as empty: one that ends before it resumes, or holds a donation beyond its end', () => {
    const donation = '{"position":"6","credits":"1","commitment":"' + '0'.repeat(64) + '"}';
    const contradictory = [
      '{"next":"8","size":"4","campaigns":{}}',
      `{"next":"4","size":"4","campaigns":{"a":{"fingerprint":"f","donations":[${donation}]}}}`,
    ];
    for (const text of contradictory) expect(decodeCache(text)).toEqual({ next: 0n, size: null, campaigns: new Map() });
    expect(decodeCache(`{"next":"4","size":"7","campaigns":{"a":{"fingerprint":"f","donations":[${donation}]}}}`).campaigns.get('a')?.donations).toHaveLength(1);
  });

  it('lets one fundraiser per address keep the total: reviewed first, then the earliest', () => {
    const campaign = (id: string, addressHex: string, createdAt: number, reviewed: boolean | null = null) => ({ id, addressHex, createdAt, reviewed, duplicate: false });
    const settled = settleSharedAddresses([
      campaign('clone', 'aa', 5),
      campaign('original', 'aa', 1),
      campaign('other', 'bb', 9),
      campaign('unreviewed-early', 'cc', 1, false),
      campaign('reviewed-late', 'cc', 8, true),
    ]);
    expect(Object.fromEntries(settled.map((entry) => [entry.id, entry.duplicate]))).toEqual({
      clone: true,
      original: false,
      other: false,
      'unreviewed-early': true,
      'reviewed-late': false,
    });
  });
});
