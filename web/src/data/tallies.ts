import { useSyncExternalStore } from 'react';
import { CONTRACT_ID, NETWORK } from '@/config';
import { findDonationDates } from '@/lib/dates';
import { openWith } from '@/lib/scan';
import { openNotes } from '@/lib/scanpool';
import { loadViewer, openView, type CampaignView } from '@/lib/viewer';
import { source } from './index';
import { TallyStore, countable } from './tallystore';
import type { Campaign, Donation, Tally } from './types';

function storage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export const tallyStore = new TallyStore<CampaignView>({
  noteChunk: source.noteChunk,
  notes: (position) => source.notes(position),
  ready: loadViewer,
  view: (key, address) => {
    const opened = openView(key, address);
    return 'error' in opened ? null : opened.view;
  },
  open: (views, notes) =>
    openNotes(
      [...views.values()].map(({ id, fingerprint, key, address }) => ({ id, fingerprint, key, address })),
      notes,
      () => openWith(new Map([...views].map(([id, tracked]) => [id, tracked.view])), notes, 0),
    ),
  dates: findDonationDates,
  storage: storage(),
  cacheKey: `dashfund:${NETWORK}:${CONTRACT_ID ?? 'none'}:tallies:v2`,
  samples: 'sampleDonations' in source ? () => (source as unknown as { sampleDonations(): Map<string, Donation[]> }).sampleDonations() : null,
  refreshMs: 30_000,
});

const PENDING: Tally = { status: 'pending', donations: [] };
const UNVERIFIED: Tally = { status: 'unverified', donations: [] };
type Keyed = Pick<Campaign, 'id' | 'viewingKey' | 'duplicate'>;

/**
 * A fundraiser's tally. One without a usable key is unverified from the first render, before
 * the store has looked at it, so it is never shown as verified in the meantime.
 */
export function tallyOf(tallies: ReadonlyMap<string, Tally>, campaign: Keyed): Tally {
  return countable(campaign) ? (tallies.get(campaign.id) ?? PENDING) : UNVERIFIED;
}

export function useTally(campaign: Keyed | null): Tally {
  const tally = useSyncExternalStore(tallyStore.subscribe, () => (campaign ? tallyStore.get(campaign.id) : PENDING));
  return campaign && !countable(campaign) ? UNVERIFIED : tally;
}

export function useTallies(): ReadonlyMap<string, Tally> {
  return useSyncExternalStore(tallyStore.subscribe, () => tallyStore.all());
}
