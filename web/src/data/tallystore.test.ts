import { describe, expect, it, vi } from 'vitest';
import type { Found, ScanNote } from '@/lib/scan';
import { decodeCache, raised } from '@/lib/tally';
import { TALLIES_KEY } from './remembered';
import { TallyStore, type Published, type TallyDeps, type Tracked, type View } from './tallystore';
import type { Campaign, Donation } from './types';

const CHUNK = 4;

interface FakeView extends View {
  tag: number;
  freed: boolean;
}

/** A pool where note `n` pays `amount` to the view tagged `to` (0 pays nobody). */
class Pool {
  notes: { to: number; amount: bigint }[] = [];
  /** When set, the node answers as if the pool ended here. */
  lag: number | null = null;
  reads: bigint[] = [];
  views: FakeView[] = [];
  stored = new Map<string, string>();
  /** Called at the start of every decryption, to interleave other work with a pass. */
  onOpen: (() => Promise<void> | void) | null = null;
  /** Chunks a lagging node answers short, by position. */
  short = new Set<bigint>();
  /** How long the node takes to answer each chunk, by position. */
  wait: (position: bigint) => number = () => 0;
  /** Reads that fail before the node answers again. */
  failures = 0;
  opened: bigint[] = [];

  pay(to: number, amount: bigint): void {
    this.notes.push({ to, amount });
  }

  filler(count: number): void {
    for (let index = 0; index < count; index += 1) this.pay(0, 0n);
  }

  deps(): TallyDeps<FakeView> {
    return {
      noteChunk: CHUNK,
      notes: async (position) => {
        this.reads.push(position);
        const wait = this.wait(position);
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        if (this.failures > 0) {
          this.failures -= 1;
          throw new Error('offline');
        }
        if (this.short.has(position)) return [];
        const end = Math.min(this.lag ?? this.notes.length, this.notes.length);
        return this.notes.slice(Number(position), Math.min(end, Number(position) + CHUNK)).map(({ to, amount }, index): ScanNote => ({ cmx: Uint8Array.of(to), nullifier: Uint8Array.of(Number(amount)), encryptedNote: Uint8Array.of(Number(position) + index) }));
      },
      ready: async () => undefined,
      view: (key) => {
        if (key[0] === 255) return null;
        const view: FakeView = { tag: key[0]!, freed: false, free: () => void (view.freed = true) };
        this.views.push(view);
        return view;
      },
      open: async (views: Map<string, Tracked<FakeView>>, notes) => {
        await this.onOpen?.();
        this.opened.push(BigInt(notes[0]!.encryptedNote[0]!));
        const found: Found[] = [];
        notes.forEach((note, offset) => {
          for (const [id, tracked] of views) {
            if (tracked.view.freed) throw new Error('a freed view was used');
            if (note.cmx[0] === tracked.view.tag) found.push({ id, offset, credits: BigInt(note.nullifier[0]!), text: null, commitment: (note.cmx[0]! * 256 + offset).toString(16).padStart(64, "0") });
          }
        });
        return found;
      },
      dates: async () => undefined,
      storage: { getItem: (key) => this.stored.get(key) ?? null, setItem: (key, value) => void this.stored.set(key, value) },
      cacheKey: 'tallies',
      samples: null,
      refreshMs: 0,
      retryMs: 0,
    };
  }
}

function campaign(id: string, tag: number, overrides: Partial<Campaign> = {}): Campaign {
  return { id, address: `address-${tag}`, viewingKey: Uint8Array.of(tag), duplicate: false, ...overrides } as Campaign;
}

async function settle(store: TallyStore<FakeView>, campaigns: Campaign[]): Promise<void> {
  await store.track(campaigns);
  await store.refresh();
}

const total = (store: TallyStore<FakeView>, id: string) => raised(store.get(id).donations);

describe('TallyStore', () => {
  it('counts every payment to a fundraiser across chunk boundaries, once', async () => {
    const pool = new Pool();
    pool.pay(1, 5n);
    pool.filler(3);
    pool.pay(2, 7n);
    pool.pay(1, 2n);
    pool.filler(5);
    pool.pay(1, 1n);
    const store = new TallyStore(pool.deps());
    await settle(store, [campaign('a', 1), campaign('b', 2)]);
    expect(total(store, 'a')).toBe(8n);
    expect(total(store, 'b')).toBe(7n);
    expect(store.get('a').status).toBe('ready');
    expect(store.get('a').donations.map((donation) => donation.position)).toEqual([11n, 5n, 0n]);

    await store.refresh();
    expect(total(store, 'a')).toBe(8n);
  });

  it('picks up payments that arrive later without reading the whole pool again', async () => {
    const pool = new Pool();
    pool.filler(9);
    pool.pay(1, 3n);
    const store = new TallyStore(pool.deps());
    await settle(store, [campaign('a', 1)]);
    pool.reads = [];
    pool.pay(1, 4n);
    await store.refresh();
    expect(total(store, 'a')).toBe(7n);
    expect([...new Set(pool.reads)]).toEqual([8n]);
  });

  it('counts a fundraiser added later from the start of the pool', async () => {
    const pool = new Pool();
    pool.pay(2, 9n);
    pool.filler(8);
    pool.pay(1, 1n);
    const store = new TallyStore(pool.deps());
    await settle(store, [campaign('a', 1)]);
    await settle(store, [campaign('a', 1), campaign('b', 2)]);
    expect(total(store, 'b')).toBe(9n);
    expect(total(store, 'a')).toBe(1n);
  });

  it('resumes from what an earlier visit stored', async () => {
    const pool = new Pool();
    pool.pay(1, 5n);
    pool.filler(8);
    const first = new TallyStore(pool.deps());
    await settle(first, [campaign('a', 1)]);

    pool.pay(1, 6n);
    pool.reads = [];
    const second = new TallyStore(pool.deps());
    await second.track([campaign('a', 1)]);
    expect(total(second, 'a')).toBe(5n);
    expect(second.get('a').status).toBe('pending');
    await second.refresh();
    expect(total(second, 'a')).toBe(11n);
    expect([...new Set(pool.reads)]).toEqual([8n]);
  });

  it('does not skip payments for a stored fundraiser that is followed after the pool moved on', async () => {
    const pool = new Pool();
    pool.pay(1, 1n);
    pool.pay(2, 1n);
    pool.filler(6);
    const first = new TallyStore(pool.deps());
    await settle(first, [campaign('a', 1), campaign('b', 2)]);

    pool.pay(2, 40n);
    pool.filler(4);
    const second = new TallyStore(pool.deps());
    await settle(second, [campaign('a', 1)]);
    await settle(second, [campaign('a', 1), campaign('b', 2)]);
    expect(total(second, 'b')).toBe(41n);

    const third = new TallyStore(pool.deps());
    await settle(third, [campaign('b', 2)]);
    expect(total(third, 'b')).toBe(41n);
  });

  it('does not mark a newly followed fundraiser counted when a lagging node answers short', async () => {
    const pool = new Pool();
    pool.filler(5);
    pool.pay(2, 8n);
    const store = new TallyStore(pool.deps());
    await settle(store, [campaign('a', 1)]);

    pool.lag = 5;
    await settle(store, [campaign('a', 1), campaign('b', 2)]);
    expect(store.get('b').status).toBe('stale');
    expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });

    pool.lag = null;
    await store.refresh();
    expect(store.get('b').status).toBe('ready');
    expect(total(store, 'b')).toBe(8n);
  });

  it('shows no total for a fundraiser without a usable key, or one that shares its address', async () => {
    const pool = new Pool();
    pool.pay(1, 5n);
    const store = new TallyStore(pool.deps());
    await settle(store, [campaign('none', 1, { viewingKey: null }), campaign('copy', 1, { duplicate: true }), campaign('bad', 255)]);
    for (const id of ['none', 'copy', 'bad']) expect(store.get(id)).toEqual({ status: 'unverified', basis: 'none', donations: [] });
  });

  it('starts over when a fundraiser changes its address or key, even in the middle of a pass', async () => {
    const pool = new Pool();
    pool.pay(1, 5n);
    pool.pay(2, 9n);
    pool.filler(4);
    const store = new TallyStore(pool.deps());
    let changed = false;
    pool.onOpen = async () => {
      if (changed) return;
      changed = true;
      await store.track([campaign('a', 2)]);
    };
    await settle(store, [campaign('a', 1)]);
    expect(total(store, 'a')).toBe(9n);
    expect(store.get('a').status).toBe('ready');
    expect(pool.views.find((view) => view.tag === 1)!.freed).toBe(true);

    const later = new TallyStore(pool.deps());
    await settle(later, [campaign('a', 2)]);
    expect(total(later, 'a')).toBe(9n);
  });

  it('drops a total when the fundraiser stops being countable in the middle of a pass', async () => {
    const pool = new Pool();
    pool.pay(1, 5n);
    const store = new TallyStore(pool.deps());
    let changed = false;
    pool.onOpen = async () => {
      if (changed) return;
      changed = true;
      await store.track([campaign('a', 1, { duplicate: true })]);
    };
    await settle(store, [campaign('a', 1)]);
    expect(store.get('a')).toEqual({ status: 'unverified', basis: 'none', donations: [] });
  });

  it('keeps what it had and says so when the network fails', async () => {
    const pool = new Pool();
    pool.pay(1, 5n);
    pool.filler(8);
    const first = new TallyStore(pool.deps());
    await settle(first, [campaign('a', 1)]);

    const deps = pool.deps();
    const second = new TallyStore({ ...deps, notes: async () => Promise.reject(new Error('offline')) });
    await settle(second, [campaign('a', 1)]);
    expect(second.get('a').status).toBe('stale');
    expect(total(second, 'a')).toBe(5n);
  });

  describe('published totals', () => {
    const gift = (position: number, credits: number): Donation => ({ position: BigInt(position), credits: BigInt(credits), text: null, commitment: position.toString(16).padStart(64, '0'), at: 1_800_000_000_000 });
    const published = (entries: Record<string, { fingerprint: string; donations: Donation[] }>, size = 13n): Published => ({
      at: 1_700_000_000_000,
      tallies: { size, campaigns: new Map(Object.entries(entries).map(([id, entry]) => [id, { ...entry, through: size }])) },
    });
    /** Holds every decryption until `release` is called. */
    const gate = (pool: Pool) => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      pool.onOpen = () => held;
      return () => release();
    };

    it('shows them at once, then replaces them with exactly what was counted here', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.filler(6);
      pool.pay(1, 2n);
      pool.filler(5);
      const store = new TallyStore(pool.deps());
      store.publish(published({ a: { fingerprint: 'address-1:01', donations: [gift(9, 40), gift(0, 5)] } }));
      const release = gate(pool);
      await store.track([campaign('a', 1)]);
      expect(store.get('a')).toMatchObject({ status: 'pending', basis: 'published' });
      expect(total(store, 'a')).toBe(45n);

      release();
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(store.get('a').donations.map((donation) => donation.position)).toEqual([7n, 0n]);
      expect(total(store, 'a')).toBe(7n);
    });

    it('counts a fundraiser with published totals from the start of the pool, even when they arrive mid-count', async () => {
      const pool = new Pool();
      pool.pay(1, 3n);
      pool.filler(12);
      const store = new TallyStore(pool.deps());
      const release = gate(pool);
      await store.track([campaign('a', 1)]);
      expect(store.get('a').basis).toBe('none');
      store.publish(published({ a: { fingerprint: 'address-1:01', donations: [gift(4, 9)] } }));
      expect(store.get('a').basis).toBe('published');
      release();
      await store.refresh();
      expect(pool.reads[0]).toBe(0n);
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'a')).toBe(3n);
    });

    it('shows nothing published for a fundraiser whose address or key changed since', async () => {
      const pool = new Pool();
      pool.filler(4);
      const store = new TallyStore(pool.deps());
      store.publish(published({ a: { fingerprint: 'address-1:02', donations: [gift(1, 9)] }, b: { fingerprint: 'address-9:02', donations: [gift(2, 9)] } }));
      const release = gate(pool);
      await store.track([campaign('a', 1), campaign('b', 2)]);
      expect(store.get('a')).toEqual({ status: 'pending', basis: 'none', donations: [] });
      expect(store.get('b')).toEqual({ status: 'pending', basis: 'none', donations: [] });
      release();
    });

    it('never beats what this browser counted itself', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.filler(8);
      await settle(new TallyStore(pool.deps()), [campaign('a', 1)]);

      const store = new TallyStore(pool.deps());
      store.publish(published({ a: { fingerprint: 'address-1:01', donations: [gift(3, 70)] } }, 9n));
      await store.track([campaign('a', 1)]);
      expect(store.get('a')).toMatchObject({ basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);
    });

    it('never stores published totals as counted, even when it saves in the middle of a count', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.pay(2, 6n);
      pool.filler(10);
      let report: ((dates: Map<string, number>) => void) | null = null;
      const deps = { ...pool.deps(), dates: async (_: string[], found: (dates: Map<string, number>) => void) => void (report = found) };
      const store = new TallyStore(deps);
      await settle(store, [campaign('a', 1)]);

      store.publish(published({ b: { fingerprint: 'address-2:02', donations: [gift(8, 99)] } }, 12n));
      pool.failures = Infinity;
      await settle(store, [campaign('a', 1), campaign('b', 2)]);
      expect(store.get('b')).toMatchObject({ status: 'stale', basis: 'published' });
      report!(new Map());
      const stored = decodeCache(pool.stored.get('tallies')!);
      expect([...stored.campaigns.keys()]).toEqual(['a']);

      pool.failures = 0;
      await store.refresh();
      const counted = decodeCache(pool.stored.get('tallies')!);
      expect(counted.campaigns.get('b')!.donations.map((donation) => donation.credits)).toEqual([6n]);
      expect(store.get('b')).toMatchObject({ status: 'ready', basis: 'counted' });
    });

    it('shows stored or published totals before the decryption module has loaded, and only under the same key', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.pay(2, 6n);
      pool.filler(6);
      await settle(new TallyStore(pool.deps()), [campaign('a', 1)]);

      let loaded!: () => void;
      const module = new Promise<void>((resolve) => (loaded = resolve));
      const store = new TallyStore({ ...pool.deps(), ready: () => module });
      const tracking = store.track([campaign('a', 1), campaign('b', 2)]);
      expect(store.get('a')).toMatchObject({ status: 'pending', basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);
      expect(store.get('b').basis).toBe('none');
      store.publish(published({ a: { fingerprint: 'address-1:01', donations: [gift(1, 70)] }, b: { fingerprint: 'address-2:02', donations: [gift(1, 9)] } }, 8n));
      expect(total(store, 'a')).toBe(5n);
      expect(store.get('b')).toMatchObject({ status: 'pending', basis: 'published' });
      void store.track([campaign('b', 3)]);
      expect(store.get('b')).toEqual({ status: 'pending', basis: 'none', donations: [] });

      loaded();
      await tracking;
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(store.get('b')).toMatchObject({ status: 'ready', basis: 'counted', donations: [] });
    });

    it('reports how far the count has got, against the published size until the pool is seen to reach further', async () => {
      const pool = new Pool();
      pool.filler(14);
      const store = new TallyStore(pool.deps());
      store.publish(published({}, 13n));
      expect(store.progress()).toMatchObject({ counting: false, tried: 0, size: 13, exact: false, publishedAt: 1_700_000_000_000 });
      const seen: [number, number | null][] = [];
      store.subscribe(() => seen.push([store.progress().tried, store.progress().size]));
      await settle(store, [campaign('a', 1)]);
      expect(seen[0]).toEqual([0, 13]);
      expect(seen).toEqual(expect.arrayContaining([[4, 14], [8, 14], [12, 14], [14, 14]]));
      expect(store.progress()).toMatchObject({ counting: false, tried: 14, size: 14, exact: true, failed: false });
    });
  });

  describe('reading ahead', () => {
    it('asks for the next chunks while one is read, and counts them in order however they arrive', async () => {
      const pool = new Pool();
      pool.pay(1, 1n);
      pool.filler(4);
      pool.pay(1, 2n);
      pool.filler(4);
      pool.pay(1, 4n);
      pool.filler(3);
      pool.wait = (position) => (position === 4n ? 20 : 1);
      let answer!: () => void;
      const held = new Promise<void>((resolve) => (answer = resolve));
      const deps = pool.deps();
      const store = new TallyStore({ ...deps, notes: async (position) => {
        const notes = deps.notes(position);
        if (position === 0n) await held;
        return notes;
      } });
      store.publish({ at: 1, tallies: { size: 14n, campaigns: new Map() } });
      const counting = settle(store, [campaign('a', 1)]);
      await vi.waitFor(() => expect(pool.reads).toEqual([0n, 4n, 8n]));
      expect(pool.opened).toEqual([]);
      answer();
      await counting;
      expect(pool.opened).toEqual([0n, 4n, 8n, 12n]);
      expect(store.get('a').donations.map((donation) => donation.position)).toEqual([10n, 5n, 0n]);
      expect(total(store, 'a')).toBe(7n);
    });

    it('reads one chunk at a time while the size of the pool is unknown, then asks for the next as soon as one is full', async () => {
      const pool = new Pool();
      pool.filler(9);
      const asked: number[] = [];
      pool.onOpen = () => void asked.push(pool.reads.length);
      const store = new TallyStore(pool.deps());
      const sizes = new Set<number | null>();
      store.subscribe(() => void (store.progress().exact || sizes.add(store.progress().size)));
      await settle(store, [campaign('a', 1)]);
      expect(pool.reads.slice(0, 3)).toEqual([0n, 4n, 8n]);
      expect(asked.slice(0, 3)).toEqual([2, 3, 3]);
      expect([...sizes]).toEqual([null]);
      expect(store.progress()).toMatchObject({ size: 9, exact: true });
    });

    it('does not skip a chunk that a lagging node answered short, even when the chunk after it was full', async () => {
      const pool = new Pool();
      pool.filler(5);
      pool.pay(2, 8n);
      pool.filler(7);
      const store = new TallyStore(pool.deps());
      await settle(store, [campaign('a', 1)]);

      pool.short.add(4n);
      await settle(store, [campaign('a', 1), campaign('b', 2)]);
      expect(store.get('b')).toMatchObject({ status: 'stale', basis: 'none' });

      pool.short.clear();
      await store.refresh();
      expect(store.get('b')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'b')).toBe(8n);
    });
  });

  describe('a node that is behind', () => {
    const gift = (position: number, credits: number): Donation => ({ position: BigInt(position), credits: BigInt(credits), text: null, commitment: position.toString(16).padStart(64, '0'), at: null });
    const twelve = () => {
      const pool = new Pool();
      pool.filler(9);
      pool.pay(1, 6n);
      pool.filler(2);
      return pool;
    };
    const publishedTo = (store: TallyStore<FakeView>) => {
      store.publish({ at: 1, tallies: { size: 12n, campaigns: new Map([['a', { fingerprint: 'address-1:01', through: 12n, donations: [gift(9, 6)] }]]) } });
      return store;
    };

    it('does not finish a first count when a chunk answers short while a later one holds notes', async () => {
      const pool = twelve();
      pool.short.add(4n);
      const store = new TallyStore(pool.deps());
      publishedTo(store);
      await settle(store, [campaign('a', 1)]);
      expect(pool.reads).toEqual(expect.arrayContaining([0n, 4n, 8n]));
      expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'published' });
      expect(total(store, 'a')).toBe(6n);
      expect(store.progress()).toMatchObject({ exact: false, failed: true });
      const stored = decodeCache(pool.stored.get('tallies')!);
      expect(stored).toMatchObject({ size: 12n });
      expect(stored.campaigns.size).toBe(0);
    });

    it('remembers what a chunk read ahead showed of the pool when the pass before it failed', async () => {
      const pool = twelve();
      pool.short.add(4n);
      await settle(publishedTo(new TallyStore(pool.deps())), [campaign('a', 1)]);
      pool.short.clear();
      pool.lag = 8;
      const later = new TallyStore(pool.deps());
      await settle(later, [campaign('a', 1)]);
      expect(later.get('a')).toMatchObject({ status: 'stale', basis: 'none' });
      expect(later.progress()).toMatchObject({ size: 12, failed: true, behind: true });
      pool.lag = null;
      await later.refresh();
      expect(later.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(later, 'a')).toBe(6n);
    });

    it('stores what a chunk read ahead showed of the pool even when it answers after its pass failed', async () => {
      const pool = twelve();
      pool.short.add(4n);
      pool.wait = (position) => (position === 8n ? 20 : 0);
      await settle(publishedTo(new TallyStore(pool.deps())), [campaign('a', 1)]);
      expect(decodeCache(pool.stored.get('tallies')!).size).toBe(4n);
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(decodeCache(pool.stored.get('tallies')!).size).toBe(12n);
    });

    it('stores what a chunk showed of the pool when it answers between a pass failing and ending', async () => {
      const pool = twelve();
      pool.short.add(4n);
      const deps = pool.deps();
      let answer: (() => void) | null = null;
      const notes = deps.notes;
      const last = await notes(8n);
      deps.notes = (position) => (position === 8n ? new Promise((resolve) => void (answer = () => resolve(last))) : notes(position));
      const setItem = deps.storage!.setItem;
      deps.storage = {
        getItem: deps.storage!.getItem,
        setItem: (key, value) => {
          setItem(key, value);
          answer?.();
          answer = null;
        },
      };
      await publishedTo(new TallyStore(deps)).track([campaign('a', 1)]);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(pool.reads.filter((position) => position === 0n)).toHaveLength(1);
      expect(decodeCache(pool.stored.get('tallies')!).size).toBe(12n);
    });

    it('does not take an empty answer at a chunk boundary as a sign the pool reaches it', async () => {
      const pool = new Pool();
      pool.filler(7);
      const store = new TallyStore(pool.deps());
      store.publish({ at: 1, tallies: { size: 10n, campaigns: new Map() } });
      await settle(store, []);
      await settle(store, []);
      expect(decodeCache(pool.stored.get('tallies') ?? null).size <= 7n).toBe(true);
    });

    it('does not finish a first count below the size of the pool it already knows of', async () => {
      const pool = twelve();
      pool.lag = 4;
      const store = new TallyStore(pool.deps());
      publishedTo(store);
      await settle(store, [campaign('a', 1)]);
      expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'published' });
      expect(store.progress()).toMatchObject({ size: 12, exact: false, failed: true });
    });

    it('does not finish below the size an earlier visit stored', async () => {
      const pool = new Pool();
      pool.filler(9);
      pool.pay(1, 6n);
      await settle(new TallyStore(pool.deps()), [campaign('a', 1)]);
      expect(decodeCache(pool.stored.get('tallies')!)).toMatchObject({ size: 10n });
      pool.lag = 8;
      const store = new TallyStore(pool.deps());
      await settle(store, [campaign('a', 1)]);
      expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
      expect(store.progress()).toMatchObject({ size: 10, counted: 10, failed: true, behind: true });
    });

    it('keeps the published numbers on screen until the node answers in full, then counts', async () => {
      const pool = twelve();
      pool.short.add(4n);
      const store = new TallyStore(pool.deps());
      publishedTo(store);
      const seen: string[] = [];
      store.subscribe(() => seen.push(`${store.get('a').status}:${store.get('a').basis}:${total(store, 'a')}`));
      await settle(store, [campaign('a', 1)]);
      pool.short.clear();
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(store.get('a').donations.map((donation) => donation.position)).toEqual([9n]);
      expect(store.progress()).toMatchObject({ size: 12, exact: true, failed: false });
      const before = seen.slice(0, seen.indexOf('ready:counted:6'));
      expect(before.length).toBeGreaterThan(0);
      expect(before.every((entry) => entry.endsWith(':published:6'))).toBe(true);
    });
  });

  describe('a refresh that fails part of the way', () => {
    it('keeps showing the last completed count, and shows what it found only once a pass completes', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.filler(3);
      const deps = pool.deps();
      let failing = false;
      let report: ((dates: Map<string, number>) => void) | null = null;
      let dated: ((dates: Map<string, number>) => void) | null = null;
      const store = new TallyStore({
        ...deps,
        notes: async (position) => {
          if (!failing || position !== 8n) return deps.notes(position);
          // The chunk before has been read by now; an earlier pass's date lookup reports meanwhile.
          await new Promise((resolve) => setTimeout(resolve, 5));
          dated?.(new Map(store.get('a').donations.map((donation) => [donation.commitment, 1])));
          throw new Error('offline');
        },
        dates: async (_: string[], found: (dates: Map<string, number>) => void) => void (report = found),
      });
      await settle(store, [campaign('a', 1)]);
      expect(total(store, 'a')).toBe(5n);
      dated = report;

      pool.pay(1, 7n);
      pool.filler(4);
      pool.pay(1, 9n);
      pool.filler(2);
      failing = true;
      const shown: bigint[] = [];
      store.subscribe(() => shown.push(total(store, 'a')));
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.every((value) => value === 5n)).toBe(true);
      expect(store.progress()).toMatchObject({ size: 8, counted: 4, exact: false, failed: true, behind: false });
      expect(decodeCache(pool.stored.get('tallies')!).campaigns.get('a')!.donations.map((donation) => donation.credits)).toEqual([5n]);

      failing = false;
      await store.refresh();
      expect(store.get('a').donations.map((donation) => donation.position)).toEqual([9n, 4n, 0n]);
      expect(total(store, 'a')).toBe(21n);
      expect(decodeCache(pool.stored.get('tallies')!).campaigns.get('a')!.donations.map((donation) => donation.credits)).toEqual([9n, 7n, 5n]);
    });
  });

  describe('the size the pool is known to reach', () => {
    const gift = (position: number, credits: number): Donation => ({ position: BigInt(position), credits: BigInt(credits), text: null, commitment: position.toString(16).padStart(64, '0'), at: null });
    /** Holds the read of the chunk at `position` until released, then lets it answer or fail. */
    const holding = (pool: Pool, position: bigint, fail = false) => {
      const deps = pool.deps();
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const notes = async (at: bigint) => {
        if (at === position) {
          await held;
          if (fail) throw new Error('offline');
        }
        return deps.notes(at);
      };
      return { deps: { ...deps, notes }, release: () => release() };
    };
    const positions = (store: TallyStore<FakeView>, id: string) => store.get(id).donations.map((donation) => donation.position);

    it('does not complete a retry that ends below what a failed pass already read', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.filler(3);
      const deps = pool.deps();
      let failing = false;
      const store = new TallyStore({ ...deps, notes: async (position) => {
        if (failing && position === 8n) throw new Error('offline');
        return deps.notes(position);
      } });
      await settle(store, [campaign('a', 1)]);
      pool.filler(2);
      pool.pay(1, 7n);
      pool.filler(2);
      failing = true;
      await store.refresh();
      expect(store.progress().failed).toBe(true);
      const stored = pool.stored.get('tallies');

      failing = false;
      pool.lag = 4;
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
      expect(positions(store, 'a')).toEqual([0n]);
      expect(store.progress()).toMatchObject({ failed: true, behind: true, counted: 4 });
      expect(pool.stored.get('tallies')).toBe(stored);

      pool.lag = null;
      await store.refresh();
      expect(positions(store, 'a')).toEqual([6n, 0n]);
      expect(total(store, 'a')).toBe(12n);
      expect(store.progress()).toMatchObject({ failed: false, counted: 9, size: 9, exact: true });
      expect(decodeCache(pool.stored.get('tallies')!).size).toBe(9n);
    });

    it('counts again when published totals reach further than its own count, and shows them until it gets there', async () => {
      const pool = new Pool();
      pool.filler(4);
      const store = new TallyStore(pool.deps());
      await settle(store, [campaign('a', 1)]);
      pool.filler(5);
      pool.pay(2, 6n);
      pool.filler(2);
      pool.lag = 4;
      store.publish({ at: 1, tallies: { size: 12n, campaigns: new Map([['b', { fingerprint: 'address-2:02', through: 12n, donations: [gift(9, 6)] }]]) } });
      expect(store.get('a')).toMatchObject({ status: 'pending', basis: 'counted' });
      expect(store.progress()).toMatchObject({ size: 12, exact: false, counted: 4 });

      await store.track([campaign('a', 1), campaign('b', 2)]);
      expect(store.get('b')).toMatchObject({ basis: 'published' });
      await store.refresh();
      expect(store.get('b')).toMatchObject({ status: 'stale', basis: 'published' });
      expect(total(store, 'b')).toBe(6n);
      expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
      expect(store.progress()).toMatchObject({ failed: true, counted: null });

      pool.lag = null;
      await store.refresh();
      expect(store.get('b')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(positions(store, 'b')).toEqual([9n]);
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(store.progress()).toMatchObject({ size: 12, exact: true, failed: false, counted: 12 });
    });

    it('reports a chunk that answers short of the known size at once, without waiting for chunks read ahead', async () => {
      const pool = new Pool();
      pool.filler(12);
      pool.short.add(0n);
      const { deps, release } = holding(pool, 8n, true);
      const store = new TallyStore(deps);
      store.publish({ at: 1, tallies: { size: 12n, campaigns: new Map() } });
      await store.track([campaign('a', 1)]);
      await vi.waitFor(() => expect(store.progress()).toMatchObject({ counting: false, failed: true }), { timeout: 300 });
      expect(pool.reads).toEqual([0n, 4n]);
      expect(store.get('a').status).toBe('stale');
      release();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    it('says how far the completed count goes while a refresh reads further', async () => {
      const pool = new Pool();
      pool.filler(4);
      const { deps, release } = holding(pool, 8n);
      const store = new TallyStore(deps);
      await settle(store, [campaign('a', 1)]);
      pool.filler(9);
      const refreshing = store.refresh();
      await vi.waitFor(() => expect(store.progress().tried).toBe(8));
      expect(store.progress()).toMatchObject({ counting: true, counted: 4, size: 8 });
      release();
      await refreshing;
      expect(store.progress()).toMatchObject({ counting: false, counted: 13, size: 13 });
    });

    it('reads the pool once for fundraisers followed while the decryption module loads', async () => {
      const pool = new Pool();
      pool.filler(4);
      let loaded!: () => void;
      const module = new Promise<void>((resolve) => (loaded = resolve));
      const store = new TallyStore({ ...pool.deps(), ready: () => module });
      const tracking = [store.track([campaign('a', 1)]), store.track([campaign('b', 2)])];
      loaded();
      await Promise.all(tracking);
      await vi.waitFor(() => expect([store.get('a').status, store.get('b').status]).toEqual(['ready', 'ready']));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(pool.reads).toEqual([0n, 4n]);
    });
  });

  describe('a decryption module that does not load', () => {
    const failingOnce = (pool: Pool) => {
      let calls = 0;
      return { ...pool.deps(), ready: async () => {
        calls += 1;
        if (calls === 1) throw new Error('download failed');
      }, calls: () => calls };
    };

    it('says the count failed and tries again by itself', async () => {
      vi.useFakeTimers();
      try {
        const pool = new Pool();
        pool.pay(1, 5n);
        const deps = failingOnce(pool);
        const store = new TallyStore({ ...deps, retryMs: 1000 });
        store.publish({ at: 1, tallies: { size: 1n, campaigns: new Map([['a', { fingerprint: 'address-1:01', through: 1n, donations: [] }]]) } });
        await expect(store.track([campaign('a', 1), campaign('b', 2)])).resolves.toBeUndefined();
        await vi.advanceTimersByTimeAsync(0);
        expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'published' });
        expect(store.get('b')).toMatchObject({ status: 'stale', basis: 'none' });
        expect(store.progress()).toMatchObject({ failed: true, counting: false });
        await vi.advanceTimersByTimeAsync(1000);
        expect(deps.calls()).toBe(2);
        expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
        expect(total(store, 'a')).toBe(5n);
        expect(store.get('b')).toMatchObject({ status: 'ready', basis: 'counted', donations: [] });
        expect(store.progress().failed).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it('loads it again and counts when asked to try again', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      const deps = failingOnce(pool);
      const store = new TallyStore(deps);
      await store.track([campaign('a', 1)]);
      expect(store.get('a').status).toBe('stale');
      expect(store.progress().failed).toBe(true);
      await store.refresh();
      expect(deps.calls()).toBe(2);
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);
    });
  });

  describe('what the pool is known to hold, kept and acted on', () => {
    const gift = (position: number, credits: number): Donation => ({ position: BigInt(position), credits: BigInt(credits), text: null, commitment: position.toString(16).padStart(64, '0'), at: null });
    /** Counts `a` (tag 1) to zero at 4, then a refresh opens a payment of 7 at 6 and the read at 8 fails. */
    const failedAtEight = async () => {
      const pool = new Pool();
      pool.filler(4);
      const deps = pool.deps();
      const reading = { failing: false };
      const store = new TallyStore({ ...deps, notes: async (position) => {
        if (reading.failing && position === 8n) throw new Error('offline');
        return deps.notes(position);
      } });
      await settle(store, [campaign('a', 1)]);
      pool.filler(2);
      pool.pay(1, 7n);
      pool.filler(1);
      reading.failing = true;
      await store.refresh();
      return { pool, store, reading };
    };

    it('does not call a count ready once the pool is known to reach beyond it, and counts again when published totals say so', async () => {
      const { pool, store, reading } = await failedAtEight();
      expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'counted', donations: [] });
      expect(store.progress()).toMatchObject({ size: 8, counted: 4, exact: false, failed: true });

      reading.failing = false;
      pool.reads = [];
      store.publish({ at: 1, tallies: { size: 8n, campaigns: new Map([['a', { fingerprint: 'address-1:01', through: 8n, donations: [gift(6, 7)] }]]) } });
      expect(store.get('a')).toMatchObject({ basis: 'counted', donations: [] });
      expect(store.progress().counting).toBe(true);
      await vi.waitFor(() => expect(store.get('a').status).toBe('ready'));
      expect(pool.reads).toContain(4n);
      expect(total(store, 'a')).toBe(7n);
      expect(store.progress()).toMatchObject({ size: 8, counted: 8, exact: true, failed: false });
    });

    it('shows a count as pending while a refresh reads past it', async () => {
      const pool = new Pool();
      pool.filler(4);
      const deps = pool.deps();
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const store = new TallyStore({ ...deps, notes: async (position) => {
        if (position === 8n) await held;
        return deps.notes(position);
      } });
      await settle(store, [campaign('a', 1)]);
      pool.filler(5);
      const refreshing = store.refresh();
      await vi.waitFor(() => expect(store.progress().tried).toBe(8));
      expect(store.get('a')).toMatchObject({ status: 'pending', basis: 'counted' });
      expect(store.progress()).toMatchObject({ counting: true, exact: false });
      release();
      await refreshing;
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
    });

    it('remembers across visits the size a failed pass read', async () => {
      const { pool } = await failedAtEight();
      expect(decodeCache(pool.stored.get('tallies')!)).toMatchObject({ size: 8n });
      expect(decodeCache(pool.stored.get('tallies')!).campaigns.get('a')!.donations).toEqual([]);

      pool.lag = 4;
      const later = new TallyStore(pool.deps());
      await settle(later, [campaign('a', 1)]);
      expect(later.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
      expect(later.progress()).toMatchObject({ size: 8, exact: false, failed: true, behind: true });
    });

    it('stores the size alone when a first visit fails before counting anything', async () => {
      const pool = new Pool();
      pool.filler(8);
      const deps = pool.deps();
      const store = new TallyStore({ ...deps, notes: async (position) => {
        if (position === 4n) throw new Error('offline');
        return deps.notes(position);
      } });
      await settle(store, [campaign('a', 1)]);
      expect(store.get('a').status).toBe('stale');
      const stored = decodeCache(pool.stored.get('tallies')!);
      expect(stored).toMatchObject({ size: 4n });
      expect(stored.campaigns.size).toBe(0);
    });

    it('does not erase stored counts after a pass with no fundraisers to follow, and keeps the size it read', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.filler(8);
      await settle(new TallyStore(pool.deps()), [campaign('a', 1)]);
      const stored = decodeCache(pool.stored.get('tallies')!);

      pool.filler(8);
      const empty = new TallyStore(pool.deps());
      await settle(empty, []);
      expect(decodeCache(pool.stored.get('tallies')!)).toEqual({ ...stored, size: 17n });

      const later = new TallyStore(pool.deps());
      await later.track([campaign('a', 1)]);
      expect(later.get('a')).toMatchObject({ basis: 'counted' });
      expect(total(later, 'a')).toBe(5n);
      const fresh = new Pool();
      fresh.filler(9);
      await settle(new TallyStore(fresh.deps()), []);
      expect(decodeCache(fresh.stored.get('tallies')!)).toMatchObject({ size: 9n });
    });

    it('stores the size a node returned, never the size published totals claim, and takes newer published totals over older ones', async () => {
      const pool = new Pool();
      pool.pay(1, 3n);
      pool.filler(3);
      const store = new TallyStore(pool.deps());
      const wrong = { at: 1, tallies: { size: 12n, campaigns: new Map() } };
      let published = false;
      pool.onOpen = () => {
        if (!published) store.publish(wrong);
        published = true;
      };
      await settle(store, [campaign('a', 1)]);
      expect(store.get('a').status).toBe('stale');
      expect(decodeCache(pool.stored.get('tallies')!)).toMatchObject({ size: 4n });

      const corrected = { at: 2, tallies: { size: 4n, campaigns: new Map() } };
      store.publish(corrected);
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'a')).toBe(3n);

      expect(decodeCache(pool.stored.get('tallies')!)).toMatchObject({ size: 4n });
      const later = new TallyStore(pool.deps());
      later.publish(corrected);
      await settle(later, [campaign('a', 1)]);
      expect(later.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(later.progress()).toMatchObject({ failed: false, behind: false, size: 4, exact: true });
    });

    it('never lets one tab replace a further count another tab stored', async () => {
      const pool = new Pool();
      pool.filler(4);
      const deps = pool.deps();
      const reading = { failing: false };
      const a = new TallyStore(pool.deps());
      const b = new TallyStore({ ...deps, notes: async (position) => {
        if (reading.failing && position === 12n) throw new Error('offline');
        return deps.notes(position);
      } });
      await settle(a, [campaign('a', 1)]);
      await settle(b, [campaign('a', 1)]);
      pool.filler(2);
      pool.pay(1, 7n);
      pool.filler(3);
      pool.pay(1, 11n);
      pool.filler(1);
      await a.refresh();
      expect(total(a, 'a')).toBe(18n);
      const stored = pool.stored.get('tallies');
      expect(decodeCache(stored!)).toMatchObject({ size: 12n });

      reading.failing = true;
      pool.reads = [];
      await b.refresh();
      expect(pool.reads).toEqual([]);
      expect(b.progress().failed).toBe(true);
      expect(b.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
      expect(total(b, 'a')).toBe(18n);
      expect(pool.stored.get('tallies')).toBe(stored);

      reading.failing = false;
      pool.lag = 8;
      pool.reads = [];
      await b.refresh();
      expect(pool.reads).toEqual([12n]);
      expect(b.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(b, 'a')).toBe(18n);
      expect(pool.stored.get('tallies')).toBe(stored);

      const reload = new TallyStore(pool.deps());
      await settle(reload, [campaign('a', 1)]);
      expect(total(reload, 'a')).toBe(18n);
      expect(pool.stored.get('tallies')).toBe(stored);
    });

    it('keeps the size a pass with no fundraisers read, so a later visit does not finish short of it', async () => {
      const pool = new Pool();
      pool.filler(4);
      await settle(new TallyStore(pool.deps()), [campaign('a', 1)]);
      pool.filler(2);
      pool.pay(1, 7n);
      pool.filler(1);
      await settle(new TallyStore(pool.deps()), []);
      expect(decodeCache(pool.stored.get('tallies')!)).toMatchObject({ size: 8n });

      pool.lag = 4;
      const later = new TallyStore(pool.deps());
      await settle(later, [campaign('a', 1)]);
      expect(later.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
      expect(later.progress()).toMatchObject({ failed: true, behind: true, size: 8 });
    });

    it('shows a followed fundraiser its own count again when a preview for another key is taken back', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.pay(2, 9n);
      pool.filler(2);
      await settle(new TallyStore(pool.deps()), [campaign('a', 2)]);
      const store = new TallyStore(pool.deps());
      await settle(store, [campaign('a', 1)]);
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);

      pool.failures = Infinity;
      const tracking = [store.track([campaign('a', 2)]), store.track([campaign('a', 1)])];
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);
      await Promise.all(tracking);
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);
    });

    it('says the pool answered short rather than that it could not be reached', async () => {
      const pool = new Pool();
      pool.filler(8);
      const store = new TallyStore(pool.deps());
      store.publish({ at: 1, tallies: { size: 8n, campaigns: new Map() } });
      pool.failures = 1;
      await store.track([campaign('a', 1)]);
      await vi.waitFor(() => expect(store.progress()).toMatchObject({ counting: false, failed: true, behind: false }));
      pool.lag = 4;
      await store.refresh();
      expect(store.progress()).toMatchObject({ failed: true, behind: true });
      pool.lag = null;
      await store.refresh();
      expect(store.progress()).toMatchObject({ failed: false, behind: false });
    });

    it('stops showing the old count at once when a fundraiser changes its address or key', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.pay(2, 9n);
      pool.filler(6);
      let loaded: (() => void) | null = null;
      const store = new TallyStore({ ...pool.deps(), ready: () => (loaded ? new Promise<void>((resolve) => (loaded = resolve)) : Promise.resolve()) });
      await settle(store, [campaign('a', 1), campaign('b', 1)]);
      store.publish({ at: 1, tallies: { size: 8n, campaigns: new Map([['b', { fingerprint: 'address-2:02', through: 8n, donations: [gift(1, 9)] }]]) } });
      expect(total(store, 'a')).toBe(5n);

      loaded = () => undefined;
      const tracking = store.track([campaign('a', 2), campaign('b', 2)]);
      expect(store.get('a')).toEqual({ status: 'pending', basis: 'none', donations: [] });
      expect(store.get('b')).toMatchObject({ status: 'pending', basis: 'published' });
      expect(total(store, 'b')).toBe(9n);
      (loaded as () => void)();
      await tracking;
      await store.refresh();
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'a')).toBe(9n);
    });
  });

  describe('one store shared by tabs and visits', () => {
    const DATE = 1_800_000_000_000;

    it('takes up a further count another tab stored when its own node is behind, and never calls the older one ready', async () => {
      vi.useFakeTimers();
      vi.stubGlobal('document', { visibilityState: 'visible' });
      try {
        const pool = new Pool();
        pool.pay(1, 5n);
        pool.filler(4);
        const deps = pool.deps();
        const lagging = { on: false };
        const notes = async (position: bigint) => (await deps.notes(position)).slice(0, lagging.on ? Math.max(0, 4 - Number(position)) : CHUNK);
        const a = new TallyStore({ ...deps, notes, refreshMs: 30_000, retryMs: 3_000 });
        await settle(a, [campaign('a', 1)]);
        expect(a.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
        expect(total(a, 'a')).toBe(5n);

        pool.pay(1, 7n);
        pool.filler(1);
        const b = new TallyStore(pool.deps());
        await settle(b, [campaign('a', 1)]);
        expect(total(b, 'a')).toBe(12n);

        lagging.on = true;
        const shown: string[] = [];
        a.subscribe(() => shown.push(`${a.get('a').status}:${total(a, 'a')}`));
        await vi.advanceTimersByTimeAsync(30_000);
        expect(a.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
        expect(total(a, 'a')).toBe(12n);
        await vi.advanceTimersByTimeAsync(61_000);
        expect(shown.length).toBeGreaterThan(4);
        expect(shown[0]).toBe('ready:12');
        expect(shown).not.toContain('ready:5');
        expect(a.get('a')).toMatchObject({ status: 'stale', basis: 'counted' });
        expect(total(a, 'a')).toBe(12n);
        expect(a.progress()).toMatchObject({ failed: true, behind: true, size: 7 });
        expect(decodeCache(pool.stored.get('tallies')!).campaigns.get('a')).toMatchObject({ through: 7n });
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
      }
    });

    it('keeps the further count another tab stored when a date lookup reports, with the date merged in', async () => {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.filler(4);
      let report: ((dates: Map<string, number>) => void) | null = null;
      const a = new TallyStore({ ...pool.deps(), dates: async (_: string[], found: (dates: Map<string, number>) => void) => void (report = found) });
      await settle(a, [campaign('a', 1)]);
      const [first] = a.get('a').donations;

      pool.filler(1);
      pool.pay(1, 7n);
      await settle(new TallyStore(pool.deps()), [campaign('a', 1)]);
      report!(new Map([[first!.commitment, DATE]]));

      const stored = decodeCache(pool.stored.get('tallies')!).campaigns.get('a')!;
      expect(stored.donations.map((donation) => [donation.position, donation.credits, donation.at])).toEqual([[6n, 7n, null], [0n, 5n, DATE]]);
      expect(stored.through).toBe(7n);
      expect(total(a, 'a')).toBe(12n);
      expect(a.get('a').donations.find((donation) => donation.position === 0n)?.at).toBe(DATE);
    });

    it('keeps the size a short chunk showed when a pass fails on it', async () => {
      const pool = new Pool();
      pool.filler(5);
      pool.pay(1, 3n);
      const store = new TallyStore(pool.deps());
      store.publish({ at: 1, tallies: { size: 8n, campaigns: new Map() } });
      await settle(store, [campaign('a', 1)]);
      expect(store.get('a').status).toBe('stale');
      expect(decodeCache(pool.stored.get('tallies')!).size).toBe(6n);
      expect(decodeCache(pool.stored.get('tallies')!).campaigns.size).toBe(0);

      pool.lag = 4;
      const later = new TallyStore(pool.deps());
      await settle(later, [campaign('a', 1)]);
      expect(later.get('a').status).toBe('stale');
      expect(later.progress()).toMatchObject({ size: 6, failed: true, behind: true });
    });

    it('keeps the stored count of a fundraiser this page does not follow, and resumes each fundraiser from its own end', async () => {
      const pool = new Pool();
      pool.pay(1, 1n);
      pool.pay(2, 2n);
      pool.filler(2);
      await settle(new TallyStore(pool.deps()), [campaign('a', 1), campaign('b', 2)]);
      pool.filler(2);
      pool.pay(2, 20n);
      pool.pay(1, 10n);
      pool.filler(1);

      await settle(new TallyStore(pool.deps()), [campaign('a', 1)]);
      const stored = decodeCache(pool.stored.get('tallies')!);
      expect(stored.campaigns.get('b')).toMatchObject({ fingerprint: 'address-2:02', donations: [{ position: 1n, credits: 2n }] });
      expect(stored.campaigns.get('b')!.through).toBe(4n);
      expect(stored.size).toBe(9n);
      expect(stored.campaigns.get('a')).toMatchObject({ through: 9n });

      pool.reads = [];
      const both = new TallyStore(pool.deps());
      await settle(both, [campaign('a', 1), campaign('b', 2)]);
      expect(pool.reads).not.toContain(0n);
      expect(both.get('a').donations.map((donation) => donation.position)).toEqual([7n, 0n]);
      expect(both.get('b').donations.map((donation) => donation.position)).toEqual([6n, 1n]);
      expect([total(both, 'a'), total(both, 'b')]).toEqual([11n, 22n]);
      const after = decodeCache(pool.stored.get('tallies')!);
      expect([after.campaigns.get('a')!.through, after.campaigns.get('b')!.through]).toEqual([9n, 9n]);
    });

    it('reads nothing stored in the earlier format, under its key or under this one', async () => {
      expect(TALLIES_KEY).toMatch(/:tallies:v3$/);
      const pool = new Pool();
      pool.pay(1, 5n);
      const earlier = JSON.stringify({ next: '0', size: '4', campaigns: { a: { fingerprint: 'address-1:01', donations: [{ position: '0', credits: '90', text: null, commitment: '0'.repeat(64), at: null }] } } });
      pool.stored.set(TALLIES_KEY.replace(/v3$/, 'v2'), earlier);
      let loaded!: () => void;
      const module = new Promise<void>((resolve) => (loaded = resolve));
      const store = new TallyStore({ ...pool.deps(), cacheKey: TALLIES_KEY, ready: () => module });
      void store.track([campaign('a', 1)]);
      expect(store.get('a')).toEqual({ status: 'pending', basis: 'none', donations: [] });
      pool.stored.set(TALLIES_KEY, earlier);
      void store.track([campaign('a', 1)]);
      expect(store.get('a')).toEqual({ status: 'pending', basis: 'none', donations: [] });
      loaded();
    });
  });

  it('tries again soon after a failed count, waiting longer each time', async () => {
    vi.useFakeTimers();
    try {
      const pool = new Pool();
      pool.pay(1, 5n);
      pool.failures = 2;
      const store = new TallyStore({ ...pool.deps(), retryMs: 1000 });
      await store.track([campaign('a', 1)]);
      await vi.advanceTimersByTimeAsync(0);
      expect(store.get('a').status).toBe('stale');
      expect(store.progress().failed).toBe(true);
      await vi.advanceTimersByTimeAsync(999);
      expect(pool.reads).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(pool.reads).toHaveLength(2);
      expect(store.get('a').status).toBe('stale');
      await vi.advanceTimersByTimeAsync(1999);
      expect(pool.reads).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(store.get('a')).toMatchObject({ status: 'ready', basis: 'counted' });
      expect(total(store, 'a')).toBe(5n);
      expect(store.progress().failed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
