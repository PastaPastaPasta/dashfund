import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CampaignCard, CampaignCardSkeleton } from '@/components/CampaignCard';
import { CountNote } from '@/components/CountNote';
import { Icon } from '@/components/Icon';
import { useCampaigns } from '@/data/hooks';
import { tallyOf, useTallies } from '@/data/tallies';
import { CATEGORIES, CATEGORY_LABEL, type Category } from '@/data/types';
import { raised } from '@/lib/tally';

const KINDS = [
  { value: '', label: 'All' },
  { value: 'project', label: 'Projects' },
  { value: 'cause', label: 'Causes' },
];
const SORTS = [
  { value: 'new', label: 'Newest' },
  { value: 'raised', label: 'Most raised' },
  { value: 'donations', label: 'Most donations' },
];

export function Explore() {
  const [params, setParams] = useSearchParams();
  const query = useCampaigns();
  const tallies = useTallies();
  const kind = params.get('kind') ?? '';
  const category = (CATEGORIES as readonly string[]).includes(params.get('category') ?? '') ? (params.get('category') as Category) : '';
  const sort = params.get('sort') ?? 'new';
  const verifiedOnly = params.get('verified') === '1';
  const search = params.get('q') ?? '';

  const set = (name: string, value: string) => {
    // Read from the address bar, not this render: two changes in a row must both stick.
    const next = new URLSearchParams(location.search);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };

  const all = useMemo(() => (query.data?.campaigns ?? []).filter((campaign) => campaign.reviewed !== false && !campaign.duplicate && !campaign.closed), [query.data]);
  const listedTallies = useMemo(() => all.map((campaign) => tallyOf(tallies, campaign)), [all, tallies]);

  const listed = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = all.filter((campaign) => {
      if (kind && campaign.kind !== kind) return false;
      if (category && campaign.category !== category) return false;
      if (verifiedOnly && tallyOf(tallies, campaign).status === 'unverified') return false;
      const text = `${campaign.title} ${campaign.summary} ${campaign.story} ${campaign.location ?? ''} ${CATEGORY_LABEL[campaign.category]}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    const total = (id: string) => raised(tallies.get(id)?.donations ?? []);
    const count = (id: string) => tallies.get(id)?.donations.length ?? 0;
    return filtered.sort((a, b) => {
      if (sort === 'raised') return total(b.id) > total(a.id) ? 1 : total(b.id) < total(a.id) ? -1 : 0;
      if (sort === 'donations') return count(b.id) - count(a.id);
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });
  }, [all, kind, category, sort, verifiedOnly, search, tallies]);

  const used = useMemo(() => new Set((query.data?.campaigns ?? []).map((campaign) => campaign.category)), [query.data]);

  return (
    <div className="container page">
      <header className="page-head">
        <h1>Explore fundraisers</h1>
        <p className="muted">Every fundraiser here was read by a reviewer before it was listed.</p>
      </header>

      <div className="filters">
        <label className="filter-search">
          <span className="sr-only">Search fundraisers</span>
          <Icon name="search" size={18} />
          <input className="input" type="search" placeholder="Search by name, place or cause" value={search} onChange={(event) => set('q', event.target.value)} />
        </label>
        <div className="segmented" role="group" aria-label="Kind">
          {KINDS.map((option) => (
            <button key={option.value} type="button" aria-pressed={kind === option.value} onClick={() => set('kind', option.value)}>{option.label}</button>
          ))}
        </div>
        <label className="filter-select">
          <span className="sr-only">Category</span>
          <select className="select" value={category} onChange={(event) => set('category', event.target.value)}>
            <option value="">All categories</option>
            {CATEGORIES.filter((option) => used.has(option) || option === category).map((option) => (
              <option key={option} value={option}>{CATEGORY_LABEL[option]}</option>
            ))}
          </select>
        </label>
        <label className="filter-select">
          <span className="sr-only">Sort by</span>
          <select className="select" value={sort} onChange={(event) => set('sort', event.target.value === 'new' ? '' : event.target.value)}>
            {SORTS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={verifiedOnly} onChange={(event) => set('verified', event.target.checked ? '1' : '')} />
          <span>With a public viewing key</span>
        </label>
      </div>

      {query.isError && !query.data ? null : (
        <CountNote tallies={listedTallies} list={query} one={false} counted="Counted in your browser from the fundraisers’ public viewing keys. Anyone can count them again." compact />
      )}

      {query.isError && !query.data ? (
        <div className="empty">
          <h3>Could not reach Dash Platform</h3>
          <p>Fundraisers are read straight from the network, and it did not answer.</p>
          <button type="button" className="btn" onClick={() => void query.refetch()}>Try again</button>
        </div>
      ) : query.isPending ? (
        <div className="grid-cards">{[0, 1, 2, 3, 4, 5].map((index) => <CampaignCardSkeleton key={index} />)}</div>
      ) : listed.length === 0 ? (
        <div className="empty">
          <h3>Nothing matches those filters</h3>
          <p>Try a wider search, or start the fundraiser you were looking for.</p>
          <Link className="btn" to="/explore">Clear filters</Link>
        </div>
      ) : (
        <div className="grid-cards">{listed.map((campaign) => <CampaignCard key={campaign.id} campaign={campaign} />)}</div>
      )}
    </div>
  );
}
