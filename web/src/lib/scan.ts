import { toHex } from './bytes';
import type { CampaignView } from './viewer';

export interface ScanNote {
  cmx: Uint8Array;
  nullifier: Uint8Array;
  encryptedNote: Uint8Array;
}

/** A fundraiser's address and viewing key, as a worker needs them to open notes. */
export interface ScanView {
  id: string;
  fingerprint: string;
  key: Uint8Array;
  address: string;
}

export interface Found {
  id: string;
  /** Index of the note among the notes that were tried. */
  offset: number;
  credits: bigint;
  text: string | null;
  commitment: string;
}

export interface ScanRequest {
  job: number;
  views: ScanView[];
  notes: ScanNote[];
  base: number;
}

export type ScanReply = { job: number; found: Found[] } | { job: number; error: string };

/** Tries every note against every view. `base` is added to each offset. */
export function openWith(views: Map<string, CampaignView>, notes: ScanNote[], base: number): Found[] {
  const found: Found[] = [];
  notes.forEach((note, offset) => {
    for (const [id, view] of views) {
      const donation = view.open(note.cmx, note.nullifier, note.encryptedNote);
      if (!donation) continue;
      found.push({ id, offset: base + offset, credits: donation.credits, text: donation.text ?? null, commitment: toHex(note.cmx) });
      donation.free();
    }
  });
  return found;
}
