import { toHex } from '@/lib/bytes';
import type { Found, ScanNote, ScanView } from '@/lib/scan';
import { decodeCache, encodeCache, mergeDonations, type CachedTally, type TallyCache } from '@/lib/tally';
import type { Campaign, Donation, Tally, TallyStatus } from './types';

/** A fundraiser's opened viewing key. Freed when the store stops using it. */
export interface View {
  free(): void;
}

/** What a completed count found: here, or on an earlier visit. */
export interface Count {
  donations: Donation[];
  /** The count covers notes `[0, through)` of the pool. */
  through: bigint;
}

export interface Tracked<V extends View = View> extends ScanView {
  view: V;
  /** Notes `[0, reached)` of the pool have been tried against this view, including by a pass still running. */
  reached: bigint;
  /** What those notes paid this fundraiser. */
  found: Donation[];
  /** The last completed count. Only this is shown and stored: what a pass finds waits until the pass completes. */
  counted: Count | null;
  /** Where its own count stands, even while a preview for another key is on screen. */
  status: TallyStatus;
  /** The site's published donations for this fundraiser, shown until it is counted here. */
  published: Donation[] | null;
}

/** Totals the site published when it was built, with when they were taken. */
export interface Published {
  at: number;
  tallies: TallyCache;
}

export interface TallyProgress {
  /** A count is running. */
  counting: boolean;
  /** How far into the pool the slowest fundraiser has been counted. */
  tried: number;
  /** How many notes the pool is known to hold, or null when nothing says yet. */
  size: number | null;
  /** Every fundraiser's count reaches `size`. */
  exact: boolean;
  /** How many notes of the pool every fundraiser's count covers, once each has one. */
  counted: number | null;
  /** When the published totals were taken, once they are known. */
  publishedAt: number | null;
  /** The last count failed; another starts after a short wait. */
  failed: boolean;
  /** The last count failed because a node answered with fewer notes than the pool is known to hold. */
  behind: boolean;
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
  /** The first wait before a failed count is tried again; it doubles each time. 0 turns that off. */
  retryMs: number;
}

const PENDING: Tally = { status: 'pending', basis: 'none', donations: [] };
const UNVERIFIED: Tally = { status: 'unverified', basis: 'none', donations: [] };
/** Chunks requested beyond the one being read, when the pool is known to reach them. */
const AHEAD = 2;
const MAX_RETRY_MS = 30_000;

class ShortAnswer extends Error {
  constructor() {
    super('the pool answered short of its known size');
  }
}

/** True when the fundraiser published a viewing key that its total can be counted with. */
export function countable(campaign: Pick<Campaign, 'viewingKey' | 'duplicate'>): boolean {
  return Boolean(campaign.viewingKey) && !campaign.duplicate;
}

const max = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (values: bigint[]) => values.reduce((low, value) => (value < low ? value : low));
const dated = (donations: Donation[]) => donations.filter((donation) => donation.at != null).length;
const fingerprintOf = (campaign: Campaign) => (countable(campaign) ? `${campaign.address}:${toHex(campaign.viewingKey!)}` : null);

/**
 * Finds each fundraiser's donations by trying every note of the shielded pool against its
 * viewing key, in this browser. One pass serves every fundraiser on screen, and each resumes
 * from how far its stored count reaches. Every tab of this browser shares what is stored, and
 * takes up a count another tab has taken further. Until a fundraiser has been counted here, it
 * may show the totals the site published; those are never stored or mixed with what is counted.
 */
export class TallyStore<V extends View = View> {
  private tallies = new Map<string, Tally>();
  private tracked = new Map<string, Tracked<V>>();
  private listeners = new Set<() => void>();
  /** The most notes a node has shown this browser: read in order here, or stored by any tab in it. Only this is stored. */
  private observed = 0n;
  /** How many notes the published totals say the pool held. It lasts for this visit, until other totals are published. */
  private claimed = 0n;
  /** Something besides a running count has said how big the pool is: what was stored or published, or a completed count. */
  private sized = false;
  /** Fundraisers were followed since the last pass took up its list. */
  private unscanned = false;
  /** The stored counts, as last read. */
  private rows = new Map<string, CachedTally>();
  private published: Published | null = null;
  /** Fundraisers passed to `track` while the decryption module loads. */
  private waiting = new Map<string, Campaign>();
  private adopting: Promise<boolean> | null = null;
  private running: Promise<void> | null = null;
  private queued: Promise<void> | null = null;
  /** Views replaced during a pass, freed once it ends: the pass may still be using them. */
  private retired: V[] = [];
  private dating: AbortController | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private failures = 0;
  private behind = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private progressNow: TallyProgress = { counting: false, tried: 0, size: null, exact: false, counted: null, publishedAt: null, failed: false, behind: false };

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

  progress = (): TallyProgress => this.progressNow;

  private set(id: string, tally: Tally): void {
    this.tallies = new Map(this.tallies).set(id, tally);
  }

  private show(tracked: Tracked<V>, status: TallyStatus = tracked.status): void {
    tracked.status = status;
    if (tracked.counted) this.set(tracked.id, { status, basis: 'counted', donations: tracked.counted.donations });
    else if (tracked.published) this.set(tracked.id, { status, basis: 'published', donations: tracked.published });
    else this.set(tracked.id, { status, basis: 'none', donations: [] });
  }

  /** How far every followed fundraiser's count reaches, once each has one. */
  private get complete(): bigint | null {
    const counts = [...this.tracked.values()].map((tracked) => tracked.counted?.through ?? null);
    return counts.length > 0 && !counts.includes(null) ? min(counts as bigint[]) : null;
  }

  private emit(): void {
    const behind = [...this.tracked.values()].filter((tracked) => !tracked.counted || this.running);
    const complete = this.complete;
    this.progressNow = {
      counting: this.running !== null,
      tried: Number(behind.length > 0 ? min(behind.map((tracked) => tracked.reached)) : (complete ?? 0n)),
      size: this.sized ? Number(this.floor) : null,
      exact: complete !== null && complete >= this.floor,
      counted: complete === null ? null : Number(complete),
      publishedAt: this.published?.at ?? null,
      failed: this.failures > 0,
      behind: this.failures > 0 && this.behind,
    };
    for (const listener of this.listeners) listener();
  }

  private get chunk(): bigint {
    return BigInt(this.deps.noteChunk);
  }

  /** The most notes the pool is known to hold. A count must reach it to complete. */
  private get floor(): bigint {
    return max(this.observed, this.claimed);
  }

  private observe(size: bigint): void {
    if (size <= this.observed) return;
    this.observed = size;
    this.outrun();
  }

  /** A count that stops short of what the pool is known to hold is no longer ready: it waits for the pass that reaches the rest. */
  private outrun(): void {
    for (const tracked of this.tracked.values()) {
      if (tracked.counted && tracked.counted.through < this.floor && tracked.status === 'ready') this.show(tracked, 'pending');
    }
  }

  /**
   * What this browser stored last, from this tab or another. Its size counts as observed, and a
   * count of a followed fundraiser that reaches at least as far as this tab's is taken up, with
   * the dates either one found.
   */
  private stored(): TallyCache {
    let text: string | null = null;
    try {
      text = this.deps.storage?.getItem(this.deps.cacheKey) ?? null;
    } catch {
      // No storage: every visit scans from the start.
    }
    const cache = decodeCache(text);
    this.rows = cache.campaigns;
    this.sized ||= cache.size > 0n;
    this.observe(cache.size);
    for (const tracked of this.tracked.values()) {
      const row = cache.campaigns.get(tracked.id);
      if (row?.fingerprint !== tracked.fingerprint || (tracked.counted && row.through < tracked.counted.through)) continue;
      const donations = mergeDonations(tracked.counted?.donations ?? [], row.donations);
      if (tracked.counted?.through === row.through && dated(donations) === dated(tracked.counted.donations)) continue;
      const ahead = tracked.counted?.through !== row.through;
      tracked.counted = { donations, through: row.through };
      tracked.found = mergeDonations(tracked.found, donations);
      tracked.reached = max(tracked.reached, row.through);
      tracked.published = null;
      this.show(tracked, !ahead ? tracked.status : row.through >= this.floor ? 'ready' : tracked.status === 'stale' ? 'stale' : 'pending');
    }
    return cache;
  }

  /**
   * Merges this tab's counts into what is stored, read in the same tick: each followed
   * fundraiser's count replaces a stored one that does not reach further, every other stored
   * count is kept, and the stored size only grows.
   */
  private save(): void {
    const stored = this.stored();
    const campaigns = new Map(stored.campaigns);
    for (const [id, tracked] of this.tracked) {
      if (tracked.counted) campaigns.set(id, { fingerprint: tracked.fingerprint, ...tracked.counted });
    }
    const text = encodeCache({ size: this.observed, campaigns });
    if (text === encodeCache(stored)) return;
    try {
      this.deps.storage?.setItem(this.deps.cacheKey, text);
    } catch {
      // Storage is full or blocked; the next visit scans again.
    }
  }

  private retire(view: V): void {
    if (this.running) this.retired.push(view);
    else view.free();
  }

  private offer(tracked: Tracked<V>): void {
    if (tracked.counted || tracked.published || !this.published) return;
    const entry = this.published.tallies.campaigns.get(tracked.id);
    if (entry?.fingerprint !== tracked.fingerprint) return;
    tracked.published = entry.donations;
    this.show(tracked);
  }

  /**
   * What a fundraiser not followed yet can show before the decryption module has loaded: what
   * this browser counted on an earlier visit, or else the published totals, under the same key.
   */
  private preview(campaign: Campaign): void {
    const fingerprint = fingerprintOf(campaign);
    if (!fingerprint) return;
    const known = this.tracked.get(campaign.id);
    if (known?.fingerprint === fingerprint) {
      this.show(known);
      return;
    }
    const cached = this.rows.get(campaign.id);
    const published = this.published?.tallies.campaigns.get(campaign.id);
    if (cached?.fingerprint === fingerprint) this.set(campaign.id, { status: 'pending', basis: 'counted', donations: cached.donations });
    else if (published?.fingerprint === fingerprint) this.set(campaign.id, { status: 'pending', basis: 'published', donations: published.donations });
    else this.set(campaign.id, PENDING);
  }

  /**
   * Shows the site's published totals for the fundraisers not yet counted in this browser
   * whose address and key are still the ones they were published for. Each is still counted
   * here from the start of the pool.
   */
  publish(published: Published): void {
    if (this.deps.samples) return;
    this.published = published;
    this.claimed = published.tallies.size;
    this.sized ||= this.claimed > 0n;
    this.outrun();
    for (const tracked of this.tracked.values()) this.offer(tracked);
    for (const campaign of this.waiting.values()) this.preview(campaign);
    this.emit();
    const complete = this.complete;
    if (this.tracked.size > 0 && !this.running && (complete === null || complete < this.floor)) void this.refresh();
  }

  /** Starts following these fundraisers. Safe to call again with the same ones. Never rejects. */
  async track(campaigns: Campaign[]): Promise<void> {
    if (this.deps.samples) {
      const samples = this.deps.samples();
      for (const campaign of campaigns) {
        this.set(campaign.id, countable(campaign) ? { status: 'ready', basis: 'counted', donations: samples.get(campaign.id) ?? [] } : UNVERIFIED);
      }
      this.emit();
      return;
    }
    this.stored();
    for (const campaign of campaigns) {
      this.waiting.set(campaign.id, campaign);
      this.preview(campaign);
    }
    this.emit();
    if (this.deps.refreshMs > 0) {
      this.timer ??= setInterval(() => {
        if (document.visibilityState === 'visible') void this.refresh();
      }, this.deps.refreshMs);
    }
    if ((await this.adopt()) && (this.unscanned || !this.running)) void this.refresh();
  }

  /**
   * Loads the decryption module, then follows the fundraisers waiting for it. Resolves to
   * whether the module loaded: when it did not, the failure is counted once, however many
   * callers were waiting, and tried again later.
   */
  private adopt(): Promise<boolean> {
    this.adopting ??= this.deps.ready().then(
      () => {
        this.adopting = null;
        this.follow();
        return true;
      },
      () => {
        this.adopting = null;
        this.failed();
        return false;
      },
    );
    return this.adopting;
  }

  private follow(): void {
    const rows = this.stored().campaigns;
    const campaigns = [...this.waiting.values()];
    this.waiting.clear();
    for (const campaign of campaigns) {
      const key = countable(campaign) ? campaign.viewingKey : null;
      const fingerprint = fingerprintOf(campaign);
      const known = this.tracked.get(campaign.id);
      if (known && known.fingerprint === fingerprint) continue;
      if (known) {
        this.tracked.delete(campaign.id);
        this.retire(known.view);
      }
      const view = key ? this.deps.view(key, campaign.address) : null;
      if (!key || !fingerprint || !view) {
        this.set(campaign.id, UNVERIFIED);
        continue;
      }
      const row = rows.get(campaign.id);
      const resumed = row?.fingerprint === fingerprint ? { donations: row.donations, through: row.through } : null;
      const tracked: Tracked<V> = {
        id: campaign.id,
        view,
        fingerprint,
        key,
        address: campaign.address,
        reached: resumed?.through ?? 0n,
        found: resumed?.donations ?? [],
        counted: resumed,
        status: 'pending',
        published: null,
      };
      this.tracked.set(campaign.id, tracked);
      this.show(tracked, 'pending');
      this.offer(tracked);
      this.unscanned = true;
    }
    this.emit();
  }

  /**
   * Keeps what the failed pass read of the pool's size, takes up what another tab counted
   * further, marks every total on screen as not checked, and tries again after a wait.
   */
  private failed(behind = false): void {
    this.save();
    this.behind = behind;
    for (const tracked of this.tracked.values()) this.show(tracked, 'stale');
    for (const campaign of this.waiting.values()) {
      this.preview(campaign);
      const tally = this.get(campaign.id);
      if (tally.status === 'pending') this.set(campaign.id, { ...tally, status: 'stale' });
    }
    this.failures += 1;
    if (this.deps.retryMs > 0) {
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => void this.refresh(), Math.min(MAX_RETRY_MS, this.deps.retryMs * 2 ** (this.failures - 1)));
    }
    this.emit();
  }

  /** Reads what the pool gained. Resolves after a pass that started no earlier than this call. */
  refresh = (): Promise<void> => {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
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
      // A chunk that answered as the pass ended may have shown more of the pool than the pass stored.
      this.save();
      this.emit();
    });
    this.emit();
    return this.running;
  };

  private fetch(position: bigint): Promise<ScanNote[]> {
    const notes = this.deps.notes(position);
    // A chunk read ahead may never be waited for, or may answer after its pass has failed: what it shows of
    // the pool's size is still kept for later visits, and its failure must not go unhandled.
    notes.then(
      (read) => {
        const end = position + BigInt(read.length);
        if (read.length === 0 || end <= this.observed) return;
        this.observe(end);
        if (this.running) return;
        this.save();
        this.emit();
      },
      () => undefined,
    );
    return notes;
  }

  /** Tries notes `[from, until)`, or to the end of the pool, against `views`. Returns where it stopped. */
  private async scan(views: Map<string, Tracked<V>>, from: bigint, until: bigint | null): Promise<bigint> {
    let position = from - (from % this.chunk);
    const ahead: Promise<ScanNote[]>[] = [];
    let next = position;
    // Beyond the chunk that is needed next, only chunks the pool is known to hold are asked for.
    const request = () => {
      while (ahead.length <= AHEAD && (until === null || next < until) && (ahead.length === 0 || next < this.floor)) {
        ahead.push(this.fetch(next));
        next += this.chunk;
      }
    };
    request();
    while (until === null || position < until) {
      const notes = await ahead.shift()!;
      const end = position + BigInt(notes.length);
      // The pool never shrinks: a chunk that ends short of what is known came from a node that is behind.
      if (notes.length < this.deps.noteChunk && end < this.floor) throw new ShortAnswer();
      // A full chunk means the pool goes on, so the next one is asked for while this one is read.
      if (notes.length === this.deps.noteChunk) request();
      const first = position < from ? Number(from - position) : 0;
      const last = until !== null && end > until ? Number(until - position) : notes.length;
      const slice = notes.slice(first, last);
      const start = position + BigInt(first);
      const found = slice.length > 0 ? await this.deps.open(views, slice) : [];
      const lists = new Map<string, Donation[]>();
      for (const hit of found) {
        lists.set(hit.id, [...(lists.get(hit.id) ?? []), { position: start + BigInt(hit.offset), credits: hit.credits, text: hit.text, commitment: hit.commitment, at: null }]);
      }
      const tried = start + BigInt(slice.length);
      for (const tracked of views.values()) {
        // A fundraiser whose key or address changed during the pass is being counted afresh.
        if (this.tracked.get(tracked.id) !== tracked) continue;
        const list = lists.get(tracked.id);
        if (list) tracked.found = mergeDonations(tracked.found, list);
        tracked.reached = max(tracked.reached, tried);
      }
      this.emit();
      position = end;
      if (notes.length < this.deps.noteChunk) break;
    }
    return position > from ? position : from;
  }

  /**
   * Brings every followed fundraiser to the end of the pool: those furthest behind first, each
   * joined by the others as it reaches where they stand, so no note is tried twice for one key.
   */
  private async pass(): Promise<void> {
    if (this.waiting.size > 0 && !(await this.adopt())) return;
    this.stored();
    const scanning = new Map(this.tracked);
    this.unscanned = false;
    const from = new Map([...scanning].map(([id, tracked]) => [id, tracked.reached]));
    const starts = [...new Set(from.values())].sort((a, b) => (a < b ? -1 : 1));
    try {
      let end = 0n;
      for (const [index, start] of (starts.length > 0 ? starts : [this.floor]).entries()) {
        end = await this.scan(new Map([...scanning].filter(([id]) => from.get(id)! <= start)), start, starts[index + 1] ?? null);
      }
      // What was published, or counted in another tab, while this pass ran may reach further than it did.
      this.stored();
      if (end < this.floor) throw new ShortAnswer();
      this.sized = true;
      this.failures = 0;
      for (const tracked of scanning.values()) {
        if (this.tracked.get(tracked.id) !== tracked) continue;
        tracked.counted = { donations: tracked.found, through: end };
        tracked.published = null;
        this.show(tracked, 'ready');
      }
      this.save();
      this.emit();
      this.date();
    } catch (error) {
      // What the pass staged is dropped: the next one starts from each completed count.
      for (const tracked of scanning.values()) {
        tracked.reached = tracked.counted?.through ?? 0n;
        tracked.found = tracked.counted?.donations ?? [];
      }
      this.failed(error instanceof ShortAnswer);
    }
  }

  private date(): void {
    const undated = [...this.tracked.values()].flatMap((tracked) => (tracked.counted?.donations ?? []).filter((donation) => donation.at == null).map((donation) => donation.commitment));
    if (undated.length === 0) return;
    this.dating?.abort();
    this.dating = new AbortController();
    void this.deps
      .dates(
        undated,
        (dates) => {
          const dated = (donations: Donation[]) => donations.map((donation) => (dates.has(donation.commitment) ? { ...donation, at: dates.get(donation.commitment)! } : donation));
          for (const tracked of this.tracked.values()) {
            if (!tracked.counted?.donations.some((donation) => dates.has(donation.commitment))) continue;
            tracked.found = dated(tracked.found);
            tracked.counted = { ...tracked.counted, donations: dated(tracked.counted.donations) };
            this.show(tracked);
          }
          this.save();
          this.emit();
        },
        this.dating.signal,
      )
      .catch(() => undefined);
  }
}
