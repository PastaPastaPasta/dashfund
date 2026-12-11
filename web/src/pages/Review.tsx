import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { signerOf } from '@/auth/session';
import { Cover } from '@/components/Cover';
import { Icon } from '@/components/Icon';
import { useToast } from '@/components/Toast';
import { source } from '@/data';
import { useOrganizer } from '@/data/hooks';
import { tallyStore, useTally } from '@/data/tallies';
import { CATEGORY_LABEL, REPORT_REASON_LABEL, type Campaign, type Report, type ReviewChecks } from '@/data/types';
import { describeError } from '@/lib/errors';
import { formatDashShort, formatDate, middle, plural } from '@/lib/format';
import { raised } from '@/lib/tally';

type Tab = 'waiting' | 'live' | 'reports';

function ReviewRow({ campaign, reports, onDone }: { campaign: Campaign; reports: Report[]; onDone(): Promise<void> }) {
  const { session } = useAuth();
  const toast = useToast();
  const organizer = useOrganizer(campaign.ownerId);
  const tally = useTally(campaign.id);
  const [checks, setChecks] = useState<ReviewChecks>({
    ownershipChecked: campaign.review?.ownershipChecked ?? false,
    identityChecked: campaign.review?.identityChecked ?? false,
    evidenceChecked: campaign.review?.evidenceChecked ?? false,
  });
  const [busy, setBusy] = useState<'approve' | 'remove' | null>(null);
  const keyState = campaign.duplicate ? 'Shares its address with another fundraiser' : tally.status === 'unverified' ? 'No usable viewing key' : 'Viewing key matches the address';

  const act = async (kind: 'approve' | 'remove') => {
    if (!session) return;
    setBusy(kind);
    try {
      if (kind === 'approve') await source.approve(signerOf(session), campaign, checks);
      else await source.revokeApproval(signerOf(session), campaign);
      toast(kind === 'approve' ? 'Approved and listed' : 'Review removed');
      await onDone();
    } catch (error) {
      toast(describeError(error), 'error');
    } finally {
      setBusy(null);
    }
  };

  const option = (key: keyof ReviewChecks, label: string) => (
    <label className="check">
      <input type="checkbox" checked={checks[key]} onChange={(event) => setChecks((current) => ({ ...current, [key]: event.target.checked }))} />
      <span>{label}</span>
    </label>
  );

  return (
    <li className="rrow card">
      <Link className="rrow-cover" to={`/f/${campaign.id}`} tabIndex={-1} aria-hidden="true"><Cover campaign={campaign} /></Link>
      <div className="rrow-body">
        <p className="rrow-meta muted">
          <span>{CATEGORY_LABEL[campaign.category]}</span>
          <span>{organizer?.name ? `@${organizer.name}` : middle(campaign.ownerId, 6, 4)}</span>
          {campaign.createdAt ? <span>{formatDate(campaign.createdAt)}</span> : null}
        </p>
        <h3><Link to={`/f/${campaign.id}`}>{campaign.title}</Link></h3>
        <p>{campaign.summary}</p>
        <p className="rrow-facts">
          <span className={campaign.duplicate || tally.status === 'unverified' ? 'chip chip-caution' : 'chip chip-verified'}><Icon name="key" />{keyState}</span>
          {tally.status !== 'unverified' ? <span className="chip">{formatDashShort(raised(tally.donations))} DASH in {plural(tally.donations.length, 'donation')}</span> : null}
          {campaign.review?.stale ? <span className="chip chip-caution">Edited since it was approved</span> : null}
          {reports.length > 0 ? <span className="chip chip-danger"><Icon name="flag" />{plural(reports.length, 'report')}</span> : null}
        </p>
        {reports.length > 0 ? (
          <ul className="rrow-reports">
            {reports.map((report) => (
              <li key={report.id}><strong>{REPORT_REASON_LABEL[report.reason]}.</strong> {report.details || 'No details given.'}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="rrow-actions">
        <fieldset>
          <legend>What you checked</legend>
          {option('ownershipChecked', 'Organizer can read payments to the address')}
          {option('identityChecked', 'Spoke with the organizer')}
          {option('evidenceChecked', 'Saw evidence for the claims')}
        </fieldset>
        <div className="rrow-buttons">
          <button type="button" className="btn btn-sm" disabled={Boolean(busy) || campaign.duplicate} onClick={() => act('approve')}>
            {busy === 'approve' ? 'Approving' : campaign.reviewed ? 'Update review' : campaign.review?.stale ? 'Approve changes' : 'Approve and list'}
          </button>
          {campaign.review ? (
            <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => act('remove')}>{busy === 'remove' ? 'Removing' : 'Remove from listings'}</button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function Review() {
  const { session, isCurator, askToSignIn } = useAuth();
  const client = useQueryClient();
  const [tab, setTab] = useState<Tab>('waiting');
  const campaigns = useQuery({ queryKey: ['review', 'campaigns'], queryFn: () => source.listAllCampaigns(), enabled: isCurator });
  const reports = useQuery({ queryKey: ['review', 'reports'], queryFn: () => source.listReports(), enabled: isCurator });
  useEffect(() => {
    if (campaigns.data) void tallyStore.track(campaigns.data);
  }, [campaigns.data]);

  const byCampaign = useMemo(() => {
    const map = new Map<string, Report[]>();
    for (const report of reports.data ?? []) map.set(report.campaignId, [...(map.get(report.campaignId) ?? []), report]);
    return map;
  }, [reports.data]);
  const all = campaigns.data ?? [];
  const groups: Record<Tab, Campaign[]> = {
    waiting: all.filter((campaign) => !campaign.reviewed && !campaign.closed),
    live: all.filter((campaign) => campaign.reviewed),
    reports: all.filter((campaign) => byCampaign.has(campaign.id)),
  };
  const done = async () => {
    await client.invalidateQueries({ queryKey: ['review'] });
    await client.invalidateQueries({ queryKey: ['campaigns'] });
  };

  if (!session || !isCurator) {
    return (
      <div className="container page">
        <div className="empty">
          <h3>{session ? 'This page is for reviewers' : 'Sign in as a reviewer'}</h3>
          <p>{session ? 'The identity you signed in with does not review fundraisers here.' : 'The review queue opens for the identity that reviews fundraisers on this site.'}</p>
          {session ? <Link className="btn" to="/">Back to the home page</Link> : <button type="button" className="btn" onClick={() => askToSignIn('Sign in with the reviewer identity.')}>Sign in</button>}
        </div>
      </div>
    );
  }

  const list = groups[tab];
  return (
    <div className="container page">
      <header className="page-head">
        <h1>Review queue</h1>
        <p className="muted">Approving a fundraiser lists it. Your approval names the exact version you read, so an edit sends it back here.</p>
      </header>
      <div className="segmented review-tabs" role="group" aria-label="Queue">
        {(['waiting', 'live', 'reports'] as Tab[]).map((name) => (
          <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>
            {{ waiting: 'Waiting', live: 'Listed', reports: 'Reported' }[name]} <span className="num">{campaigns.isPending ? '' : groups[name].length}</span>
          </button>
        ))}
      </div>
      {campaigns.isError ? (
        <div className="empty"><h3>Could not reach Dash Platform</h3><p>The queue is read straight from the network, and it did not answer.</p><button type="button" className="btn" onClick={() => void campaigns.refetch()}>Try again</button></div>
      ) : campaigns.isPending ? (
        <ul className="rlist">{[0, 1].map((row) => <li key={row} className="rrow card"><div className="rrow-cover"><div className="cover skeleton" /></div><div className="rrow-body"><h3><span className="skeleton">A fundraiser waiting for review</span></h3><p><span className="skeleton">Its one-line summary is loading from Dash Platform</span></p></div></li>)}</ul>
      ) : list.length === 0 ? (
        <div className="empty"><h3>{{ waiting: 'Nothing is waiting', live: 'Nothing is listed yet', reports: 'No reports' }[tab]}</h3><p>{{ waiting: 'New fundraisers and edited ones appear here.', live: 'Approved fundraisers appear here.', reports: 'Reports from signed-in readers appear here.' }[tab]}</p></div>
      ) : (
        <ul className="rlist">
          {list.map((campaign) => <ReviewRow key={`${campaign.id}:${campaign.revision}`} campaign={campaign} reports={byCampaign.get(campaign.id) ?? []} onDone={done} />)}
        </ul>
      )}
    </div>
  );
}
