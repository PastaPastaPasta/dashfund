import { describe, expect, it } from 'vitest';
import { datesInPage } from './dates';

const bytes = (fill: number) => Array.from({ length: 32 }, () => fill);
const hex = (fill: number) => fill.toString(16).padStart(2, '0').repeat(32);
const data = (...parts: number[][]) => btoa(String.fromCharCode(...parts.flat()));

describe('dating donations from explorer pages', () => {
  it('finds a commitment inside a transition and takes that transition’s time', () => {
    const page = [
      { data: data([1, 2, 3], bytes(0xaa), [9]), timestamp: '2026-12-11T05:00:00.000Z' },
      { data: data(bytes(0xbb), bytes(0xcc)), timestamp: '2026-12-10T05:00:00.000Z' },
    ];
    const found = datesInPage(page, [hex(0xaa), hex(0xcc), hex(0xdd)]);
    expect(found.get(hex(0xaa))).toBe(Date.parse('2026-12-11T05:00:00.000Z'));
    expect(found.get(hex(0xcc))).toBe(Date.parse('2026-12-10T05:00:00.000Z'));
    expect(found.has(hex(0xdd))).toBe(false);
  });

  it('skips entries it cannot read', () => {
    const page = [
      { data: '***', timestamp: '2026-12-11T05:00:00.000Z' },
      { data: data(bytes(0xaa)), timestamp: 'never' },
      { timestamp: '2026-12-11T05:00:00.000Z' },
    ];
    expect(datesInPage(page, [hex(0xaa)]).size).toBe(0);
  });
});
