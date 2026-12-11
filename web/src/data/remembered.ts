import { CONTRACT_ID, CURATOR_ID, FIXTURE, NETWORK } from '@/config';
import { fromHex, toHex } from '@/lib/bytes';
import { isWebp } from '@/lib/image';
import type { CampaignList } from './source';
import type { Campaign } from './types';

const LIST_KEY = `dashfund:${NETWORK}:${CONTRACT_ID ?? 'none'}:${CURATOR_ID ?? 'open'}:list:v1`;
const COVER_CACHE = 'dashfund-covers-v1';

type Stored = Omit<Campaign, 'viewingKey' | 'goal' | 'spending'> & { viewingKey: string | null; goal: string | null; spending: { label: string; credits: string }[] };

export function encodeList(list: CampaignList): string {
  const campaigns: Stored[] = list.campaigns.map((campaign) => ({
    ...campaign,
    viewingKey: campaign.viewingKey ? toHex(campaign.viewingKey) : null,
    goal: campaign.goal == null ? null : campaign.goal.toString(),
    spending: campaign.spending.map((line) => ({ label: line.label, credits: line.credits.toString() })),
  }));
  return JSON.stringify({ curated: list.curated, campaigns });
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

/**
 * The list as it was when the site was published (`snapshot.json`, written by
 * `scripts/snapshot.mjs`): what a first visit shows while the network is asked. Totals are
 * never taken from it; those are always counted here.
 */
export async function fetchSnapshot(): Promise<CampaignList | undefined> {
  if (FIXTURE) return undefined;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}snapshot.json`);
    if (!response.ok) return undefined;
    const snapshot = (await response.json()) as { key?: string; list?: string };
    return snapshot.key === LIST_KEY && typeof snapshot.list === 'string' ? decodeList(snapshot.list) : undefined;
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
