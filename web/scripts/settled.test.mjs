import { describe, expect, it } from 'vitest';
import { settled } from './settled.mjs';

const donation = (position, at = 1) => ({ position: String(position), credits: '1', text: null, commitment: '0'.repeat(64), at });
const text = (size, rows) => JSON.stringify({ size: String(size), campaigns: Object.fromEntries(Object.entries(rows).map(([id, [through, ...donations]]) => [id, { fingerprint: 'f', through: String(through), donations }])) });

describe('when a snapshot may be taken', () => {
  it('waits until every fundraiser with a key is counted', () => {
    expect(settled(null, ['a'], 0n).state).toBe('counting');
    expect(settled('{', ['a'], 0n).state).toBe('counting');
    expect(settled(text(4, { a: [4] }), ['a', 'b'], 0n).state).toBe('counting');
  });

  it('waits for the next completed count when a refresh has read past the one stored', () => {
    const read = text(2048, { a: [2047, donation(0)], b: [2047] });
    expect(settled(read, ['a', 'b'], 0n)).toEqual({ state: 'counting', coverage: 2047n });
    expect(settled(text(2048, { a: [2048, donation(0)], b: [2048, donation(2047)] }), ['a', 'b'], 0n)).toEqual({ state: 'done', coverage: 2048n });
  });

  it('counts a stored count that does not say how far it reaches as not counted yet', () => {
    expect(settled(JSON.stringify({ next: '0', size: '4', campaigns: { a: { fingerprint: 'f', donations: [] } } }), ['a'], 0n).state).toBe('counting');
  });

  it('says a completed count is behind when it covers less than the published one', () => {
    expect(settled(text(2047, { a: [2047] }), ['a'], 2048n)).toEqual({ state: 'behind', coverage: 2047n });
    expect(settled(text(2048, { a: [2048] }), ['a'], 2048n).state).toBe('done');
  });

  it('waits for dates only once the count is complete, and takes a count with nothing to count', () => {
    expect(settled(text(9, { a: [9, donation(3, null)] }), ['a'], 0n).state).toBe('dating');
    expect(settled(text(9, {}), [], 9n)).toEqual({ state: 'done', coverage: 9n });
  });
});
