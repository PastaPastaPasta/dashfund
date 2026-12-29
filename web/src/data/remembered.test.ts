import { describe, expect, it } from 'vitest';
import { encodeCache } from '@/lib/tally';
import { decodeList, decodeSnapshot, encodeList, encodeSnapshot, TALLIES_KEY } from './remembered';
import type { Campaign } from './types';

const campaign: Campaign = {
  id: 'abc',
  idHex: '00',
  ownerId: 'owner',
  revision: 3,
  title: 'Title',
  summary: 'Summary',
  story: 'Story',
  kind: 'cause',
  category: 'animals',
  location: null,
  address: 'tdash1zexample',
  addressHex: 'aa',
  viewingKey: Uint8Array.from([1, 2, 255]),
  goal: 123_456_789_012_345_678n,
  link: null,
  spending: [{ label: 'Vet', credits: 5_000_000_000_000n }],
  cover: { group: 'ff', chunks: 2 },
  closed: false,
  createdAt: 1,
  updatedAt: null,
  reviewed: true,
  review: { ownershipChecked: true, identityChecked: false, evidenceChecked: false, reviewedAt: 2, stale: false, coverDigest: 'ab' },
  duplicate: false,
};

describe('remembered list', () => {
  it('round-trips keys and amounts exactly', () => {
    expect(decodeList(encodeList({ curated: true, campaigns: [campaign, { ...campaign, id: 'def', viewingKey: null, goal: null, spending: [] }] }))).toEqual({
      curated: true,
      campaigns: [campaign, { ...campaign, id: 'def', viewingKey: null, goal: null, spending: [] }],
    });
  });

  it('says how many fundraisers could not be read, so a snapshot can refuse the list', () => {
    expect(JSON.parse(encodeList({ curated: true, campaigns: [campaign], unread: 2 }))).toMatchObject({ unread: 2 });
    expect(JSON.parse(encodeList({ curated: true, campaigns: [campaign] }))).not.toHaveProperty('unread');
  });

  it('ignores text that is not a list it wrote', () => {
    expect(decodeList(null)).toBeUndefined();
    expect(decodeList('not json')).toBeUndefined();
    expect(decodeList('{"campaigns":[{"id":1}]}')).toBeUndefined();
    expect(decodeList('{"campaigns":"x"}')).toBeUndefined();
  });
});

describe('published snapshot', () => {
  const keys = { listKey: 'list-key', talliesKey: 'tallies-key' };
  const donations = [{ position: 8000n, credits: 250_000_000_000n, text: 'for the roof', commitment: 'cd'.repeat(32), at: 1_765_000_000_000 }];
  const tallies = encodeCache({ size: 8539n, campaigns: new Map([['abc', { fingerprint: 'tdash1zexample:0102ff', through: 8539n, donations }]]) });

  it('carries the list and the counted totals with when they were taken', () => {
    const text = encodeSnapshot({ listKey: 'list-key', list: encodeList({ curated: true, campaigns: [campaign] }), talliesKey: 'tallies-key', tallies, takenAt: 1_765_400_000_000 });
    expect(decodeSnapshot(text, keys)).toEqual({
      list: { curated: true, campaigns: [campaign] },
      published: { at: 1_765_400_000_000, tallies: { size: 8539n, campaigns: new Map([['abc', { fingerprint: 'tdash1zexample:0102ff', through: 8539n, donations }]]) } },
    });
  });

  it('ignores totals written for another network or contract', () => {
    const other = decodeSnapshot(encodeSnapshot({ listKey: 'list-key', list: null, talliesKey: 'other', tallies, takenAt: 1 }), keys);
    expect(other).toEqual({ list: undefined, published: undefined });
  });

  it('takes no totals from a snapshot written for the earlier cache format', () => {
    expect(TALLIES_KEY).toMatch(/:tallies:v3$/);
    const earlier = encodeSnapshot({ listKey: 'list-key', list: null, talliesKey: TALLIES_KEY.replace(/v3$/, 'v2'), tallies: JSON.stringify({ next: '8192', size: '8539', campaigns: {} }), takenAt: 1 });
    expect(decodeSnapshot(earlier, { listKey: 'list-key', talliesKey: TALLIES_KEY })).toEqual({ list: undefined, published: undefined });
  });

  it('keeps the size of the pool from a snapshot that has no fundraiser totals', () => {
    const empty = decodeSnapshot(encodeSnapshot({ listKey: 'list-key', list: null, talliesKey: 'tallies-key', tallies: encodeCache({ size: 8539n, campaigns: new Map() }), takenAt: 5 }), keys);
    expect(empty?.published).toEqual({ at: 5, tallies: { size: 8539n, campaigns: new Map() } });
  });

  it('ignores a snapshot in the earlier format, or one that is not a snapshot', () => {
    expect(decodeSnapshot(JSON.stringify({ key: 'list-key', list: encodeList({ curated: true, campaigns: [campaign] }), takenAt: 1 }), keys)).toBeUndefined();
    expect(decodeSnapshot(JSON.stringify({ version: 3, listKey: 'list-key', list: null, takenAt: 1 }), keys)).toBeUndefined();
    expect(decodeSnapshot('<!doctype html>', keys)).toBeUndefined();
    expect(decodeSnapshot(JSON.stringify({ version: 2, takenAt: 'yesterday' }), keys)).toBeUndefined();
  });
});
