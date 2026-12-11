import { describe, expect, it } from 'vitest';
import type { Donation } from '@/data/types';
import { coverage, decodeCache, encodeCache, mergeDonations, raised, settleSharedAddresses } from './tally';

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
    const cache = decodeCache(encodeCache({ size: 9007199254740996n, campaigns: new Map([['a', { fingerprint: 'f', through: 9007199254740995n, donations }]]) }));
    expect(cache.size).toBe(9007199254740996n);
    expect(cache.campaigns.get('a')).toEqual({ fingerprint: 'f', through: 9007199254740995n, donations });
  });

  it('reads a damaged cache as empty rather than failing the page', () => {
    const bad = [null, '', '{', '{"size":"x","campaigns":{}}', '{"size":"4"}', '{"next":"2048","campaigns":{}}'];
    for (const text of bad) expect(decodeCache(text)).toEqual({ size: 0n, campaigns: new Map() });
  });

  it('drops only the counts that contradict themselves: a donation at or beyond its end, or an end beyond the pool', () => {
    const row = (through: string, position: string) => ({ fingerprint: 'f', through, donations: [{ position, credits: '1', commitment: '0'.repeat(64) }] });
    const text = JSON.stringify({
      size: '8',
      campaigns: { at: row('6', '6'), beyond: row('6', '7'), past: row('9', '1'), unended: { fingerprint: 'f', donations: [] }, broken: row('6', '-1'), kept: row('7', '6') },
    });
    const cache = decodeCache(text);
    expect(cache.size).toBe(8n);
    expect([...cache.campaigns.keys()]).toEqual(['kept']);
    expect(cache.campaigns.get('kept')).toMatchObject({ through: 7n, donations: [{ position: 6n }] });
  });

  it('says how far every count in a cache is complete', () => {
    const row = (through: bigint) => ({ fingerprint: 'f', through, donations: [] });
    expect(coverage({ size: 2048n, campaigns: new Map() })).toBe(2048n);
    expect(coverage({ size: 2048n, campaigns: new Map([['a', row(2048n)], ['b', row(2047n)]]) })).toBe(2047n);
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
