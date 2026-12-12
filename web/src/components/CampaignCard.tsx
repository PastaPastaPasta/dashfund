import { Link } from 'react-router-dom';
import { useOrganizer } from '@/data/hooks';
import { useTally } from '@/data/tallies';
import { CATEGORY_LABEL, type Campaign } from '@/data/types';
import { formatDashShort, percentOf, plural } from '@/lib/format';
import { raised } from '@/lib/tally';
import { Cover } from './Cover';
import { Icon } from './Icon';

/** What a fundraiser has raised, in the footprint it will keep once the number arrives. */
export function CardTally({ campaign }: { campaign: Campaign }) {
  const tally = useTally(campaign);
  if (tally.status === 'unverified') {
    return (
      <div className="card-tally">
        <div className="progress" aria-hidden="true"><span style={{ width: 0 }} /></div>
        <div className="card-tally-row">
          <span className="card-raised muted">{campaign.goal ? `Goal ${formatDashShort(campaign.goal)} DASH` : 'No goal set'}</span>
          <span className="muted">Total not published</span>
        </div>
      </div>
    );
  }
  const loading = tally.basis === 'none';
  const total = raised(tally.donations);
  const percent = campaign.goal ? Math.min(100, percentOf(total, campaign.goal)) : 0;
  return (
    <div className="card-tally">
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={loading ? undefined : Math.round(percent)} aria-label="Raised so far">
        <span style={{ width: `${loading ? 0 : Math.max(percent, total > 0n ? 2 : 0)}%` }} />
      </div>
      <div className="card-tally-row">
        <span className={loading ? 'card-raised skeleton' : 'card-raised'} aria-hidden={loading || undefined}>
          <strong className="num">{formatDashShort(total)} DASH</strong>
          {campaign.goal ? <span className="muted"> of {formatDashShort(campaign.goal)}</span> : <span className="muted"> raised</span>}
        </span>
        {loading ? <span className="sr-only">Total not counted yet</span> : null}
        <span className={loading ? 'muted skeleton' : 'muted'} aria-hidden={loading || undefined}>{plural(tally.donations.length, 'donation')}</span>
      </div>
    </div>
  );
}

export function CampaignCard({ campaign }: { campaign: Campaign }) {
  const organizer = useOrganizer(campaign.ownerId);
  const tally = useTally(campaign);
  return (
    <Link className="ccard" to={`/f/${campaign.id}`}>
      <div className="ccard-media">
        <Cover campaign={campaign} />
        <span className="chip chip-overlay ccard-category">{CATEGORY_LABEL[campaign.category]}</span>
        {tally.status !== 'unverified' ? (
          <span className="chip chip-overlay-verified ccard-verified"><Icon name="shield" />Verified</span>
        ) : null}
      </div>
      <div className="ccard-body">
        <p className="ccard-meta">
          <span>{organizer?.name ? `@${organizer.name}` : campaign.kind === 'project' ? 'Project' : 'Cause'}</span>
          {campaign.location ? <span>{campaign.location}</span> : null}
        </p>
        <h3 className="ccard-title">{campaign.title}</h3>
        <CardTally campaign={campaign} />
      </div>
    </Link>
  );
}

export function CampaignCardSkeleton() {
  return (
    <div className="ccard" aria-hidden="true">
      <div className="ccard-media"><div className="cover skeleton" /></div>
      <div className="ccard-body">
        <p className="ccard-meta"><span className="skeleton">@organizer-name</span></p>
        <h3 className="ccard-title"><span className="skeleton">A fundraiser title that runs onto a second line of text</span></h3>
        <div className="card-tally">
          <div className="progress"><span style={{ width: 0 }} /></div>
          <div className="card-tally-row"><span className="skeleton">0.0000 DASH of 100</span><span className="skeleton">0 donations</span></div>
        </div>
      </div>
    </div>
  );
}
