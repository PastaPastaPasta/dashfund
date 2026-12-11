import { CampaignView, addressFromBytes } from '../wasm/dashfund_view.js';

export const CREDITS_PER_DASH = 100_000_000_000n;
const NOTE_CHUNK = 2048;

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
    title: object.title,
    summary: object.summary,
    story: object.story,
    kind: object.kind,
    address: addressFromBytes(address, testnet),
    addressBytes: address,
    viewingKey: bytes(object.viewingKey),
    messageKey: bytes(object.messageKey),
    goal: object.goal == null ? null : BigInt(object.goal),
    imageUrl: object.imageUrl ?? null,
    link: object.link ?? null,
    closed: object.closed === true,
    createdAt: document.createdAt == null ? null : Number(document.createdAt),
  };
}

export async function listCampaigns(sdk, contractId, { testnet, limit = 100 }) {
  const documents = await sdk.documents.query({
    dataContractId: contractId,
    documentTypeName: 'campaign',
    orderBy: [['$createdAt', 'desc']],
    limit,
  });
  const campaigns = [];
  for (const document of documents.values()) {
    if (!document) continue;
    try {
      campaigns.push(decodeCampaign(document, testnet));
    } catch {
      // A campaign whose address does not decode cannot be paid, so it is not listed.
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
 * view opens. `views` maps a campaign id to its CampaignView. A later scan resumes from `next`.
 */
export async function scanDonations(sdk, views, { from = 0n, to = null, onProgress } = {}) {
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
    onProgress?.(position);
    if (notes.length < NOTE_CHUNK) break;
  }
  return { donations: found, next: position - (position % BigInt(NOTE_CHUNK)) };
}

/** The campaigns `curatorId` approved, as campaign id to the approved address in hex. */
export async function listApprovals(sdk, contractId, curatorId) {
  const documents = await sdk.documents.query({
    dataContractId: contractId,
    documentTypeName: 'approval',
    where: [['$ownerId', '==', curatorId]],
    limit: 100,
  });
  const approvals = new Map();
  for (const document of documents.values()) {
    if (!document) continue;
    const object = document.toObject();
    const campaignId = bytes(object.campaignId);
    const address = bytes(object.address);
    if (campaignId && address) approvals.set(toHex(campaignId), toHex(address));
  }
  return approvals;
}

export function toHex(value) {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** DASH with up to eight decimals and at least two, never rounded to nothing. */
export function formatDash(credits) {
  const whole = credits / CREDITS_PER_DASH;
  const fraction = (credits % CREDITS_PER_DASH).toString().padStart(11, '0').slice(0, 8);
  const trimmed = fraction.replace(/0+$/, '').padEnd(2, '0');
  if (credits > 0n && whole === 0n && /^0+$/.test(trimmed)) return '< 0.00000001';
  return `${whole.toLocaleString('en-US')}.${trimmed}`;
}
