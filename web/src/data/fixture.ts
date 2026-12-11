import { CREDITS_PER_DASH, FIXTURE } from '@/config';
import { fromHex, toHex } from '@/lib/bytes';
import { isWebp, splitChunks } from '@/lib/image';
import type { Found } from '@/lib/scan';
import { encodeCache, settleSharedAddresses, type CachedTally } from '@/lib/tally';
import { decodeAddress, loadViewer } from '@/lib/viewer';
import { encodeSnapshot, TALLIES_KEY } from './remembered';
import { SAMPLES } from './samples';
import type { CampaignList, DataSource, PoolNote, Rehearsal, Signer } from './source';
import type { Campaign, CampaignDraft, Category, Donation, Organizer, Report } from './types';

/** The identity the sample curator signs in as, and the one the sample organizer signs in as. */
export const FIXTURE_CURATOR = 'Ba2uqvWRtm74TWnYQJAEj472xtZ4JwMBEjJwWnBsMKm7';
export const FIXTURE_ORGANIZER = '5YAVcQVGhDqf9ZZRVXJnk223ebaPt3gUVqFWGqvq3urW';
const NOW = Date.UTC(2026, 11, 11, 12);
const HOUR = 3_600_000;
/** The samples that come with a photograph; the others show generated artwork. */
const PICTURED = new Set(['market', 'servers', 'code', 'library', 'dog', 'solar', 'students']);
const NAMES = ['kofi-builds', 'docs-en-espanol', 'opennodes', 'dash-medellin', 'keylib', 'lahug-reads', 'abrigo-porto', 'chulu-clinic', 'nairobi-evening-school'];

const dash = (amount: number) => BigInt(Math.round(amount * 1e8)) * (CREDITS_PER_DASH / 100_000_000n);
const idOf = (index: number) => `${'1'.repeat(31)}${'23456789ABCDEFGHJKLMNPQRSTUVWXYZ'[index]}${'1'.repeat(11)}`;
const delay = (ms = 350) => new Promise((resolve) => setTimeout(resolve, ms));

function donationsOf(index: number): Donation[] {
  return SAMPLES[index]!.donations.map(([amount, text, hoursAgo], order) => ({
    position: BigInt(9000 - index * 100 - order),
    credits: dash(amount),
    text,
    commitment: toHex(Uint8Array.from({ length: 32 }, (_, byte) => (index * 31 + order * 7 + byte) % 256)),
    at: NOW - hoursAgo * HOUR,
  }));
}

let campaigns: Campaign[] | null = null;
const covers = new Map<string, Uint8Array>();
const reports: Report[] = [];
const donations = new Map<string, Donation[]>();

async function seed(): Promise<Campaign[]> {
  if (campaigns) return campaigns;
  await loadViewer();
  campaigns = SAMPLES.map((sample, index) => {
    const id = idOf(index);
    const ownerId = index === 5 ? FIXTURE_ORGANIZER : idOf(index + 12);
    const createdAt = NOW - (index * 3 + 2) * 24 * HOUR;
    donations.set(id, donationsOf(index));
    return {
      id,
      idHex: toHex(Uint8Array.from({ length: 32 }, () => index + 1)),
      ownerId,
      revision: 1,
      title: sample.title,
      summary: sample.summary,
      story: sample.story,
      kind: sample.kind,
      category: sample.category as Category,
      location: sample.location,
      address: sample.address,
      addressHex: toHex(decodeAddress(sample.address)),
      viewingKey: index === 3 ? null : fromHex(sample.viewingKey),
      goal: dash(sample.goal),
      link: sample.link,
      spending: sample.spending.map(([label, amount]) => ({ label, credits: dash(amount) })),
      cover: PICTURED.has(sample.slug) ? { group: sample.slug, chunks: 1 } : null,
      closed: false,
      createdAt,
      updatedAt: createdAt,
      reviewed: index !== 8,
      review: index === 8 ? null : { ownershipChecked: true, identityChecked: index % 2 === 0, evidenceChecked: index % 3 === 0, reviewedAt: createdAt + 20 * HOUR, stale: false, coverDigest: null },
      duplicate: false,
    };
  });
  return campaigns;
}

function fromDraft(draft: CampaignDraft): Pick<Campaign, 'title' | 'summary' | 'story' | 'kind' | 'category' | 'location' | 'address' | 'addressHex' | 'viewingKey' | 'goal' | 'link' | 'spending' | 'cover' | 'closed'> {
  return {
    title: draft.title.trim(),
    summary: draft.summary.trim(),
    story: draft.story.trim(),
    kind: draft.kind,
    category: draft.category,
    location: draft.location.trim() || null,
    address: draft.address.trim(),
    addressHex: toHex(decodeAddress(draft.address.trim())),
    viewingKey: draft.viewingKey,
    goal: draft.goal,
    link: draft.link.trim() || null,
    spending: draft.spending,
    cover: draft.cover,
    closed: draft.closed,
  };
}

/**
 * Set by a browser test before the page loads: the sample donations are then laid out as a
 * pool of notes that the real tally store counts, a chunk every `chunkMs`. With `published`,
 * the page first gets totals as a published snapshot would carry them, a little out of date.
 * The first `failures` reads of the pool fail. Reads from `holdFrom` on wait until the test
 * sets it to null. While `listFails` is set, reading the fundraisers fails. While `lag` is set,
 * the pool answers as if it ended there. With `keyless`, no fundraiser publishes a viewing key.
 */
interface RehearsalSettings {
  chunkMs: number;
  published: boolean;
  failures?: number;
  holdFrom?: number | null;
  listFails?: boolean;
  lag?: number | null;
  keyless?: boolean;
}

// Only the sample-data build reads the test's settings; any other build never looks for them.
const REHEARSAL = FIXTURE ? ((globalThis as { __dashfundRehearsal?: RehearsalSettings }).__dashfundRehearsal ?? null) : null;
const POOL_SIZE = 9_101;
const NOTE_CHUNK = 2048;
let failuresLeft = REHEARSAL?.failures ?? 0;

/** Each sample donation's fundraiser, by commitment. */
async function paid(): Promise<Map<string, { id: string; donation: Donation }>> {
  await seed();
  const byCommitment = new Map<string, { id: string; donation: Donation }>();
  for (const [id, list] of donations) for (const donation of list) byCommitment.set(donation.commitment, { id, donation });
  return byCommitment;
}

const rehearsal: Rehearsal = {
  open(ids, notes): Found[] {
    const wanted = new Set(ids);
    const found: Found[] = [];
    notes.forEach((note, offset) => {
      const hit = pool?.get(toHex(note.cmx));
      if (hit && wanted.has(hit.id)) found.push({ id: hit.id, offset, credits: hit.donation.credits, text: hit.donation.text, commitment: hit.donation.commitment });
    });
    return found;
  },
  async dates(commitments, found) {
    const byCommitment = await paid();
    found(new Map(commitments.flatMap((commitment) => {
      const at = byCommitment.get(commitment)?.donation.at;
      return at ? [[commitment, at] as const] : [];
    })));
  },
  snapshot() {
    if (!REHEARSAL?.published) return null;
    const campaigns = new Map<string, CachedTally>();
    SAMPLES.forEach((sample, index) => {
      if (index === 3) return;
      let list = donationsOf(index);
      // Published before the newest donation to this one arrived.
      if (index === 4) list = list.slice(1);
      // A donation the count will not find: the published figures are not taken on trust.
      if (index === 1) list = [{ position: 9050n, credits: dash(5), text: null, commitment: 'ee'.repeat(32), at: NOW - 3 * HOUR }, ...list];
      campaigns.set(idOf(index), { fingerprint: `${sample.address}:${sample.viewingKey}`, through: BigInt(POOL_SIZE - 40), donations: list });
    });
    const tallies = encodeCache({ size: BigInt(POOL_SIZE - 40), campaigns });
    return encodeSnapshot({ listKey: '', list: null, talliesKey: TALLIES_KEY, tallies, takenAt: Date.now() - 2 * HOUR });
  },
};

let pool: Map<string, { id: string; donation: Donation }> | null = null;

async function rehearsedNotes(position: bigint): Promise<PoolNote[]> {
  pool ??= await paid();
  while (REHEARSAL!.holdFrom != null && position >= BigInt(REHEARSAL!.holdFrom)) await delay(50);
  await delay(REHEARSAL!.chunkMs);
  if (failuresLeft > 0) {
    failuresLeft -= 1;
    throw new Error('the sample pool is unreachable');
  }
  const byPosition = new Map([...pool.values()].map(({ donation }) => [donation.position, donation.commitment]));
  const notes: PoolNote[] = [];
  const end = BigInt(Math.min(POOL_SIZE, REHEARSAL!.lag ?? POOL_SIZE));
  for (let at = position; at < position + BigInt(NOTE_CHUNK) && at < end; at++) {
    const commitment = byPosition.get(at);
    notes.push({ cmx: commitment ? fromHex(commitment) : new Uint8Array(32), nullifier: new Uint8Array(32), encryptedNote: new Uint8Array() });
  }
  return notes;
}

export const fixtureSource: DataSource = {
  noteChunk: NOTE_CHUNK,

  ...(REHEARSAL ? { rehearsal } : { sampleDonations: () => donations }),

  async listCampaigns(linkedId): Promise<CampaignList> {
    const all = await seed();
    await delay();
    if (REHEARSAL?.listFails) throw new Error('the sample list is unreachable');
    const listed = all.filter((campaign) => campaign.reviewed || campaign.id === linkedId);
    return { campaigns: settleSharedAddresses(listed.map((campaign) => ({ ...campaign, ...(REHEARSAL?.keyless ? { viewingKey: null } : {}) }))), curated: true };
  },

  async listOwnCampaigns(ownerId) {
    const all = await seed();
    await delay();
    return all.filter((campaign) => campaign.ownerId === ownerId).map((campaign) => ({ ...campaign }));
  },

  async listAllCampaigns() {
    const all = await seed();
    await delay();
    return settleSharedAddresses(all.map((campaign) => ({ ...campaign })));
  },

  async listReports() {
    await delay();
    return [...reports];
  },

  async organizer(identityId): Promise<Organizer> {
    const all = await seed();
    const index = all.findIndex((campaign) => campaign.ownerId === identityId);
    return { identityId, name: identityId === FIXTURE_CURATOR ? 'dashfund-review' : (NAMES[index] ?? null) };
  },

  async cover(_ownerId, group) {
    const stored = covers.get(group);
    if (stored) return stored;
    const response = await fetch(`${import.meta.env.BASE_URL}samples/${group}.webp`).catch(() => null);
    if (!response?.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return isWebp(bytes) ? bytes : null;
  },

  async notes(position) {
    return REHEARSAL ? rehearsedNotes(position) : [];
  },

  async createCampaign(signer: Signer, draft) {
    const all = await seed();
    await delay(900);
    const id = idOf(all.length % 30).replace(/1{3}$/, 'new');
    all.unshift({
      id,
      idHex: toHex(crypto.getRandomValues(new Uint8Array(32))),
      ownerId: signer.identityId,
      revision: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      reviewed: false,
      review: null,
      duplicate: false,
      ...fromDraft(draft),
    });
    donations.set(id, []);
    return id;
  },

  async updateCampaign(_signer, campaign, draft) {
    const all = await seed();
    await delay(900);
    const stored = all.find((candidate) => candidate.id === campaign.id);
    if (!stored) throw new Error('This fundraiser no longer exists.');
    Object.assign(stored, fromDraft(draft), { revision: stored.revision + 1, updatedAt: Date.now() });
    if (stored.review) stored.review = { ...stored.review, stale: true };
    stored.reviewed = false;
  },

  async uploadCover(_signer, bytes, onProgress) {
    const total = splitChunks(bytes).length;
    for (let done = 0; done <= total; done++) {
      onProgress(done, total);
      await delay(180);
    }
    const group = toHex(crypto.getRandomValues(new Uint8Array(32)));
    covers.set(group, bytes);
    return { group, chunks: total };
  },

  async approve(_signer, campaign, checks) {
    const all = await seed();
    await delay(700);
    const stored = all.find((candidate) => candidate.id === campaign.id);
    if (!stored) return;
    stored.reviewed = true;
    stored.review = { ...checks, reviewedAt: Date.now(), stale: false, coverDigest: null };
  },

  async revokeApproval(_signer, campaign) {
    const all = await seed();
    await delay(700);
    const stored = all.find((candidate) => candidate.id === campaign.id);
    if (!stored) return;
    stored.reviewed = false;
    stored.review = null;
  },

  async report(signer, campaignId, reason, details) {
    await delay(700);
    reports.unshift({ id: toHex(crypto.getRandomValues(new Uint8Array(8))), campaignId, reporterId: signer.identityId, reason, details, createdAt: Date.now() });
  },
};
