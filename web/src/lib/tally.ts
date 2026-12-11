import type { Donation } from '@/data/types';

/** `known` with `fresh` laid over it by pool position, newest first. Dates already found are kept. */
export function mergeDonations(known: Donation[], fresh: Donation[]): Donation[] {
  const byPosition = new Map(known.map((donation) => [donation.position, donation]));
  for (const donation of fresh) {
    const earlier = byPosition.get(donation.position);
    byPosition.set(donation.position, earlier?.at != null && donation.at == null ? { ...donation, at: earlier.at } : donation);
  }
  return [...byPosition.values()].sort((a, b) => (a.position < b.position ? 1 : a.position > b.position ? -1 : 0));
}

export function raised(donations: Donation[]): bigint {
  return donations.reduce((sum, donation) => sum + donation.credits, 0n);
}

export interface CachedTally {
  fingerprint: string;
  /** The donations are exactly this key's among notes `[0, through)` of the pool. */
  through: bigint;
  donations: Donation[];
}

export interface TallyCache {
  /** The most notes a node has returned to the browser that stored this. */
  size: bigint;
  campaigns: Map<string, CachedTally>;
}

/** How far every total in `cache` is complete: the least `through`, or `size` when there are none. */
export function coverage(cache: TallyCache): bigint {
  return [...cache.campaigns.values()].reduce((low, { through }) => (through < low ? through : low), cache.size);
}

export function encodeCache(cache: TallyCache): string {
  const campaigns: Record<string, unknown> = {};
  for (const [id, { fingerprint, through, donations }] of cache.campaigns) {
    campaigns[id] = {
      fingerprint,
      through: through.toString(),
      donations: donations.map((donation) => ({
        position: donation.position.toString(),
        credits: donation.credits.toString(),
        text: donation.text,
        commitment: donation.commitment,
        at: donation.at,
      })),
    };
  }
  return JSON.stringify({ size: cache.size.toString(), campaigns });
}

const digits = (value: unknown): value is string => typeof value === 'string' && /^\d+$/.test(value);

function decodeRow(entry: { fingerprint?: unknown; through?: unknown; donations?: unknown }, size: bigint): CachedTally {
  if (typeof entry.fingerprint !== 'string' || !digits(entry.through) || !Array.isArray(entry.donations)) throw new Error('not a count');
  const through = BigInt(entry.through);
  if (through > size) throw new Error('beyond the pool');
  const donations = (entry.donations as Record<string, unknown>[]).map((donation): Donation => {
    const { position, credits, text, commitment, at } = donation;
    if (!digits(position) || BigInt(position) >= through) throw new Error('bad position');
    if (!digits(credits)) throw new Error('bad amount');
    if (typeof commitment !== 'string' || !/^[0-9a-f]{64}$/.test(commitment)) throw new Error('bad commitment');
    return { position: BigInt(position), credits: BigInt(credits), text: typeof text === 'string' ? text : null, commitment, at: typeof at === 'number' && Number.isFinite(at) ? at : null };
  });
  return { fingerprint: entry.fingerprint, through, donations };
}

/** What `encodeCache` wrote, without the counts that contradict themselves; empty when `text` is not such a document. */
export function decodeCache(text: string | null): TallyCache {
  const campaigns = new Map<string, CachedTally>();
  try {
    const parsed = JSON.parse(text ?? '') as { size?: unknown; campaigns?: unknown };
    if (!digits(parsed.size) || typeof parsed.campaigns !== 'object' || !parsed.campaigns) return { size: 0n, campaigns };
    const size = BigInt(parsed.size);
    for (const [id, entry] of Object.entries(parsed.campaigns)) {
      try {
        campaigns.set(id, decodeRow(entry ?? {}, size));
      } catch {
        // This count is unusable; the others still hold.
      }
    }
    return { size, campaigns };
  } catch {
    return { size: 0n, campaigns };
  }
}

interface Claimant {
  id: string;
  addressHex: string;
  createdAt: number | null;
  reviewed: boolean | null;
  duplicate: boolean;
}

/**
 * Marks every fundraiser but one per address as `duplicate`: a copy of another fundraiser's
 * address and viewing key would otherwise show that fundraiser's total as its own. A reviewed
 * fundraiser keeps the address over an unreviewed one, then the earliest created.
 */
export function settleSharedAddresses<T extends Claimant>(campaigns: T[]): T[] {
  const holders = new Map<string, T>();
  const before = (a: T, b: T) => {
    const rank = (campaign: T): [number, number, string] => [campaign.reviewed === true ? 0 : 1, campaign.createdAt ?? Infinity, campaign.id];
    const [left, right] = [rank(a), rank(b)];
    for (let index = 0; index < left.length; index++) {
      if (left[index] !== right[index]) return left[index]! < right[index]!;
    }
    return false;
  };
  for (const campaign of campaigns) {
    const holder = holders.get(campaign.addressHex);
    if (!holder || before(campaign, holder)) holders.set(campaign.addressHex, campaign);
  }
  for (const campaign of campaigns) campaign.duplicate = holders.get(campaign.addressHex) !== campaign;
  return campaigns;
}
