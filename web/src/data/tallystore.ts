import { toHex } from '@/lib/bytes';
import type { Found, ScanNote, ScanView } from '@/lib/scan';
import { decodeCache, encodeCache, mergeDonations, type CachedTally } from '@/lib/tally';
import type { Campaign, Donation, Tally } from './types';

/** A fundraiser's opened viewing key. Freed when the store stops using it. */
export interface View {
  free(): void;
}

export interface Tracked<V extends View = View> extends ScanView {
  view: V;
  /** Notes `[0, reached)` of the pool have been tried against this view. */
  reached: bigint;
}

/** What the store needs from outside: the pool, the decryption, and somewhere to keep its work. */
export interface TallyDeps<V extends View = View> {
  noteChunk: number;
  /** Up to one chunk of notes from `position`, a multiple of `noteChunk`. */
  notes(position: bigint): Promise<ScanNote[]>;
  /** Resolves once `view` and `open` can be used. */
  ready(): Promise<void>;
  /** The view of `address` under `key`, or null when the pair cannot be used. */
  view(key: Uint8Array, address: string): V | null;
  /** Tries `notes` against `views`; offsets index into `notes`. */
  open(views: Map<string, Tracked<V>>, notes: ScanNote[]): Promise<Found[]>;
  /** Looks up when donations were made and reports them as found; may never report. */
  dates(commitments: string[], found: (dates: Map<string, number>) => void, signal: AbortSignal): Promise<void>;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  cacheKey: string;
  /** Sample donations instead of the pool, for the sample-data build. */
  samples: (() => Map<string, Donation[]>) | null;
  /** How often the pool is read again while the page is visible; 0 turns that off. */
  refreshMs: number;
}

const PENDING: Tally = { status: 'pending', donations: [] };

/** True when the fundraiser published a viewing key that its total can be counted with. */
export function countable(campaign: Pick<Campaign, 'viewingKey' | 'duplicate'>): boolean {
  return Boolean(campaign.viewingKey) && !campaign.duplicate;
}

/**
 * Finds each fundraiser's donations by trying every note of the shielded pool against its
 * viewing key, in this browser. One pass serves every fundraiser on screen, and a later visit
 * resumes from where the last one stopped.
 */
export class TallyStore<V extends View = View> {
  private tallies = new Map<string, Tally>();
  private tracked = new Map<string, Tracked<V>>();
  private listeners = new Set<() => void>();
  /** How many notes of the pool every caught-up fundraiser has been tried against. */
  private seen = 0n;
  private cache = new Map<string, CachedTally>();
  /** The pool position the stored donations are complete up to. */
  private cacheAt = 0n;
  private loaded = false;
  private running: Promise<void> | null = null;
  private queued: Promise<void> | null = null;
  /** Views replaced during a pass, freed once it ends: the pass may still be using them. */
  private retired: V[] = [];
  private dating: AbortController | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: TallyDeps<V>) {}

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

  private get chunk(): bigint {
    return BigInt(this.deps.noteChunk);
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const cache = decodeCache(this.deps.storage?.getItem(this.deps.cacheKey) ?? null);
      this.cacheAt = cache.next;
      this.seen = cache.next;
      this.cache = cache.campaigns;
    } catch {
      // No storage: every visit scans from the start.
    }
  }

  private save(): void {
    const next = this.seen - (this.seen % this.chunk);
    const campaigns = new Map<string, CachedTally>();
    for (const [id, tracked] of this.tracked) {
      const tally = this.tallies.get(id);
      if (tally && tracked.reached >= this.seen && tally.status !== 'pending') campaigns.set(id, { fingerprint: tracked.fingerprint, donations: tally.donations });
    }
    try {
      this.deps.storage?.setItem(this.deps.cacheKey, encodeCache({ next, campaigns }));
    } catch {
      // Storage is full or blocked; the next visit scans again.
    }
  }

  private retire(view: V): void {
    if (this.running) this.retired.push(view);
    else view.free();
  }

  /** Starts following these fundraisers. Safe to call again with the same ones. */
  async track(campaigns: Campaign[]): Promise<void> {
    if (this.deps.samples) {
      const samples = this.deps.samples();
      for (const campaign of campaigns) {
        this.set(campaign.id, countable(campaign) ? { status: 'ready', donations: samples.get(campaign.id) ?? [] } : { status: 'unverified', donations: [] });
      }
      this.emit();
      return;
    }
    await this.deps.ready();
    this.load();
    let added = false;
    for (const campaign of campaigns) {
      const fingerprint = campaign.viewingKey && countable(campaign) ? `${campaign.address}:${toHex(campaign.viewingKey)}` : null;
      const known = this.tracked.get(campaign.id);
      if (known && known.fingerprint === fingerprint) continue;
      if (known) {
        this.tracked.delete(campaign.id);
        this.retire(known.view);
      }
      const view = fingerprint && campaign.viewingKey ? this.deps.view(campaign.viewingKey, campaign.address) : null;
      if (!fingerprint || !view) {
        this.set(campaign.id, { status: 'unverified', donations: [] });
        continue;
      }
      const cached = this.cache.get(campaign.id);
      const resumable = cached?.fingerprint === fingerprint;
      this.tracked.set(campaign.id, { id: campaign.id, view, fingerprint, key: campaign.viewingKey!, address: campaign.address, reached: resumable ? this.cacheAt : 0n });
      this.set(campaign.id, { status: 'pending', donations: resumable ? cached.donations : [] });
      added = true;
    }
    this.emit();
    if (added || !this.running) void this.refresh();
    if (this.deps.refreshMs > 0) {
      this.timer ??= setInterval(() => {
        if (document.visibilityState === 'visible') void this.refresh();
      }, this.deps.refreshMs);
    }
  }

  /** Reads what the pool gained. Resolves after a pass that started no earlier than this call. */
  refresh(): Promise<void> {
    if (this.running) {
      this.queued ??= this.running.then(() => {
        this.queued = null;
        return this.refresh();
      });
      return this.queued;
    }
    this.running = this.pass().finally(() => {
      this.running = null;
      for (const view of this.retired.splice(0)) view.free();
    });
    return this.running;
  }

  /** Tries notes `[from, until)`, or to the end of the pool, against `views`. Returns where it stopped. */
  private async scan(views: Map<string, Tracked<V>>, from: bigint, until: bigint | null): Promise<bigint> {
    let position = from - (from % this.chunk);
    while (until === null || position < until) {
      const notes = await this.deps.notes(position);
      const first = position < from ? Number(from - position) : 0;
      const last = until !== null && position + BigInt(notes.length) > until ? Number(until - position) : notes.length;
      const slice = notes.slice(first, last);
      const start = position + BigInt(first);
      const found = slice.length > 0 ? await this.deps.open(views, slice) : [];
      const lists = new Map<string, Donation[]>();
      for (const hit of found) {
        // A fundraiser whose key or address changed during the pass is being counted afresh.
        if (this.tracked.get(hit.id) !== views.get(hit.id)) continue;
        lists.set(hit.id, [...(lists.get(hit.id) ?? []), { position: start + BigInt(hit.offset), credits: hit.credits, text: hit.text, commitment: hit.commitment, at: null }]);
      }
      if (lists.size > 0) {
        for (const [id, list] of lists) {
          const tally = this.get(id);
          this.set(id, { ...tally, donations: mergeDonations(tally.donations, list) });
        }
        this.emit();
      }
      position += BigInt(notes.length);
      if (notes.length < this.deps.noteChunk) break;
    }
    return position > from ? position : from;
  }

  private async pass(): Promise<void> {
    const scanning = new Map(this.tracked);
    const current = ([id, tracked]: [string, Tracked<V>]) => this.tracked.get(id) === tracked;
    try {
      const behind = [...new Set([...scanning.values()].map((tracked) => tracked.reached))].filter((reached) => reached < this.seen).sort((a, b) => (a < b ? -1 : 1));
      for (const start of behind) {
        const group = new Map([...scanning].filter(([, tracked]) => tracked.reached === start));
        const reached = await this.scan(group, start, this.seen);
        // A node that is behind answers short. Stopping here keeps the gap from being skipped.
        if (reached < this.seen) throw new Error('the pool answered short of what was already read');
        for (const tracked of group.values()) tracked.reached = reached;
      }
      const end = await this.scan(scanning, this.seen, null);
      for (const tracked of scanning.values()) tracked.reached = end;
      this.seen = end;
      for (const entry of [...scanning].filter(current)) this.set(entry[0], { ...this.get(entry[0]), status: 'ready' });
      this.save();
      this.emit();
      this.date();
    } catch {
      for (const [id] of [...scanning].filter(current)) {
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
    void this.deps
      .dates(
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
      )
      .catch(() => undefined);
  }
}
