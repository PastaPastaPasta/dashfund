import { CONTRACT_ID, CURATOR_ID, FIXTURE, NETWORK } from '@/config';
import { fromHex, toHex } from '@/lib/bytes';
import { isWebp } from '@/lib/image';
import { decodeCache } from '@/lib/tally';
import type { CampaignList } from './source';
import type { Published } from './tallystore';
import type { Campaign } from './types';

const LIST_KEY = `dashfund:${NETWORK}:${CONTRACT_ID ?? 'none'}:${CURATOR_ID ?? 'open'}:list:v1`;
export const TALLIES_KEY = `dashfund:${NETWORK}:${CONTRACT_ID ?? 'none'}:tallies:v3`;
const COVER_CACHE = 'dashfund-covers-v1';

type Stored = Omit<Campaign, 'viewingKey' | 'goal' | 'spending'> & { viewingKey: string | null; goal: string | null; spending: { label: string; credits: string }[] };

export function encodeList(list: CampaignList): string {
  const campaigns: Stored[] = list.campaigns.map((campaign) => ({
    ...campaign,
    viewingKey: campaign.viewingKey ? toHex(campaign.viewingKey) : null,
    goal: campaign.goal == null ? null : campaign.goal.toString(),
    spending: campaign.spending.map((line) => ({ label: line.label, credits: line.credits.toString() })),
  }));
  return JSON.stringify({ curated: list.curated, campaigns, ...(list.unread && { unread: list.unread }) });
}

export function decodeList(text: string | null): CampaignList | undefined {
  if (!text) return undefined;
  try {
    const stored = JSON.parse(text) as { curated: boolean; campaigns: Stored[] };
    if (!Array.isArray(stored.campaigns)) return undefined;
    const campaigns = stored.campaigns.map((campaign): Campaign => {
      if (typeof campaign.id !== 'string' || typeof campaign.address !== 'string' || typeof campaign.title !== 'string') throw new Error('not a fundraiser');
      return {
        ...campaign,
        viewingKey: campaign.viewingKey ? fromHex(campaign.viewingKey) : null,
        goal: campaign.goal == null ? null : BigInt(campaign.goal),
        spending: campaign.spending.map((line) => ({ label: line.label, credits: BigInt(line.credits) })),
      };
    });
    return { curated: stored.curated === true, campaigns };
  } catch {
    return undefined;
  }
}

/** The list this browser read last time: shown at once on a return visit while the network is asked again. */
export function recallList(): CampaignList | undefined {
  if (FIXTURE) return undefined;
  try {
    return decodeList(localStorage.getItem(LIST_KEY));
  } catch {
    return undefined;
  }
}

export function rememberList(list: CampaignList): void {
  if (FIXTURE) return;
  try {
    localStorage.setItem(LIST_KEY, encodeList(list));
  } catch {
    // Storage is full or blocked: the next visit waits for the network.
  }
}

export const SNAPSHOT_VERSION = 2;

export interface Snapshot {
  list: CampaignList | undefined;
  published: Published | undefined;
}

/** What `scripts/snapshot.mjs` writes: the remembered list and the tally store's saved count, as this site stores them. */
export function encodeSnapshot(parts: { listKey: string; list: string | null; talliesKey: string; tallies: string | null; takenAt: number }): string {
  return JSON.stringify({ version: SNAPSHOT_VERSION, ...parts });
}

/** A snapshot written for this network and contract, or nothing when it is another format or for another site. */
export function decodeSnapshot(text: string, keys: { listKey: string; talliesKey: string } = { listKey: LIST_KEY, talliesKey: TALLIES_KEY }): Snapshot | undefined {
  try {
    const snapshot = JSON.parse(text) as { version?: unknown; listKey?: unknown; list?: unknown; talliesKey?: unknown; tallies?: unknown; takenAt?: unknown };
    if (snapshot.version !== SNAPSHOT_VERSION || typeof snapshot.takenAt !== 'number' || !Number.isFinite(snapshot.takenAt)) return undefined;
    const list = snapshot.listKey === keys.listKey && typeof snapshot.list === 'string' ? decodeList(snapshot.list) : undefined;
    const tallies = snapshot.talliesKey === keys.talliesKey && typeof snapshot.tallies === 'string' ? decodeCache(snapshot.tallies) : undefined;
    const published = tallies ? { at: snapshot.takenAt, tallies } : undefined;
    return { list, published };
  } catch {
    return undefined;
  }
}

/**
 * The list and the totals as they were when the site was published (`snapshot.json`): what a
 * first visit shows while the network is asked and the donations are counted here. The
 * sample-data build reads `rehearsal` instead, when a browser test asked for one.
 */
export async function fetchSnapshot(rehearsal: string | null): Promise<Snapshot | undefined> {
  if (FIXTURE) return rehearsal ? decodeSnapshot(rehearsal) : undefined;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}snapshot.json`);
    return response.ok ? decodeSnapshot(await response.text()) : undefined;
  } catch {
    return undefined;
  }
}

const coverUrl = (ownerId: string, group: string, chunks: number) => `/cover/${NETWORK}/${ownerId}/${group}/${chunks}`;

async function snapshotCover(group: string): Promise<Uint8Array | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}snapshot/${group}.webp`);
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/webp')) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  return isWebp(bytes) ? bytes : null;
}

export async function recallCover(ownerId: string, group: string, chunks: number): Promise<Uint8Array | null> {
  if (FIXTURE) return null;
  try {
    const hit = typeof caches === 'undefined' ? undefined : await (await caches.open(COVER_CACHE)).match(coverUrl(ownerId, group, chunks));
    return hit ? new Uint8Array(await hit.arrayBuffer()) : await snapshotCover(group);
  } catch {
    return null;
  }
}

export async function rememberCover(ownerId: string, group: string, chunks: number, bytes: Uint8Array): Promise<void> {
  if (FIXTURE || typeof caches === 'undefined') return;
  try {
    await (await caches.open(COVER_CACHE)).put(coverUrl(ownerId, group, chunks), new Response(bytes as BodyInit, { headers: { 'content-type': 'image/webp' } }));
  } catch {
    // No cache storage: the picture is read from the network each visit.
  }
}
