import { sha256 } from '@noble/hashes/sha2.js';
import { toHex } from '@/lib/bytes';
import type { Campaign } from './types';

type Content = Pick<Campaign, 'id' | 'ownerId' | 'title' | 'summary' | 'story' | 'kind' | 'category' | 'location' | 'address' | 'viewingKey' | 'goal' | 'link' | 'spending' | 'cover' | 'closed'>;

/**
 * A fingerprint of everything a reader sees of a fundraiser. A reviewer's approval names it,
 * so an approval applies to exactly the content that was read, however that content came to
 * be on the chain.
 */
export function campaignDigest(campaign: Content): string {
  const content = [
    'dashfund-campaign-v1',
    campaign.id,
    campaign.ownerId,
    campaign.title,
    campaign.summary,
    campaign.story,
    campaign.kind,
    campaign.category,
    campaign.location,
    campaign.address,
    campaign.viewingKey ? toHex(campaign.viewingKey) : null,
    campaign.goal == null ? null : campaign.goal.toString(),
    campaign.link,
    campaign.spending.map((line) => [line.label, line.credits.toString()]),
    campaign.cover ? [campaign.cover.group, campaign.cover.chunks] : null,
    campaign.closed,
  ];
  return toHex(sha256(new TextEncoder().encode(JSON.stringify(content))));
}

export function bytesDigest(bytes: Uint8Array): string {
  return toHex(sha256(bytes));
}
