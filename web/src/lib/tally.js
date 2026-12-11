/** Pure bookkeeping for donations: merging scans, caching them, and settling shared addresses. */

export function toHex(value) {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function fromHex(text) {
  const out = new Uint8Array(text.length / 2);
  for (let index = 0; index < out.length; index++) out[index] = parseInt(text.substr(index * 2, 2), 16);
  return out;
}

/** `known` with `fresh` laid over it by pool position, newest first. */
export function mergeDonations(known, fresh) {
  const byPosition = new Map(known.map((donation) => [donation.position, donation]));
  for (const donation of fresh) byPosition.set(donation.position, donation);
  return [...byPosition.values()].sort((a, b) => (a.position < b.position ? 1 : a.position > b.position ? -1 : 0));
}

export function raised(donations) {
  return donations.reduce((sum, donation) => sum + donation.credits, 0n);
}

/** What a finished scan stores: the cursor and each campaign's donations under its key fingerprint. */
export function encodeCache(next, entries) {
  const campaigns = {};
  for (const { id, fingerprint, donations } of entries) {
    campaigns[id] = {
      fingerprint,
      donations: donations.map((donation) => ({
        position: donation.position.toString(),
        credits: donation.credits.toString(),
        text: donation.text,
        reference: donation.reference ? toHex(donation.reference) : null,
      })),
    };
  }
  return JSON.stringify({ next: next.toString(), campaigns });
}

/** The stored scan, or an empty one when `text` is missing or not what `encodeCache` wrote. */
export function decodeCache(text) {
  const empty = { next: 0n, campaigns: new Map() };
  try {
    const parsed = JSON.parse(text);
    if (!parsed || !/^\d+$/.test(parsed.next) || typeof parsed.campaigns !== 'object') return empty;
    const campaigns = new Map();
    for (const [id, entry] of Object.entries(parsed.campaigns)) {
      campaigns.set(id, {
        fingerprint: String(entry.fingerprint),
        donations: entry.donations.map((donation) => {
          if (!/^\d+$/.test(donation.position) || !/^\d+$/.test(donation.credits)) throw new Error('bad donation');
          return {
            position: BigInt(donation.position),
            credits: BigInt(donation.credits),
            text: typeof donation.text === 'string' ? donation.text : null,
            reference: typeof donation.reference === 'string' ? fromHex(donation.reference) : null,
          };
        }),
      });
    }
    return { next: BigInt(parsed.next), campaigns };
  } catch {
    return empty;
  }
}

/**
 * Marks every campaign but one per address as `duplicate`: a copy of another fundraiser's
 * address and viewing key would otherwise show that fundraiser's total as its own. A reviewed
 * campaign keeps the address over an unreviewed one, then the earliest created.
 */
export function settleSharedAddresses(campaigns) {
  const holders = new Map();
  const rank = (campaign) => [campaign.reviewed === true ? 0 : 1, campaign.createdAt ?? Infinity, campaign.id];
  const before = (a, b) => {
    const [ra, rb] = [rank(a), rank(b)];
    for (let index = 0; index < ra.length; index++) if (ra[index] !== rb[index]) return ra[index] < rb[index];
    return false;
  };
  for (const campaign of campaigns) {
    const holder = holders.get(campaign.addressHex);
    if (!holder || before(campaign, holder)) holders.set(campaign.addressHex, campaign);
  }
  for (const campaign of campaigns) campaign.duplicate = holders.get(campaign.addressHex) !== campaign;
  return campaigns;
}
