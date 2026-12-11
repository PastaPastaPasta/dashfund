import { describe, expect, it } from 'vitest';
import { dashDecimal, formatDash, formatDashShort, middle, parseDash, percentOf, timeAgo } from './format';

describe('amounts', () => {
  it('shows at least two decimals and never rounds a small amount to nothing', () => {
    expect(formatDash(0n)).toBe('0.00');
    expect(formatDash(150_000_000_000n)).toBe('1.50');
    expect(formatDash(49_835_360_000n)).toBe('0.4983536');
    expect(formatDash(1_234_567_800_000_000n)).toBe('12,345.678');
    expect(formatDash(500n)).toBe('< 0.00000001');
    expect(formatDashShort(49_835_360_000n)).toBe('0.4983');
    expect(formatDashShort(900_000n)).toBe('< 0.0001');
  });

  it('reads typed amounts and refuses what is not one', () => {
    expect(parseDash('1')).toBe(100_000_000_000n);
    expect(parseDash('0.5')).toBe(50_000_000_000n);
    expect(parseDash('0,25')).toBe(25_000_000_000n);
    expect(parseDash('.00000001')).toBe(1000n);
    expect(parseDash('')).toBeNull();
    expect(parseDash('abc')).toBeNull();
    expect(parseDash('1.000000001')).toBeNull();
    expect(parseDash('-1')).toBeNull();
  });

  it('writes a link amount without grouping or trailing zeros', () => {
    expect(dashDecimal(100_000_000_000n)).toBe('1');
    expect(dashDecimal(250_000_000_000n)).toBe('2.5');
    expect(dashDecimal(123_456_789_000_000n)).toBe('1234.56789');
  });

  it('computes a share to two decimals', () => {
    expect(percentOf(1n, 3n)).toBe(33.33);
    expect(percentOf(5n, 0n)).toBe(0);
  });
});

describe('text', () => {
  it('describes how long ago something happened', () => {
    const now = 1_800_000_000_000;
    expect(timeAgo(now - 10_000, now)).toBe('just now');
    expect(timeAgo(now - 3 * 60_000, now)).toBe('3 minutes ago');
    expect(timeAgo(now - 26 * 3_600_000, now)).toBe('yesterday');
  });

  it('keeps both ends of a long id', () => {
    expect(middle('tdash1zzlpral2fl04wyq0f20kax8qrj47pewhnyr8t4ktmdu3q')).toBe('tdash1zz…ktmdu3q'.replace('ktmdu3q', 'tmdu3q'));
    expect(middle('short')).toBe('short');
  });
});
