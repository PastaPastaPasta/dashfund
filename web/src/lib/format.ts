import { CREDITS_PER_DASH } from '@/config';

/** DASH with up to `maxDecimals` decimals and at least two, never rounded to nothing. */
export function formatDash(credits: bigint, maxDecimals = 8): string {
  const whole = credits / CREDITS_PER_DASH;
  const fraction = (credits % CREDITS_PER_DASH).toString().padStart(11, '0').slice(0, maxDecimals);
  const trimmed = fraction.replace(/0+$/, '').padEnd(2, '0');
  if (credits > 0n && whole === 0n && /^0+$/.test(trimmed)) return `< ${'0.'.padEnd(maxDecimals + 1, '0')}1`;
  return `${whole.toLocaleString('en-US')}.${trimmed}`;
}

/** A compact amount for cards: four decimals at most. */
export function formatDashShort(credits: bigint): string {
  return formatDash(credits, 4);
}

/** Parses what a person typed as an amount of DASH. Null when it is not one. */
export function parseDash(text: string): bigint | null {
  const match = /^\s*(\d{0,9})(?:[.,](\d{0,8}))?\s*$/.exec(text);
  if (!match || (!match[1] && !match[2])) return null;
  const whole = BigInt(match[1] || '0');
  const fraction = BigInt((match[2] ?? '').padEnd(8, '0'));
  return whole * CREDITS_PER_DASH + fraction * 1000n;
}

/** The decimal a payment link carries: no grouping, no trailing zeros. */
export function dashDecimal(credits: bigint): string {
  const whole = credits / CREDITS_PER_DASH;
  const fraction = (credits % CREDITS_PER_DASH).toString().padStart(11, '0').slice(0, 8).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

export function percentOf(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 10000n) / whole) / 100;
}

const UNITS: [number, Intl.RelativeTimeFormatUnit][] = [
  [60, 'second'],
  [60, 'minute'],
  [24, 'hour'],
  [30, 'day'],
  [12, 'month'],
  [Infinity, 'year'],
];

export function timeAgo(at: number, now = Date.now()): string {
  let value = Math.max(0, (now - at) / 1000);
  if (value < 45) return 'just now';
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [size, unit] of UNITS) {
    if (value < size) return format.format(-Math.round(value), unit);
    value /= size;
  }
  return '';
}

export function formatDate(at: number): string {
  return new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric' }).format(at);
}

export function daysRunning(createdAt: number, now = Date.now()): number {
  return Math.max(1, Math.ceil((now - createdAt) / 86_400_000));
}

/** `184696c2…f7e8be4`: the two ends of a long id. */
export function middle(text: string, head = 8, tail = 6): string {
  return text.length <= head + tail + 1 ? text : `${text.slice(0, head)}…${text.slice(-tail)}`;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}
