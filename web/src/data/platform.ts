import bs58 from 'bs58';
import { CONTRACT_ID, CURATOR_ID, NETWORK, TESTNET } from '@/config';
import { concatBytes, fromHex, toBytes, toHex } from '@/lib/bytes';
import { isWebp, splitChunks } from '@/lib/image';
import { settleSharedAddresses } from '@/lib/tally';
import { decodeAddress, encodeAddress, loadViewer, openView } from '@/lib/viewer';
import { bytesDigest, campaignDigest } from './digest';
import { NotConfiguredError, type CampaignList, type DataSource, type PoolNote, type Signer } from './source';
import { decodeSpending, encodeSpending } from './spending';
import { Written, withWritten, withWrittenApprovals, type ApprovalWrite } from './written';
import {
  CATEGORIES,
  REPORT_REASONS,
  type Campaign,
  type CampaignDraft,
  type Category,
  type Organizer,
  type Report,
  type ReportReason,
  type Review,
} from './types';

type SdkModule = typeof import('@dashevo/evo-sdk');
type Sdk = InstanceType<SdkModule['EvoSDK']>;
type PlatformDocument = InstanceType<SdkModule['Document']>;

const PAGE = 100;
const MAX_LISTED = 300;
const NOTE_CHUNK = 2048;

let connection: Promise<{ sdk: Sdk; module: SdkModule }> | null = null;

/** The SDK is several megabytes, so it loads on first use rather than with the page. */
export function connect(): Promise<{ sdk: Sdk; module: SdkModule }> {
  connection ??= (async () => {
    const module = await import('@dashevo/evo-sdk');
    const sdk = TESTNET ? module.EvoSDK.testnetTrusted() : module.EvoSDK.mainnetTrusted();
    await sdk.connect();
    return { sdk, module };
  })();
  connection.catch(() => {
    connection = null;
  });
  return connection;
}

function contractId(): string {
  if (!CONTRACT_ID) throw new NotConfiguredError();
  return CONTRACT_ID;
}

function base64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function millis(value: unknown): number | null {
  return typeof value === 'bigint' || typeof value === 'number' ? Number(value) : null;
}

function hexOf(value: unknown): string | null {
  const bytes = toBytes(value);
  return bytes ? toHex(bytes) : null;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

/** A published key counts only when it is a real viewing key that reads this very address. */
function usableKey(key: Uint8Array | null, address: string): Uint8Array | null {
  if (key?.length !== 64) return null;
  const opened = openView(key, address);
  if ('error' in opened) return null;
  opened.view.free();
  return key;
}

/** Needs the viewer loaded: it encodes the address and checks the key against it. */
export function decodeCampaign(document: PlatformDocument): Campaign | null {
  const object = document.toObject() as Record<string, unknown>;
  const address = toBytes(object.address);
  if (!address || address.length !== 43) return null;
  let addressText: string;
  try {
    addressText = encodeAddress(address);
  } catch {
    // A fundraiser whose address does not decode cannot be paid, so it is not shown.
    return null;
  }
  const viewingKey = toBytes(object.viewingKey);
  const cover = toBytes(object.cover);
  const coverChunks = Number(object.coverChunks ?? 0);
  const category = text(object.category) as Category;
  return {
    id: document.id.toBase58(),
    idHex: document.id.toHex(),
    ownerId: document.ownerId.toBase58(),
    revision: Number(document.revision ?? 1),
    title: text(object.title),
    summary: text(object.summary),
    story: text(object.story),
    kind: object.kind === 'cause' ? 'cause' : 'project',
    category: CATEGORIES.includes(category) ? category : 'other',
    location: text(object.location) || null,
    address: addressText,
    addressHex: toHex(address),
    viewingKey: usableKey(viewingKey, addressText),
    goal: object.goal == null ? null : BigInt(object.goal as bigint | number),
    link: text(object.link) || null,
    spending: decodeSpending(object.spending),
    cover: cover?.length === 32 && coverChunks >= 1 && coverChunks <= 12 ? { group: toHex(cover), chunks: coverChunks } : null,
    closed: object.closed === true,
    createdAt: millis(document.createdAt),
    updatedAt: millis(document.updatedAt),
    reviewed: null,
    review: null,
    duplicate: false,
  };
}

interface Approval {
  documentId: string;
  addressHex: string;
  revision: number;
  /** What `campaignDigest` gave for the content that was reviewed; null on approvals made before digests. */
  digest: string | null;
  coverDigest: string | null;
  ownershipChecked: boolean;
  identityChecked: boolean;
  evidenceChecked: boolean;
  createdAt: number | null;
}

const writtenCampaigns = new Written<Campaign>();
const writtenApprovals = new Written<ApprovalWrite<Approval>>();

async function queryAll(sdk: Sdk, query: Record<string, unknown>, max: number): Promise<PlatformDocument[]> {
  const documents: PlatformDocument[] = [];
  let startAfter: unknown;
  while (documents.length < max) {
    const page = await sdk.documents.query({ ...query, limit: PAGE, ...(startAfter ? { startAfter } : {}) } as never);
    const found = [...page.values()].filter((document): document is PlatformDocument => Boolean(document));
    documents.push(...found);
    if (found.length < PAGE) break;
    startAfter = found[found.length - 1]!.id;
  }
  return documents.slice(0, max);
}

async function approvalsOf(sdk: Sdk, curatorId: string): Promise<Map<string, Approval>> {
  const documents = await queryAll(
    sdk,
    { dataContractId: contractId(), documentTypeName: 'approval', where: [['$ownerId', '==', curatorId]], orderBy: [['campaignId', 'asc']] },
    MAX_LISTED,
  );
  const approvals = new Map<string, Approval>();
  for (const document of documents) {
    const object = document.toObject() as Record<string, unknown>;
    const campaignId = toBytes(object.campaignId);
    const address = toBytes(object.address);
    if (!campaignId || !address) continue;
    approvals.set(toHex(campaignId), {
      documentId: document.id.toBase58(),
      addressHex: toHex(address),
      revision: Number(object.revision ?? 0),
      digest: hexOf(object.digest),
      coverDigest: hexOf(object.coverDigest),
      ownershipChecked: object.ownershipChecked === true,
      identityChecked: object.identityChecked === true,
      evidenceChecked: object.evidenceChecked === true,
      createdAt: millis(document.createdAt),
    });
  }
  return withWrittenApprovals(approvals, writtenApprovals, curatorId);
}

function applyApproval(campaign: Campaign, approval: Approval | undefined): Campaign {
  if (!approval) {
    campaign.reviewed = false;
    campaign.review = null;
    return campaign;
  }
  const current = approval.addressHex === campaign.addressHex && approval.revision === campaign.revision && approval.digest === campaignDigest(campaign);
  const review: Review = {
    ownershipChecked: approval.ownershipChecked,
    identityChecked: approval.identityChecked,
    evidenceChecked: approval.evidenceChecked,
    reviewedAt: approval.createdAt,
    stale: !current,
    coverDigest: approval.coverDigest,
  };
  campaign.reviewed = current;
  campaign.review = review;
  return campaign;
}

async function fetchCampaign(sdk: Sdk, id: string | Uint8Array): Promise<Campaign | null> {
  const document = await sdk.documents.get(contractId(), 'campaign', id as never);
  const read = document ? decodeCampaign(document) : null;
  const wanted = typeof id === 'string' ? id : bs58.encode(id);
  return withWritten(read ? [read] : [], writtenCampaigns, (campaign) => campaign.id === wanted)[0] ?? null;
}

async function newest(sdk: Sdk, max: number): Promise<Campaign[]> {
  const documents = await queryAll(sdk, { dataContractId: contractId(), documentTypeName: 'campaign', orderBy: [['$createdAt', 'desc']] }, max);
  const read = documents.map(decodeCampaign).filter((campaign): campaign is Campaign => campaign !== null);
  return withWritten(read, writtenCampaigns, () => true);
}

async function signing(signer: Signer) {
  const [{ sdk, module }] = await Promise.all([connect(), loadViewer()]);
  const identity = await sdk.identities.fetch(signer.identityId);
  if (!identity) throw new Error('Your identity could not be found on Dash Platform.');
  const identityKey = identity.getPublicKeyById(signer.keyId);
  if (!identityKey) throw new Error('The key you signed in with is no longer on your identity. Sign in again.');
  const identitySigner = new module.IdentitySigner();
  identitySigner.addKey(module.PrivateKey.fromBytes(signer.privateKey, NETWORK));
  return { sdk, module, identityKey, identitySigner };
}

function documentOf(module: SdkModule, type: string, ownerId: string, data: Record<string, unknown>, existing?: { id: string; revision: number; createdAt: number | null }) {
  return module.Document.fromObject(
    {
      $formatVersion: '0',
      $id: existing ? bs58.decode(existing.id) : crypto.getRandomValues(new Uint8Array(32)),
      $ownerId: bs58.decode(ownerId),
      $dataContractId: bs58.decode(contractId()),
      $type: type,
      $revision: BigInt(existing ? existing.revision + 1 : 1),
      ...(existing ? (existing.createdAt != null ? { $createdAt: BigInt(existing.createdAt) } : {}) : { $entropy: crypto.getRandomValues(new Uint8Array(32)) }),
      ...data,
    } as never,
    module.PlatformVersion.current(),
  );
}

export function draftProperties(draft: CampaignDraft): Record<string, unknown> {
  const data: Record<string, unknown> = {
    title: draft.title.trim(),
    summary: draft.summary.trim(),
    story: draft.story.trim(),
    kind: draft.kind,
    category: draft.category,
    address: decodeAddress(draft.address.trim()),
  };
  if (draft.viewingKey) data.viewingKey = draft.viewingKey;
  if (draft.goal != null && draft.goal > 0n) data.goal = draft.goal;
  if (draft.location.trim()) data.location = draft.location.trim();
  if (draft.link.trim()) data.link = new URL(draft.link.trim()).href;
  const spending = encodeSpending(draft.spending);
  if (spending) data.spending = spending;
  if (draft.cover) {
    data.cover = fromHex(draft.cover.group);
    data.coverChunks = draft.cover.chunks;
  }
  if (draft.closed) data.closed = true;
  return data;
}

export const platformSource: DataSource = {
  noteChunk: NOTE_CHUNK,

  async listCampaigns(linkedId): Promise<CampaignList> {
    const [{ sdk }] = await Promise.all([connect(), loadViewer()]);
    let campaigns: Campaign[];
    if (CURATOR_ID) {
      const approvals = await approvalsOf(sdk, CURATOR_ID);
      const fetched = await Promise.all([...approvals.keys()].map((idHex) => fetchCampaign(sdk, fromHex(idHex)).catch(() => null)));
      campaigns = fetched.filter((campaign): campaign is Campaign => campaign !== null).map((campaign) => applyApproval(campaign, approvals.get(campaign.idHex)));
      if (linkedId && !campaigns.some((campaign) => campaign.id === linkedId)) {
        const linked = await fetchCampaign(sdk, linkedId).catch(() => null);
        if (linked) campaigns.push(applyApproval(linked, approvals.get(linked.idHex)));
      }
    } else {
      campaigns = await newest(sdk, PAGE);
      if (linkedId && !campaigns.some((campaign) => campaign.id === linkedId)) {
        const linked = await fetchCampaign(sdk, linkedId).catch(() => null);
        if (linked) campaigns.push(linked);
      }
    }
    return { campaigns: settleSharedAddresses(campaigns), curated: Boolean(CURATOR_ID) };
  },

  async listOwnCampaigns(ownerId) {
    const [{ sdk }] = await Promise.all([connect(), loadViewer()]);
    const [documents, approvals] = await Promise.all([
      queryAll(sdk, { dataContractId: contractId(), documentTypeName: 'campaign', where: [['$ownerId', '==', ownerId]], orderBy: [['$createdAt', 'desc']] }, PAGE),
      CURATOR_ID ? approvalsOf(sdk, CURATOR_ID) : null,
    ]);
    const read = documents.map(decodeCampaign).filter((campaign): campaign is Campaign => campaign !== null);
    const campaigns = withWritten(read, writtenCampaigns, (campaign) => campaign.ownerId === ownerId);
    return settleSharedAddresses(approvals ? campaigns.map((campaign) => applyApproval(campaign, approvals.get(campaign.idHex))) : campaigns);
  },

  async listAllCampaigns() {
    const [{ sdk }] = await Promise.all([connect(), loadViewer()]);
    const [campaigns, approvals] = await Promise.all([newest(sdk, MAX_LISTED), CURATOR_ID ? approvalsOf(sdk, CURATOR_ID) : null]);
    const marked = approvals ? campaigns.map((campaign) => applyApproval(campaign, approvals.get(campaign.idHex))) : campaigns;
    return settleSharedAddresses(marked);
  },

  async listReports(): Promise<Report[]> {
    const { sdk } = await connect();
    const documents = await queryAll(sdk, { dataContractId: contractId(), documentTypeName: 'report', orderBy: [['$createdAt', 'desc']] }, PAGE);
    const reports: Report[] = [];
    for (const document of documents) {
      const object = document.toObject() as Record<string, unknown>;
      const campaignId = toBytes(object.campaignId);
      const reason = text(object.reason) as ReportReason;
      if (!campaignId || campaignId.length !== 32) continue;
      reports.push({
        id: document.id.toBase58(),
        campaignId: bs58.encode(campaignId),
        reporterId: document.ownerId.toBase58(),
        reason: REPORT_REASONS.includes(reason) ? reason : 'other',
        details: text(object.details),
        createdAt: millis(document.createdAt),
      });
    }
    return reports;
  },

  async organizer(identityId): Promise<Organizer> {
    const { sdk } = await connect();
    const name = await sdk.dpns.username(identityId);
    return { identityId, name: name ? name.replace(/\.dash$/, '') : null };
  },

  async cover(ownerId, group, chunks) {
    const { sdk } = await connect();
    const page = await sdk.documents.query({
      dataContractId: contractId(),
      documentTypeName: 'media',
      where: [
        ['$ownerId', '==', ownerId],
        ['group', '==', base64(fromHex(group))],
      ],
      orderBy: [['index', 'asc']],
      limit: 12,
    } as never);
    const pieces: Uint8Array[] = [];
    for (const document of page.values()) {
      if (!document) continue;
      const object = document.toObject() as Record<string, unknown>;
      const data = toBytes(object.data);
      if (!data || Number(object.index) !== pieces.length) return null;
      pieces.push(data);
    }
    if (pieces.length !== chunks) return null;
    const bytes = concatBytes(pieces);
    return isWebp(bytes) ? bytes : null;
  },

  async notes(position): Promise<PoolNote[]> {
    const { sdk } = await connect();
    const notes = await sdk.shielded.encryptedNotes(position, NOTE_CHUNK);
    return notes.map((note) => ({ cmx: note.cmx, nullifier: note.nullifier, encryptedNote: note.encryptedNote }));
  },

  async createCampaign(signer, draft) {
    const { sdk, module, identityKey, identitySigner } = await signing(signer);
    const document = documentOf(module, 'campaign', signer.identityId, draftProperties(draft));
    const created = await sdk.documents.create({ document, identityKey, signer: identitySigner });
    const campaign = decodeCampaign(created);
    if (campaign) writtenCampaigns.set(campaign.id, { ...campaign, createdAt: campaign.createdAt ?? Date.now() });
    return created.id.toBase58();
  },

  async updateCampaign(signer, campaign, draft) {
    const { sdk, module, identityKey, identitySigner } = await signing(signer);
    const document = documentOf(module, 'campaign', signer.identityId, draftProperties(draft), campaign);
    await sdk.documents.replace({ document, identityKey, signer: identitySigner });
    const written = decodeCampaign(document);
    if (written) writtenCampaigns.set(written.id, { ...written, createdAt: campaign.createdAt, updatedAt: Date.now() });
  },

  async uploadCover(signer, bytes, onProgress) {
    const { sdk, module, identityKey, identitySigner } = await signing(signer);
    const chunks = splitChunks(bytes);
    const group = crypto.getRandomValues(new Uint8Array(32));
    onProgress(0, chunks.length);
    for (const [index, data] of chunks.entries()) {
      const document = documentOf(module, 'media', signer.identityId, { group, index, data });
      await sdk.documents.create({ document, identityKey, signer: identitySigner });
      onProgress(index + 1, chunks.length);
    }
    return { group: toHex(group), chunks: chunks.length };
  },

  async approve(signer, campaign, checks) {
    const { sdk, module, identityKey, identitySigner } = await signing(signer);
    const existing = (await approvalsOf(sdk, signer.identityId)).get(campaign.idHex);
    if (existing) {
      await sdk.documents.delete({
        document: { id: existing.documentId, ownerId: signer.identityId, dataContractId: contractId(), documentTypeName: 'approval' },
        identityKey,
        signer: identitySigner,
      });
      writtenApprovals.set(`${signer.identityId}:${campaign.idHex}`, { removed: existing.documentId });
    }
    const address = fromHex(campaign.addressHex);
    const digest = campaignDigest(campaign);
    const picture = campaign.cover ? await platformSource.cover(campaign.ownerId, campaign.cover.group, campaign.cover.chunks) : null;
    if (campaign.cover && !picture) throw new Error('The picture could not be read, so it cannot be reviewed. Try again in a moment.');
    const coverDigest = picture ? bytesDigest(picture) : null;
    const document = documentOf(module, 'approval', signer.identityId, {
      campaignId: bs58.decode(campaign.id),
      address,
      revision: BigInt(campaign.revision),
      digest: fromHex(digest),
      ...(coverDigest ? { coverDigest: fromHex(coverDigest) } : {}),
      ownershipChecked: checks.ownershipChecked,
      identityChecked: checks.identityChecked,
      evidenceChecked: checks.evidenceChecked,
    });
    const created = await sdk.documents.create({ document, identityKey, signer: identitySigner });
    writtenApprovals.set(`${signer.identityId}:${campaign.idHex}`, {
      approval: { documentId: created.id.toBase58(), addressHex: campaign.addressHex, revision: campaign.revision, digest, coverDigest, ...checks, createdAt: Date.now() },
    });
  },

  async revokeApproval(signer, campaign) {
    const { sdk, identityKey, identitySigner } = await signing(signer);
    const existing = (await approvalsOf(sdk, signer.identityId)).get(campaign.idHex);
    if (!existing) return;
    await sdk.documents.delete({
      document: { id: existing.documentId, ownerId: signer.identityId, dataContractId: contractId(), documentTypeName: 'approval' },
      identityKey,
      signer: identitySigner,
    });
    writtenApprovals.set(`${signer.identityId}:${campaign.idHex}`, { removed: existing.documentId });
  },

  async report(signer, campaignId, reason, details) {
    const { sdk, module, identityKey, identitySigner } = await signing(signer);
    const data: Record<string, unknown> = { campaignId: bs58.decode(campaignId), reason };
    if (details.trim()) data.details = details.trim();
    const document = documentOf(module, 'report', signer.identityId, data);
    await sdk.documents.create({ document, identityKey, signer: identitySigner });
  },
};

