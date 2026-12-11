import { CREDITS_PER_DASH } from '@/config';
import { fromHex, toHex } from '@/lib/bytes';
import { isWebp, splitChunks } from '@/lib/image';
import { settleSharedAddresses } from '@/lib/tally';
import { decodeAddress, loadViewer } from '@/lib/viewer';
import { SAMPLES } from './samples';
import type { CampaignList, DataSource, Signer } from './source';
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
    donations.set(
      id,
      sample.donations.map(([amount, text, hoursAgo], order) => ({
        position: BigInt(9000 - index * 100 - order),
        credits: dash(amount),
        text,
        commitment: toHex(Uint8Array.from({ length: 32 }, (_, byte) => (index * 31 + order * 7 + byte) % 256)),
        at: NOW - hoursAgo * HOUR,
      })),
    );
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

export const fixtureSource: DataSource & { sampleDonations(): Map<string, Donation[]> } = {
  noteChunk: 2048,

  sampleDonations: () => donations,

  async listCampaigns(linkedId): Promise<CampaignList> {
    const all = await seed();
    await delay();
    const listed = all.filter((campaign) => campaign.reviewed || campaign.id === linkedId);
    return { campaigns: settleSharedAddresses(listed.map((campaign) => ({ ...campaign }))), curated: true };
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

  async notes() {
    return [];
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
