import { EXPLORER_URL } from '@/config';

/** The transitions that can pay a shielded address: from an address, the pool, an asset lock, an identity. */
const PAYING_TYPES = [15, 16, 18, 21];
const PAGE_SIZE = 100;
/** How far back one visit looks: the newest `MAX_PAGES * PAGE_SIZE` shielded payments. */
const MAX_PAGES = 12;

interface ExplorerTransaction {
  data?: unknown;
  timestamp?: unknown;
}

function binaryOfHex(hex: string): string {
  let out = '';
  for (let index = 0; index < hex.length; index += 2) out += String.fromCharCode(parseInt(hex.slice(index, index + 2), 16));
  return out;
}

/**
 * Which of `commitments` (hex) each transaction of an explorer page carries, with its time.
 * A transition holds its note commitments as plain bytes, so a commitment is found by
 * looking for its 32 bytes in the transition.
 */
export function datesInPage(transactions: ExplorerTransaction[], commitments: string[]): Map<string, number> {
  const wanted = commitments.map((hex) => [hex, binaryOfHex(hex)] as const);
  const found = new Map<string, number>();
  for (const transaction of transactions) {
    if (typeof transaction.data !== 'string' || typeof transaction.timestamp !== 'string') continue;
    const at = Date.parse(transaction.timestamp);
    if (!Number.isFinite(at)) continue;
    let raw: string;
    try {
      raw = atob(transaction.data);
    } catch {
      continue;
    }
    for (const [hex, binary] of wanted) {
      if (!found.has(hex) && raw.includes(binary)) found.set(hex, at);
    }
  }
  return found;
}

/**
 * Asks a public explorer when the donations with these commitments were made, newest
 * payments first, reporting each page's finds as it goes. It is a convenience: a donation it
 * cannot date is still counted, just shown without a time.
 */
export async function findDonationDates(
  commitments: string[],
  onFound: (dates: Map<string, number>) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!EXPLORER_URL || commitments.length === 0) return;
  let missing = [...new Set(commitments)];
  const types = PAYING_TYPES.map((type) => `transaction_type=${type}`).join('&');
  for (let page = 1; page <= MAX_PAGES && missing.length > 0; page++) {
    const response = await fetch(`${EXPLORER_URL}/transactions?limit=${PAGE_SIZE}&order=desc&page=${page}&${types}`, { signal });
    if (!response.ok) return;
    const body = (await response.json()) as { resultSet?: ExplorerTransaction[] };
    const transactions = body.resultSet ?? [];
    const found = datesInPage(transactions, missing);
    if (found.size > 0) {
      onFound(found);
      missing = missing.filter((hex) => !found.has(hex));
    }
    if (transactions.length < PAGE_SIZE) return;
  }
}
