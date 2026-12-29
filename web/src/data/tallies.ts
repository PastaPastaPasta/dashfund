import { useSyncExternalStore } from 'react';
import { findDonationDates } from '@/lib/dates';
import { openWith } from '@/lib/scan';
import { openNotes } from '@/lib/scanpool';
import { loadViewer, openView, type CampaignView } from '@/lib/viewer';
import { source } from './index';
import { fetchSnapshot, TALLIES_KEY } from './remembered';
import { TallyStore, countable, type TallyProgress } from './tallystore';
import type { Campaign, Tally } from './types';

function storage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

const rehearsal = source.rehearsal ?? null;

export const tallyStore = new TallyStore<CampaignView>({
  noteChunk: source.noteChunk,
  notes: (position) => source.notes(position),
  ready: loadViewer,
  view: (key, address) => {
    const opened = openView(key, address);
    return 'error' in opened ? null : opened.view;
  },
  open: (views, notes) =>
    rehearsal
      ? Promise.resolve(rehearsal.open([...views.keys()], notes))
      : openNotes(
          [...views.values()].map(({ id, fingerprint, key, address }) => ({ id, fingerprint, key, address })),
          notes,
          () => openWith(new Map([...views].map(([id, tracked]) => [id, tracked.view])), notes, 0),
        ),
  dates: rehearsal ? rehearsal.dates : findDonationDates,
  storage: storage(),
  cacheKey: TALLIES_KEY,
  samples: source.sampleDonations ?? null,
  refreshMs: 30_000,
  retryMs: 3_000,
});

/** The published snapshot, asked for as the page starts so that its totals can show before anything is counted. */
export const snapshot = fetchSnapshot(rehearsal?.snapshot() ?? null);
void snapshot.then((taken) => {
  if (taken?.published) tallyStore.publish(taken.published);
});

const PENDING: Tally = { status: 'pending', basis: 'none', donations: [] };
const UNVERIFIED: Tally = { status: 'unverified', basis: 'none', donations: [] };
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

export function useTallyProgress(): TallyProgress {
  return useSyncExternalStore(tallyStore.subscribe, tallyStore.progress);
}
