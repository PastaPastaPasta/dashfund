import { useId } from 'react';
import { useCover } from '@/data/hooks';
import type { Campaign, Category } from '@/data/types';

const PALETTES: Record<Category, [string, string, string, string]> = {
  community: ['#0b63ce', '#3fb0ff', '#ffd27a', '#0a2a5c'],
  'open-source': ['#10243f', '#2d7df0', '#7fe0c3', '#081527'],
  education: ['#5236c7', '#8fa6ff', '#ffc9a8', '#24135f'],
  infrastructure: ['#0d3b4f', '#23a6c4', '#c7f36b', '#06202c'],
  events: ['#b4326b', '#ff8fb0', '#ffe08a', '#4d0f2b'],
  medical: ['#0b7150', '#5fd6a8', '#ffffff', '#053425'],
  emergency: ['#b5461a', '#ff9a57', '#ffe7b8', '#4f1a05'],
  animals: ['#8a5a00', '#f2b84b', '#fff0c9', '#3b2600'],
  environment: ['#2f6b1e', '#86cf5f', '#f4f7b5', '#12300a'],
  other: ['#33465f', '#8ea3c0', '#e6edf7', '#131e2e'],
};

function seeded(text: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < text.length; index++) state = Math.imul(state ^ text.charCodeAt(index), 16777619);
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 10_000) / 10_000;
  };
}

/** Artwork drawn from the fundraiser's id, for fundraisers without a picture. The same id always gives the same art. */
export function GeneratedCover({ seed, category }: { seed: string; category: Category }) {
  const uid = useId();
  const next = seeded(`${seed}:${category}`);
  const [base, light, accent, deep] = PALETTES[category];
  const blobs = [light, accent, deep, light, base].map((color, index) => ({
    color,
    cx: 120 + next() * 960,
    cy: 60 + next() * 555,
    r: 170 + next() * 230,
    opacity: index === 1 ? 0.55 : 0.5 + next() * 0.35,
  }));
  const arcs = Array.from({ length: 4 }, (_, index) => 130 + index * 62);
  const [ax, ay] = [760 + next() * 300, 120 + next() * 380];
  return (
    <svg viewBox="0 0 1200 675" preserveAspectRatio="xMidYMid slice" role="img" aria-label="">
      <defs>
        <linearGradient id={`${uid}-g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={base} />
          <stop offset="1" stopColor={deep} />
        </linearGradient>
        <filter id={`${uid}-b`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="70" />
        </filter>
      </defs>
      <rect width="1200" height="675" fill={`url(#${uid}-g)`} />
      <g filter={`url(#${uid}-b)`}>
        {blobs.map((blob, index) => (
          <circle key={index} cx={blob.cx} cy={blob.cy} r={blob.r} fill={blob.color} opacity={blob.opacity} />
        ))}
      </g>
      <g fill="none" stroke="#ffffff" strokeWidth="2" opacity="0.2">
        {arcs.map((radius) => (
          <circle key={radius} cx={ax} cy={ay} r={radius} />
        ))}
      </g>
      <circle cx={ax} cy={ay} r="14" fill="#ffffff" opacity="0.85" />
    </svg>
  );
}

/** A fundraiser's picture at 16:9: its own, or generated art while that loads or when it has none. */
export function Cover({ campaign, eager = false }: { campaign: Pick<Campaign, 'id' | 'ownerId' | 'cover' | 'category' | 'title' | 'reviewed' | 'review'>; eager?: boolean }) {
  const { url } = useCover(campaign);
  return (
    <div className="cover">
      <GeneratedCover seed={campaign.id} category={campaign.category} />
      {url ? <img src={url} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" /> : null}
    </div>
  );
}
