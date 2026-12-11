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
  donations: Donation[];
}

export interface TallyCache {
  /** The pool position a later scan resumes from. */
  next: bigint;
  /** How many notes the pool held when this was stored, if known. */
  size: bigint | null;
  campaigns: Map<string, CachedTally>;
}

/** What a finished scan stores: the cursor and each fundraiser's donations under its key fingerprint. */
export function encodeCache(cache: TallyCache): string {
  const campaigns: Record<string, unknown> = {};
  for (const [id, { fingerprint, donations }] of cache.campaigns) {
    campaigns[id] = {
      fingerprint,
      donations: donations.map((donation) => ({
        position: donation.position.toString(),
        credits: donation.credits.toString(),
        text: donation.text,
        commitment: donation.commitment,
        at: donation.at,
      })),
    };
  }
  return JSON.stringify({ next: cache.next.toString(), size: cache.size?.toString() ?? null, campaigns });
}

/** The stored scan, or an empty one when `text` is missing or not what `encodeCache` wrote. */
export function decodeCache(text: string | null): TallyCache {
  const empty: TallyCache = { next: 0n, size: null, campaigns: new Map() };
  if (!text) return empty;
  try {
    const parsed = JSON.parse(text) as { next?: unknown; size?: unknown; campaigns?: Record<string, { fingerprint: unknown; donations: Record<string, unknown>[] }> };
    if (typeof parsed.next !== 'string' || !/^\d+$/.test(parsed.next) || typeof parsed.campaigns !== 'object' || !parsed.campaigns) return empty;
    const next = BigInt(parsed.next);
    const size = typeof parsed.size === 'string' && /^\d+$/.test(parsed.size) ? BigInt(parsed.size) : null;
    if (size !== null && size < next) return empty;
    const campaigns = new Map<string, CachedTally>();
    for (const [id, entry] of Object.entries(parsed.campaigns)) {
      campaigns.set(id, {
        fingerprint: String(entry.fingerprint),
        donations: entry.donations.map((donation) => {
          const { position, credits, text: memo, commitment, at } = donation;
          if (typeof position !== 'string' || !/^\d+$/.test(position) || (size !== null && BigInt(position) >= size)) throw new Error('bad position');
          if (typeof credits !== 'string' || !/^\d+$/.test(credits)) throw new Error('bad amount');
          if (typeof commitment !== 'string' || !/^[0-9a-f]{64}$/.test(commitment)) throw new Error('bad commitment');
          return {
            position: BigInt(position),
            credits: BigInt(credits),
            text: typeof memo === 'string' ? memo : null,
            commitment,
            at: typeof at === 'number' && Number.isFinite(at) ? at : null,
          };
        }),
      });
    }
    return { next, size, campaigns };
  } catch {
    return empty;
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
