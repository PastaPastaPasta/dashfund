import type { SpendingLine } from './types';

/** "How the funds will be used" as the contract stores it: one `credits<TAB>label` line per item. */
export function encodeSpending(lines: SpendingLine[]): string {
  return lines
    .filter((line) => line.label.trim() && line.credits > 0n)
    .map((line) => `${line.credits}\t${line.label.trim().replace(/[\t\n\r]/g, ' ')}`)
    .join('\n');
}

export function decodeSpending(text: unknown): SpendingLine[] {
  if (typeof text !== 'string') return [];
  const lines: SpendingLine[] = [];
  for (const row of text.split('\n')) {
    const match = /^(\d{1,19})\t(.{1,80})$/.exec(row);
    if (match) lines.push({ credits: BigInt(match[1]!), label: match[2]!.trim() });
  }
  return lines.slice(0, 12);
}
