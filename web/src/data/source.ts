import type { Found } from '@/lib/scan';
import type { Campaign, CampaignDraft, Donation, Organizer, Report, ReportReason, ReviewChecks } from './types';

/** A key that may sign documents on the contract for one identity. */
export interface Signer {
  identityId: string;
  keyId: number;
  /** 32-byte secp256k1 secret. */
  privateKey: Uint8Array;
}

/** One encrypted note of the shielded pool, as the chain serves it. */
export interface PoolNote {
  cmx: Uint8Array;
  nullifier: Uint8Array;
  encryptedNote: Uint8Array;
}

export interface CampaignList {
  campaigns: Campaign[];
  /** Whether a curator's approvals decide what is listed. */
  curated: boolean;
  /** Approved fundraisers left out because reading them failed. */
  unread?: number;
}

/** Where fundraisers are read from and written to: Dash Platform, or sample data. */
export interface DataSource {
  /** The fundraisers to show, plus `linkedId` when it is not among them. */
  listCampaigns(linkedId?: string): Promise<CampaignList>;
  /** Every fundraiser `ownerId` created, reviewed or not. */
  listOwnCampaigns(ownerId: string): Promise<Campaign[]>;
  /** The newest fundraisers whether reviewed or not: what a curator works through. */
  listAllCampaigns(): Promise<Campaign[]>;
  listReports(): Promise<Report[]>;
  organizer(identityId: string): Promise<Organizer>;
  /** The bytes of a cover image, or null when its pieces are missing or not a picture. */
  cover(ownerId: string, group: string, chunks: number): Promise<Uint8Array | null>;
  /** Up to one chunk of pool notes from `position`, which must be a multiple of `noteChunk`. */
  notes(position: bigint): Promise<PoolNote[]>;
  readonly noteChunk: number;
  sampleDonations?(): Map<string, Donation[]>;
  /** Sample-data build only: the sample donations as a pool that the real tally store counts, for browser tests. */
  rehearsal?: Rehearsal;

  createCampaign(signer: Signer, draft: CampaignDraft): Promise<string>;
  updateCampaign(signer: Signer, campaign: Campaign, draft: CampaignDraft): Promise<void>;
  /** Stores a cover's pieces and returns its group id. `onProgress` gets pieces stored so far. */
  uploadCover(signer: Signer, bytes: Uint8Array, onProgress: (done: number, total: number) => void): Promise<{ group: string; chunks: number }>;
  approve(signer: Signer, campaign: Campaign, checks: ReviewChecks): Promise<void>;
  revokeApproval(signer: Signer, campaign: Campaign): Promise<void>;
  report(signer: Signer, campaignId: string, reason: ReportReason, details: string): Promise<void>;
}

export interface Rehearsal {
  open(ids: string[], notes: PoolNote[]): Found[];
  dates(commitments: string[], found: (dates: Map<string, number>) => void): Promise<void>;
  /** A `snapshot.json` with published totals, or null for a first visit with nothing published. */
  snapshot(): string | null;
}

export class NotConfiguredError extends Error {
  constructor() {
    super('This site is not set up for this network yet.');
  }
}
