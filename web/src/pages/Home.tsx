import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { CampaignCard, CampaignCardSkeleton } from '@/components/CampaignCard';
import { CountNote } from '@/components/CountNote';
import { Cover } from '@/components/Cover';
import { Figure } from '@/components/Figure';
import { Icon } from '@/components/Icon';
import { Anonymous } from '@/components/Anonymous';
import { Faq, Journey, KeyExplainer } from '@/components/Sections';
import { APP_NAME } from '@/config';
import { useCampaigns } from '@/data/hooks';
import { tallyOf, useTallies } from '@/data/tallies';
import type { Campaign, Donation, Tally } from '@/data/types';
import { formatDash, formatDashShort, percentOf, timeAgo } from '@/lib/format';
import { raised } from '@/lib/tally';

interface Recent {
  campaign: Campaign;
  donation: Donation;
}

/** True when the tally is known: counted, published or without a key, rather than still unknown. */
const known = (tally: Tally) => tally.status === 'unverified' || tally.basis !== 'none';

function useRecent(campaigns: Campaign[]): { recent: Recent[]; total: bigint; count: number; settled: boolean; listed: Tally[] } {
  const tallies = useTallies();
  return useMemo(() => {
    const recent: Recent[] = [];
    const listed = campaigns.map((campaign) => tallyOf(tallies, campaign));
    let total = 0n;
    let count = 0;
    listed.forEach((tally, index) => {
      total += raised(tally.donations);
      count += tally.donations.length;
      for (const donation of tally.donations) recent.push({ campaign: campaigns[index]!, donation });
    });
    recent.sort((a, b) => (a.donation.position < b.donation.position ? 1 : -1));
    return { recent: recent.slice(0, 12), total, count, settled: listed.every(known), listed };
  }, [campaigns, tallies]);
}

function HeroLedger({ campaign, tally }: { campaign: Campaign | null; tally: Tally | null }) {
  if (!campaign || !tally) {
    return (
      <div className="ledger" aria-hidden="true">
        <div className="ledger-cover"><div className="cover skeleton" /></div>
        <div className="ledger-body">
          <p className="ledger-title"><span className="skeleton">A fundraiser title goes here</span></p>
          <p className="ledger-amount"><strong className="num"><span className="skeleton">0.00 DASH</span></strong></p>
          <div className="progress" data-size="lg"><span style={{ width: 0 }} /></div>
          <ul className="ledger-rows">
            {[0, 1, 2].map((row) => (
              <li key={row}><span className="skeleton">anonymous donor</span><span className="skeleton">0.00 DASH</span></li>
            ))}
          </ul>
        </div>
      </div>
    );
  }
  const donations = tally.donations;
  const unknown = !known(tally);
  const total = raised(donations);
  const percent = campaign.goal ? Math.min(100, percentOf(total, campaign.goal)) : 0;
  return (
    <Link className="ledger" to={`/f/${campaign.id}`} aria-busy={unknown}>
      <div className="ledger-cover">
        <Cover campaign={campaign} eager />
        <span className="chip chip-overlay-verified"><Icon name="shield" />Verified</span>
      </div>
      <div className="ledger-body">
        <p className="ledger-title">{campaign.title}</p>
        <p className="ledger-amount">
          <strong className="num"><Figure known={!unknown} note="Total not counted yet">{formatDashShort(total)} DASH</Figure></strong>
          {campaign.goal ? <span className="muted"> of {formatDashShort(campaign.goal)}</span> : null}
        </p>
        <div className="progress" data-size="lg"><span style={{ width: `${unknown ? 0 : Math.max(percent, total > 0n ? 2 : 0)}%` }} /></div>
        <ul className="ledger-rows" aria-hidden={unknown || undefined}>
          {unknown ? [0, 1, 2].map((row) => (
            <li key={row}><span className="skeleton">anonymous donor</span><span className="skeleton">0.00 DASH</span></li>
          )) : donations.slice(0, 3).map((donation) => (
            <li key={donation.position.toString()}>
              <span className="ledger-who">
                <Anonymous />
                {donation.text ? <q>{donation.text}</q> : <span className="muted">gave</span>}
              </span>
              <span className="num">{formatDashShort(donation.credits)} DASH</span>
            </li>
          ))}
        </ul>
      </div>
    </Link>
  );
}

function Ticker({ recent }: { recent: Recent[] }) {
  if (recent.length < 3) return null;
  const items = recent.slice(0, 10);
  return (
    <div className="ticker" aria-label="Latest donations">
      <div className="ticker-track">
        {[0, 1].map((copy) => (
          <ul key={copy} aria-hidden={copy === 1}>
            {items.map(({ campaign, donation }) => (
              <li key={`${copy}-${donation.position}`}>
                <strong className="num">{formatDashShort(donation.credits)} DASH</strong>
                <span>to</span>
                <Link to={`/f/${campaign.id}`} tabIndex={copy === 1 ? -1 : undefined}>{campaign.title}</Link>
                {donation.at ? <span className="muted">{timeAgo(donation.at)}</span> : null}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

function Shelf({ title, subtitle, campaigns, loading, to }: { title: string; subtitle: string; campaigns: Campaign[]; loading: boolean; to: string }) {
  if (!loading && campaigns.length === 0) return null;
  return (
    <section className="section container">
      <header className="section-head">
        <div>
          <h2>{title}</h2>
          <p className="muted">{subtitle}</p>
        </div>
        <Link className="btn btn-secondary btn-sm" to={to}>See all<Icon name="arrowRight" size={16} /></Link>
      </header>
      <div className="grid-cards">
        {loading ? [0, 1, 2].map((index) => <CampaignCardSkeleton key={index} />) : campaigns.slice(0, campaigns.length >= 6 ? 6 : campaigns.length >= 3 ? 3 : campaigns.length).map((campaign) => <CampaignCard key={campaign.id} campaign={campaign} />)}
      </div>
    </section>
  );
}

export function Home() {
  const query = useCampaigns();
  const tallies = useTallies();
  const listed = useMemo(
    () =>
      (query.data?.campaigns ?? [])
        .filter((campaign) => campaign.reviewed !== false && !campaign.duplicate && !campaign.closed)
        .sort((a, b) => Number(Boolean(b.viewingKey)) - Number(Boolean(a.viewingKey)) || (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    [query.data],
  );
  const counted = useRecent(listed);
  const { recent, total, count } = counted;
  const loading = query.isPending;
  const read = query.data !== undefined;
  const keyless = listed.length > 0 && counted.listed.every((tally) => tally.status === 'unverified');
  const settled = read && counted.settled && !keyless;
  const uncounted = keyless ? 'no total to count' : undefined;
  const countedNote = 'Counted in your browser from the fundraisers’ public viewing keys. Anyone can count it again.';

  const featured = useMemo(() => {
    const verified = listed.filter((campaign) => tallyOf(tallies, campaign).status !== 'unverified');
    return verified.sort((a, b) => tallyOf(tallies, b).donations.length - tallyOf(tallies, a).donations.length)[0] ?? null;
  }, [listed, tallies]);

  return (
    <>
      <section className="hero container">
        <div className="hero-copy">
          <h1>Give without a name. Raise with proof.</h1>
          <p className="hero-lede">
            Raise DASH for a project you believe in or someone who needs it. Donors who pay from a shielded balance stay anonymous, the money goes straight to the organizer, and every total on the page can be counted again by anyone.
          </p>
          <div className="hero-actions">
            <Link className="btn btn-lg" to="/start">Start a fundraiser</Link>
            <Link className="btn btn-lg btn-secondary" to="/explore">Explore fundraisers</Link>
          </div>
          <ul className="hero-points">
            <li><Icon name="check" size={18} />Reviewed by a person before it is listed</li>
            <li><Icon name="check" size={18} />No account needed to give</li>
            <li><Icon name="check" size={18} />No fee, and nobody holds the money</li>
          </ul>
        </div>
        <div className="hero-art">
          <HeroLedger campaign={featured} tally={featured ? tallyOf(tallies, featured) : null} />
        </div>
      </section>

      <section className="container">
        <div className="stats">
          <div className="stats-main">
            <p className="stats-label">Raised on {APP_NAME} so far</p>
            <p className="stats-total num"><Figure known={settled} note={uncounted}>{formatDash(total, 4)}</Figure> <small aria-hidden={settled ? undefined : true}>DASH</small></p>
            <CountNote tallies={counted.listed} list={query} one={false} counted={countedNote} tone="night" />
          </div>
          <dl className="stats-side">
            <div><dt>Donations counted</dt><dd className="num"><Figure known={settled} note={uncounted}>{count.toLocaleString('en-US')}</Figure></dd></div>
            <div><dt>Fundraisers live</dt><dd className="num"><Figure known={read} note="not read yet">{listed.length}</Figure></dd></div>
          </dl>
        </div>
      </section>

      <Ticker recent={recent} />

      {query.isError && !query.data ? (
        <section className="section container">
          <div className="empty">
            <h3>Could not reach Dash Platform</h3>
            <p>Fundraisers are read straight from the network, and it did not answer.</p>
            <button type="button" className="btn" onClick={() => void query.refetch()}>Try again</button>
          </div>
        </section>
      ) : (
        <>
          <Shelf title="Support a project" subtitle="Open-source software, events and infrastructure for Dash." campaigns={listed.filter((campaign) => campaign.kind === 'project')} loading={loading} to="/explore?kind=project" />
          <Shelf title="Help someone in need" subtitle="Medical bills, education and emergencies." campaigns={listed.filter((campaign) => campaign.kind === 'cause')} loading={loading} to="/explore?kind=cause" />
          {!loading && listed.length === 0 ? (
            <section className="section container">
              <div className="empty">
                <h3>No fundraisers yet</h3>
                <p>The first one could be yours. It takes a shielded address and a story.</p>
                <Link className="btn" to="/start">Start a fundraiser</Link>
              </div>
            </section>
          ) : null}
        </>
      )}

      <section className="night">
        <div className="container">
          <header className="night-head">
            <h2>How a donation travels</h2>
            <p>Paid from a shielded balance, it is sealed from the moment it leaves the donor’s wallet. The page shows an amount and a message, and no sender.</p>
          </header>
          <Journey />
        </div>
      </section>

      <section className="section container split">
        <div>
          <h2>One key. Read‑only.<br />Anyone can check.</h2>
          <p className="split-lede">
            An organizer who shares a viewing key lets the page count donations as they arrive. The key cannot spend, and it cannot name a donor who gave from a shielded balance. It does show when the organizer’s wallet spends and how much it keeps.
          </p>
          <Link className="btn btn-secondary" to="/how-it-works#viewing-keys">How viewing keys work<Icon name="arrowRight" size={16} /></Link>
        </div>
        <KeyExplainer />
      </section>

      <section className="section container narrow" id="faq">
        <h2 className="center">Questions, answered</h2>
        <Faq />
      </section>

      <section className="container">
        <div className="cta">
          <div>
            <h2>Start with a story and an address.</h2>
            <p>Sign in with your Dash wallet, tell people what you are raising for, and share the link.</p>
          </div>
          <Link className="btn btn-lg btn-onnight" to="/start">Start a fundraiser</Link>
        </div>
      </section>
    </>
  );
}
