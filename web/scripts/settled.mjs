/** How far a stored count (`encodeCache` in src/lib/tally.ts) is complete: its least `through`, or its `size` when it holds none. */
export function coverage(cache) {
  return Object.values(cache.campaigns).reduce((low, { through }) => (BigInt(through) < low ? BigInt(through) : low), BigInt(cache.size));
}

/**
 * Where the count a page stored stands, for a snapshot that needs every fundraiser in `wanted`
 * counted at least over `minimum` notes: 'counting' until every one is counted to the size the
 * page knows of, 'behind' when that covers less than `minimum`, then 'dating' while a donation
 * has no date yet, and 'done'.
 */
export function settled(text, wanted, minimum) {
  try {
    const cache = JSON.parse(text);
    if (!wanted.every((id) => id in cache.campaigns)) return { state: 'counting', coverage: null };
    const covered = coverage(cache);
    if (covered < BigInt(cache.size)) return { state: 'counting', coverage: covered };
    if (covered < minimum) return { state: 'behind', coverage: covered };
    const undated = Object.values(cache.campaigns).some((row) => row.donations.some((donation) => donation.at == null));
    return { state: undated ? 'dating' : 'done', coverage: covered };
  } catch {
    return { state: 'counting', coverage: null };
  }
}
