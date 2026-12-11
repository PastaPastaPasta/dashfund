import { CampaignView, addressFromBytes } from '../wasm/dashfund_view.js';
import { toHex } from './tally.js';

export const CREDITS_PER_DASH = 100_000_000_000n;
const NOTE_CHUNK = 2048;
const PAGE = 100;
/** The most fundraisers one page load reads and scans for. */
export const MAX_CAMPAIGNS = 300;

function bytes(value) {
  if (value == null) return null;
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (typeof value === 'string') return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  return null;
}

export function decodeCampaign(document, testnet) {
  const object = document.toObject();
  const address = bytes(object.address);
  return {
    id: document.id.toBase58(),
    idHex: document.id.toHex(),
    ownerId: document.ownerId.toBase58(),
    revision: Number(document.revision ?? 1),
    title: object.title,
    summary: object.summary,
    story: object.story,
    kind: object.kind,
    address: addressFromBytes(address, testnet),
    addressHex: toHex(address),
    viewingKey: bytes(object.viewingKey),
    messageKey: bytes(object.messageKey),
    goal: object.goal == null ? null : BigInt(object.goal),
    link: object.link ?? null,
    closed: object.closed === true,
    createdAt: document.createdAt == null ? null : Number(document.createdAt),
    reviewed: null,
    duplicate: false,
  };
}

function decodeOrNull(document, testnet) {
  try {
    return document ? decodeCampaign(document, testnet) : null;
  } catch {
    // A campaign whose address does not decode cannot be paid, so it is not shown.
    return null;
  }
}

/** Every document `query` matches, a page at a time, up to `max`. */
async function queryAll(sdk, query, max) {
  const documents = [];
  let startAfter;
  while (documents.length < max) {
    const page = await sdk.documents.query({ ...query, limit: PAGE, ...(startAfter ? { startAfter } : {}) });
    const found = [...page.values()].filter(Boolean);
    documents.push(...found);
    if (found.length < PAGE) break;
    startAfter = found[found.length - 1].id;
  }
  return documents.slice(0, max);
}

/** What `curatorId` approved: campaign id (hex) to the address (hex) and revision it reviewed. */
async function listApprovals(sdk, contractId, curatorId) {
  const documents = await queryAll(sdk, {
    dataContractId: contractId,
    documentTypeName: 'approval',
    where: [['$ownerId', '==', curatorId]],
    orderBy: [['campaignId', 'asc']],
  }, MAX_CAMPAIGNS);
  const approvals = new Map();
  for (const document of documents) {
    const object = document.toObject();
    const campaignId = bytes(object.campaignId);
    const address = bytes(object.address);
    if (campaignId && address) approvals.set(toHex(campaignId), { addressHex: toHex(address), revision: Number(object.revision) });
  }
  return approvals;
}

async function fetchCampaign(sdk, contractId, id, testnet) {
  return decodeOrNull(await sdk.documents.get(contractId, 'campaign', id), testnet);
}

/**
 * The fundraisers to show. With a curator, those it approved, read by id, so that nobody can
 * push them out by creating campaigns of their own; without one, the newest. `linkedId` is
 * read as well when it is not among them, so a shared link works for any fundraiser.
 */
export async function loadCampaigns(sdk, contractId, { testnet, curatorId, linkedId }) {
  let campaigns;
  if (curatorId) {
    const approvals = await listApprovals(sdk, contractId, curatorId);
    const fetched = await Promise.all(
      [...approvals.keys()].map((idHex) => fetchCampaign(sdk, contractId, Uint8Array.from(idHex.match(/../g), (pair) => parseInt(pair, 16)), testnet).catch(() => null)),
    );
    campaigns = fetched.filter(Boolean);
    for (const campaign of campaigns) {
      const approval = approvals.get(campaign.idHex);
      campaign.reviewed = approval.addressHex === campaign.addressHex && approval.revision === campaign.revision;
    }
  } else {
    const documents = await queryAll(sdk, {
      dataContractId: contractId,
      documentTypeName: 'campaign',
      orderBy: [['$createdAt', 'desc']],
    }, PAGE);
    campaigns = documents.map((document) => decodeOrNull(document, testnet)).filter(Boolean);
  }
  if (linkedId && !campaigns.some((campaign) => campaign.id === linkedId)) {
    const linked = await fetchCampaign(sdk, contractId, linkedId, testnet).catch(() => null);
    if (linked) {
      linked.reviewed = curatorId ? false : null;
      campaigns.push(linked);
    }
  }
  return campaigns;
}

export function openView(campaign) {
  if (!campaign.viewingKey) return null;
  try {
    return new CampaignView(campaign.viewingKey, campaign.address);
  } catch {
    return null;
  }
}

/**
 * Reads the shielded pool from `from` (to `to`, when given) and returns the donations each
 * view opens. `views` maps a campaign id to its CampaignView. A later scan resumes from `next`:
 * the pool only grows, and is read in whole chunks, so the last, short chunk is read again.
 */
export async function scanDonations(sdk, views, { from = 0n, to = null } = {}) {
  const found = new Map([...views.keys()].map((id) => [id, []]));
  let position = from;
  while (to === null || position < to) {
    const notes = await sdk.shielded.encryptedNotes(position, NOTE_CHUNK);
    notes.forEach((note, offset) => {
      for (const [id, view] of views) {
        const donation = view.open(note.cmx, note.nullifier, note.encryptedNote);
        if (!donation) continue;
        found.get(id).push({
          position: position + BigInt(offset),
          credits: donation.credits,
          text: donation.text ?? null,
          reference: donation.reference ?? null,
        });
        donation.free();
      }
    });
    position += BigInt(notes.length);
    if (notes.length < NOTE_CHUNK) break;
  }
  return { donations: found, next: position - (position % BigInt(NOTE_CHUNK)) };
}

/** DASH with up to eight decimals and at least two, never rounded to nothing. */
export function formatDash(credits) {
  const whole = credits / CREDITS_PER_DASH;
  const fraction = (credits % CREDITS_PER_DASH).toString().padStart(11, '0').slice(0, 8);
  const trimmed = fraction.replace(/0+$/, '').padEnd(2, '0');
  if (credits > 0n && whole === 0n && /^0+$/.test(trimmed)) return '< 0.00000001';
  return `${whole.toLocaleString('en-US')}.${trimmed}`;
}
