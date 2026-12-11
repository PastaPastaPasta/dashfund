import { describe, expect, it } from 'vitest';
import type { Found, ScanNote } from '@/lib/scan';
import { raised } from '@/lib/tally';
import { TallyStore, type TallyDeps, type Tracked, type View } from './tallystore';
import type { Campaign } from './types';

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
        const end = Math.min(this.lag ?? this.notes.length, this.notes.length);
        return this.notes.slice(Number(position), Math.min(end, Number(position) + CHUNK)).map(({ to, amount }): ScanNote => ({ cmx: Uint8Array.of(to), nullifier: Uint8Array.of(Number(amount)), encryptedNote: new Uint8Array() }));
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
    expect(store.get('a').status).toBe('ready');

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
    for (const id of ['none', 'copy', 'bad']) expect(store.get(id)).toEqual({ status: 'unverified', donations: [] });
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
    expect(store.get('a')).toEqual({ status: 'unverified', donations: [] });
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
});
