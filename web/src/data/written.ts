const SETTLE_MS = 120_000;

/**
 * What this browser just wrote, kept for a short while. A read can be answered by a node that
 * has not applied the newest block yet; without this, that read would undo the change on screen.
 */
export class Written<T> {
  private readonly entries = new Map<string, { value: T; at: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  set(key: string, value: T): void {
    this.entries.set(key, { value, at: this.now() });
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.now() - entry.at > SETTLE_MS) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  /** Call once a read shows the write, so later reads are trusted again. */
  settle(key: string): void {
    this.entries.delete(key);
  }

  live(): [string, T][] {
    return [...this.entries.keys()].flatMap((key) => {
      const value = this.get(key);
      return value === undefined ? [] : [[key, value] as [string, T]];
    });
  }
}

interface Revised {
  id: string;
  revision: number;
}

/** `read` with every written item that is newer than what was read, or missing from it and `wanted`. */
export function withWritten<T extends Revised>(read: T[], written: Written<T>, wanted: (item: T) => boolean): T[] {
  const seen = new Set<string>();
  const merged = read.map((item) => {
    seen.add(item.id);
    const mine = written.get(item.id);
    if (!mine) return item;
    if (item.revision >= mine.revision) {
      written.settle(item.id);
      return item;
    }
    return { ...mine };
  });
  const added = written.live().filter(([id, item]) => !seen.has(id) && wanted(item)).map(([, item]) => ({ ...item }));
  return [...added, ...merged];
}

export type ApprovalWrite<A> = { approval: A } | { removed: string };

/** Applies written approvals and removals to `read`, a map from fundraiser id to approval. */
export function withWrittenApprovals<A extends { documentId: string }>(read: Map<string, A>, written: Written<ApprovalWrite<A>>, owner: string): Map<string, A> {
  for (const [key, write] of written.live()) {
    const [writer, campaign] = key.split(':') as [string, string];
    if (writer !== owner) continue;
    const found = read.get(campaign);
    if ('removed' in write) {
      if (found?.documentId === write.removed) read.delete(campaign);
      else written.settle(key);
    } else if (found?.documentId === write.approval.documentId) written.settle(key);
    else read.set(campaign, write.approval);
  }
  return read;
}
