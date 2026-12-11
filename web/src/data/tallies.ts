import { useSyncExternalStore } from 'react';
import { CONTRACT_ID, NETWORK } from '@/config';
import { toHex } from '@/lib/bytes';
import { findDonationDates } from '@/lib/dates';
import { decodeCache, encodeCache, mergeDonations, type CachedTally } from '@/lib/tally';
import { loadViewer, openView, type CampaignView } from '@/lib/viewer';
import { source } from './index';
import type { Campaign, Donation, Tally } from './types';

const CACHE_KEY = `dashfund:${NETWORK}:${CONTRACT_ID ?? 'none'}:tallies:v2`;
const REFRESH_MS = 30_000;

interface Tracked {
  view: CampaignView;
  fingerprint: string;
  /** Not yet read from the start of the pool up to the shared cursor. */
  fresh: boolean;
}

const PENDING: Tally = { status: 'pending', donations: [] };

/**
 * Finds each fundraiser's donations by trying every note of the shielded pool against its
 * viewing key, in this browser. One pass serves every fundraiser on screen, and a later visit
 * resumes from where the last one stopped.
 */
class TallyStore {
  private tallies = new Map<string, Tally>();
  private tracked = new Map<string, Tracked>();
  private listeners = new Set<() => void>();
  private cursor = 0n;
  private cache = new Map<string, CachedTally>();
  private loaded = false;
  private running: Promise<void> | null = null;
  private again = false;
  private dating: AbortController | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get(id: string): Tally {
    return this.tallies.get(id) ?? PENDING;
  }

  all(): ReadonlyMap<string, Tally> {
    return this.tallies;
  }

  private set(id: string, tally: Tally): void {
    this.tallies = new Map(this.tallies).set(id, tally);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const cache = decodeCache(localStorage.getItem(CACHE_KEY));
      this.cursor = cache.next;
      this.cache = cache.campaigns;
    } catch {
      // No storage: every visit scans from the start.
    }
  }

  private save(): void {
    const campaigns = new Map<string, CachedTally>();
    for (const [id, tracked] of this.tracked) {
      const tally = this.tallies.get(id);
      if (tally && !tracked.fresh && tally.status !== 'pending') campaigns.set(id, { fingerprint: tracked.fingerprint, donations: tally.donations });
    }
    try {
      localStorage.setItem(CACHE_KEY, encodeCache({ next: this.cursor, campaigns }));
    } catch {
      // Storage is full or blocked; the next visit scans again.
    }
  }

  /** Starts following these fundraisers. Safe to call again with the same ones. */
  async track(campaigns: Campaign[]): Promise<void> {
    if ('sampleDonations' in source) {
      const samples = (source as { sampleDonations(): Map<string, Donation[]> }).sampleDonations();
      for (const campaign of campaigns) {
        const verified = campaign.viewingKey && !campaign.duplicate;
        this.set(campaign.id, verified ? { status: 'ready', donations: samples.get(campaign.id) ?? [] } : { status: 'unverified', donations: [] });
      }
      this.emit();
      return;
    }
    await loadViewer();
    this.load();
    let added = false;
    for (const campaign of campaigns) {
      const fingerprint = campaign.viewingKey && !campaign.duplicate ? `${campaign.address}:${toHex(campaign.viewingKey)}` : null;
      const known = this.tracked.get(campaign.id);
      if (known && known.fingerprint === fingerprint) continue;
      if (known) {
        known.view.free();
        this.tracked.delete(campaign.id);
      }
      const opened = fingerprint && campaign.viewingKey ? openView(campaign.viewingKey, campaign.address) : null;
      if (!opened || 'error' in opened) {
        this.set(campaign.id, { status: 'unverified', donations: [] });
        continue;
      }
      const cached = this.cache.get(campaign.id);
      const resumable = cached?.fingerprint === fingerprint;
      this.tracked.set(campaign.id, { view: opened.view, fingerprint: fingerprint!, fresh: !resumable });
      this.set(campaign.id, { status: 'pending', donations: resumable ? cached.donations : [] });
      added = true;
    }
    this.emit();
    if (added || !this.running) void this.refresh();
    this.timer ??= setInterval(() => {
      if (document.visibilityState === 'visible') void this.refresh();
    }, REFRESH_MS);
  }

  /** Reads what the pool gained since the last pass. */
  refresh(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.pass().finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.refresh();
      }
    });
    return this.running;
  }

  private async scan(views: Map<string, Tracked>, from: bigint, to: bigint | null): Promise<bigint> {
    let position = from;
    while (to === null || position < to) {
      const notes = await source.notes(position);
      const found = new Map<string, Donation[]>();
      notes.forEach((note, offset) => {
        for (const [id, tracked] of views) {
          const donation = tracked.view.open(note.cmx, note.nullifier, note.encryptedNote);
          if (!donation) continue;
          const list = found.get(id) ?? [];
          list.push({ position: position + BigInt(offset), credits: donation.credits, text: donation.text ?? null, commitment: toHex(note.cmx), at: null });
          found.set(id, list);
          donation.free();
        }
      });
      if (found.size > 0) {
        for (const [id, list] of found) {
          const tally = this.get(id);
          this.set(id, { ...tally, donations: mergeDonations(tally.donations, list) });
        }
        this.emit();
      }
      position += BigInt(notes.length);
      if (notes.length < source.noteChunk) break;
    }
    return position - (position % BigInt(source.noteChunk));
  }

  private async pass(): Promise<void> {
    const scanning = new Map(this.tracked);
    try {
      const fresh = new Map([...scanning].filter(([, tracked]) => tracked.fresh));
      if (fresh.size > 0 && this.cursor > 0n) await this.scan(fresh, 0n, this.cursor);
      this.cursor = await this.scan(scanning, this.cursor, null);
      for (const [id, tracked] of scanning) {
        tracked.fresh = false;
        this.set(id, { ...this.get(id), status: 'ready' });
      }
      this.save();
      this.emit();
      this.date();
    } catch {
      for (const id of scanning.keys()) {
        const tally = this.get(id);
        if (tally.status === 'pending') this.set(id, { ...tally, status: 'stale' });
      }
      this.emit();
    }
  }

  private date(): void {
    const undated = [...this.tallies.values()].flatMap((tally) => tally.donations.filter((donation) => donation.at == null).map((donation) => donation.commitment));
    if (undated.length === 0) return;
    this.dating?.abort();
    this.dating = new AbortController();
    void findDonationDates(
      undated,
      (dates) => {
        for (const [id, tally] of this.tallies) {
          if (!tally.donations.some((donation) => dates.has(donation.commitment))) continue;
          this.set(id, { ...tally, donations: tally.donations.map((donation) => (dates.has(donation.commitment) ? { ...donation, at: dates.get(donation.commitment)! } : donation)) });
        }
        this.save();
        this.emit();
      },
      this.dating.signal,
    ).catch(() => undefined);
  }
}

export const tallyStore = new TallyStore();

export function useTally(id: string): Tally {
  return useSyncExternalStore(tallyStore.subscribe, () => tallyStore.get(id));
}

export function useTallies(): ReadonlyMap<string, Tally> {
  return useSyncExternalStore(tallyStore.subscribe, () => tallyStore.all());
}
