import { describe, expect, it } from 'vitest';
import { decodeList, encodeList } from './remembered';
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

  it('ignores text that is not a list it wrote', () => {
    expect(decodeList(null)).toBeUndefined();
    expect(decodeList('not json')).toBeUndefined();
    expect(decodeList('{"campaigns":[{"id":1}]}')).toBeUndefined();
    expect(decodeList('{"campaigns":"x"}')).toBeUndefined();
  });
});
