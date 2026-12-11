import { describe, expect, it } from 'vitest';
import { bytesDigest, campaignDigest } from './digest';
import type { Campaign } from './types';

const base = {
  id: 'id',
  ownerId: 'owner',
  title: 'Title',
  summary: 'Summary',
  story: 'Story',
  kind: 'cause',
  category: 'animals',
  location: null,
  address: 'tdash1zexample',
  viewingKey: Uint8Array.from([1, 2, 3]),
  goal: 5n,
  link: null,
  spending: [{ label: 'Vet', credits: 5n }],
  cover: { group: 'ff', chunks: 2 },
  closed: false,
} as Parameters<typeof campaignDigest>[0];

describe('campaignDigest', () => {
  it('is the same for the same content, whatever else the object carries', () => {
    const more = { ...base, revision: 9, updatedAt: 123, reviewed: true } as unknown as Campaign;
    expect(campaignDigest(more)).toBe(campaignDigest(base));
    expect(campaignDigest(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes with every field a reader sees', () => {
    const changes: Partial<Record<keyof typeof base, unknown>>[] = [
      { id: 'other' },
      { ownerId: 'other' },
      { title: 'Title!' },
      { summary: 'Other' },
      { story: 'Other' },
      { kind: 'project' },
      { category: 'medical' },
      { location: 'Porto' },
      { address: 'tdash1zother' },
      { viewingKey: Uint8Array.from([1, 2, 4]) },
      { viewingKey: null },
      { goal: 6n },
      { goal: null },
      { link: 'https://example.org/' },
      { spending: [{ label: 'Vet', credits: 6n }] },
      { spending: [{ label: 'Food', credits: 5n }] },
      { spending: [] },
      { cover: { group: 'fe', chunks: 2 } },
      { cover: { group: 'ff', chunks: 3 } },
      { cover: null },
      { closed: true },
    ];
    const digests = new Set(changes.map((change) => campaignDigest({ ...base, ...change } as typeof base)));
    expect(digests.size).toBe(changes.length);
    expect(digests.has(campaignDigest(base))).toBe(false);
  });

  it('cannot be confused by moving text between fields', () => {
    expect(campaignDigest({ ...base, title: 'A', summary: 'BC' })).not.toBe(campaignDigest({ ...base, title: 'AB', summary: 'C' }));
  });
});

describe('bytesDigest', () => {
  it('is SHA-256', () => {
    expect(bytesDigest(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
