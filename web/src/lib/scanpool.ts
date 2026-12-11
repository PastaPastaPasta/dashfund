import type { Found, ScanNote, ScanReply, ScanRequest, ScanView } from './scan';

const MAX_WORKERS = 6;
/** Some browsers report fewer cores than they have, on purpose: never fewer workers than this. */
const MIN_WORKERS = 3;
/** Below this many note-and-key pairs, starting workers costs more than it saves. */
const SMALL_JOB = 512;

let team: Worker[] | null = null;
let job = 0;
const waiting = new Map<number, { resolve(found: Found[]): void; reject(error: Error): void }>();

function dismiss(): void {
  for (const worker of team ?? []) worker.terminate();
  team = [];
  for (const pending of waiting.values()) pending.reject(new Error('the workers stopped'));
  waiting.clear();
}

function workers(): Worker[] {
  if (team) return team;
  team = [];
  if (typeof Worker === 'undefined') return team;
  const count = Math.max(MIN_WORKERS, Math.min(MAX_WORKERS, (navigator.hardwareConcurrency ?? 2) - 1));
  try {
    for (let index = 0; index < count; index += 1) {
      const worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<ScanReply>) => {
        const pending = waiting.get(data.job);
        if (!pending) return;
        waiting.delete(data.job);
        if ('error' in data) pending.reject(new Error(data.error));
        else pending.resolve(data.found);
      };
      worker.onerror = dismiss;
      worker.onmessageerror = dismiss;
      team.push(worker);
    }
  } catch {
    dismiss();
  }
  return team;
}

function ask(worker: Worker, views: ScanView[], notes: ScanNote[], base: number): Promise<Found[]> {
  return new Promise((resolve, reject) => {
    job += 1;
    waiting.set(job, { resolve, reject });
    worker.postMessage({ job, views, notes, base } satisfies ScanRequest);
  });
}

/**
 * Tries `notes` against `views` on every spare core, so that counting donations neither takes
 * long nor freezes the page. Falls back to `inline`, on this thread, where workers cannot run.
 */
export async function openNotes(views: ScanView[], notes: ScanNote[], inline: () => Found[]): Promise<Found[]> {
  if (views.length === 0 || notes.length === 0) return [];
  const crew = views.length * notes.length < SMALL_JOB ? [] : workers();
  if (crew.length === 0) return inline();
  const share = Math.ceil(notes.length / crew.length);
  try {
    const parts = await Promise.all(crew.map((worker, index) => ask(worker, views, notes.slice(index * share, (index + 1) * share), index * share)));
    return parts.flat().sort((a, b) => a.offset - b.offset);
  } catch {
    dismiss();
    return inline();
  }
}
