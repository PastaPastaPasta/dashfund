export type CampaignKind = 'project' | 'cause';

export const CATEGORIES = [
  'community',
  'open-source',
  'education',
  'infrastructure',
  'events',
  'medical',
  'emergency',
  'animals',
  'environment',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  community: 'Community',
  'open-source': 'Open source',
  education: 'Education',
  infrastructure: 'Infrastructure',
  events: 'Events',
  medical: 'Medical',
  emergency: 'Emergency',
  animals: 'Animals',
  environment: 'Environment',
  other: 'Other',
};

export interface SpendingLine {
  label: string;
  credits: bigint;
}

export interface Campaign {
  id: string;
  idHex: string;
  ownerId: string;
  revision: number;
  title: string;
  summary: string;
  story: string;
  kind: CampaignKind;
  category: Category;
  location: string | null;
  /** The shielded address as text. */
  address: string;
  addressHex: string;
  viewingKey: Uint8Array | null;
  goal: bigint | null;
  link: string | null;
  spending: SpendingLine[];
  /** Hex id of the cover image's chunks, with how many there are. */
  cover: { group: string; chunks: number } | null;
  closed: boolean;
  createdAt: number | null;
  updatedAt: number | null;
  /** True or false once a curator is configured; null when every fundraiser is listed. */
  reviewed: boolean | null;
  review: Review | null;
  /** Another fundraiser holds this address, so this one shows no total. */
  duplicate: boolean;
}

export interface Review {
  ownershipChecked: boolean;
  identityChecked: boolean;
  evidenceChecked: boolean;
  reviewedAt: number | null;
  /** The approval no longer matches the fundraiser as it is now. */
  stale: boolean;
  /** SHA-256 (hex) of the cover picture the reviewer saw. Another picture is not shown as reviewed. */
  coverDigest: string | null;
}

export interface Donation {
  /** Position of the note in the shielded pool: the order donations arrived in. */
  position: bigint;
  credits: bigint;
  text: string | null;
  /** Hex of the note commitment, used to find when the donation was made. */
  commitment: string;
  /** Milliseconds, when a public explorer could date it. */
  at: number | null;
}

/** `pending` while a count is under way, `stale` when the last one failed. */
export type TallyStatus = 'pending' | 'ready' | 'stale' | 'unverified';

/**
 * Where the donations on show come from: counted in this browser (now or on an earlier visit),
 * the totals the site published when it was built, not yet counted here, or nowhere yet. With
 * `none` the list is empty because nothing is known, not because nobody gave.
 */
export type TallyBasis = 'counted' | 'published' | 'none';

export interface Tally {
  status: TallyStatus;
  basis: TallyBasis;
  donations: Donation[];
}

export interface Organizer {
  identityId: string;
  /** DPNS name without the `.dash` suffix, when the identity has one. */
  name: string | null;
}

export interface CampaignDraft {
  title: string;
  summary: string;
  story: string;
  kind: CampaignKind;
  category: Category;
  location: string;
  address: string;
  viewingKey: Uint8Array | null;
  goal: bigint | null;
  link: string;
  spending: SpendingLine[];
  cover: { group: string; chunks: number } | null;
  closed: boolean;
}

export interface ReviewChecks {
  ownershipChecked: boolean;
  identityChecked: boolean;
  evidenceChecked: boolean;
}

export interface Report {
  id: string;
  campaignId: string;
  reporterId: string;
  reason: ReportReason;
  details: string;
  createdAt: number | null;
}

export const REPORT_REASONS = ['scam', 'impersonation', 'illegal', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  scam: 'It looks like a scam',
  impersonation: 'It pretends to be someone else',
  illegal: 'It breaks the rules or the law',
  other: 'Something else',
};
