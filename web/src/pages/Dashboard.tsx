import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { CardTally } from '@/components/CampaignCard';
import { CopyButton } from '@/components/CopyButton';
import { Cover } from '@/components/Cover';
import { FundraiserForm } from '@/components/FundraiserForm';
import { Icon } from '@/components/Icon';
import { source } from '@/data';
import { tallyStore } from '@/data/tallies';
import type { Campaign } from '@/data/types';

function useOwn() {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ['own', session?.identityId],
    queryFn: () => source.listOwnCampaigns(session!.identityId),
    enabled: Boolean(session),
  });
  useEffect(() => {
    if (query.data) void tallyStore.track(query.data);
  }, [query.data]);
  return query;
}

function status(campaign: Campaign): { label: string; tone: string; note: string } {
  if (campaign.closed) return { label: 'Closed', tone: 'chip', note: 'Not asking for donations.' };
  if (campaign.reviewed === false && campaign.review?.stale) return { label: 'Changes in review', tone: 'chip chip-caution', note: 'Reachable by its link. Back in the listings once a reviewer has read the changes.' };
  if (campaign.reviewed === false) return { label: 'In review', tone: 'chip chip-caution', note: 'Reachable by its link. It joins the listings once a reviewer has read it.' };
  return { label: 'Live', tone: 'chip chip-verified', note: 'Listed and open for donations.' };
}

function SignedOut({ what }: { what: string }) {
  const { askToSignIn } = useAuth();
  return (
    <div className="empty">
      <h3>Sign in to see {what}</h3>
      <p>Your wallet proves which fundraisers are yours. Nothing is asked of you but an approval.</p>
      <button type="button" className="btn" onClick={() => askToSignIn(`Sign in to see ${what}.`)}>Sign in</button>
    </div>
  );
}

export function Dashboard() {
  const { session } = useAuth();
  const query = useOwn();
  return (
    <div className="container page">
      <header className="page-head page-head-row">
        <div>
          <h1>Your fundraisers</h1>
          <p className="muted">Edit the story, close a fundraiser, or copy its link to share.</p>
        </div>
        <Link className="btn" to="/start"><Icon name="plus" size={18} />Start another</Link>
      </header>
      {!session ? (
        <SignedOut what="your fundraisers" />
      ) : query.isError ? (
        <div className="empty">
          <h3>Could not reach Dash Platform</h3>
          <p>Your fundraisers are read straight from the network, and it did not answer.</p>
          <button type="button" className="btn" onClick={() => void query.refetch()}>Try again</button>
        </div>
      ) : query.isPending ? (
        <ul className="own-list">{[0, 1].map((row) => <li key={row} className="own card"><div className="own-cover"><div className="cover skeleton" /></div><div className="own-body"><h3><span className="skeleton">A fundraiser title that is loading</span></h3><p><span className="skeleton">Its status and what happens next</span></p></div></li>)}</ul>
      ) : query.data.length === 0 ? (
        <div className="empty">
          <h3>You have not started one yet</h3>
          <p>It takes a story and a shielded address from your wallet.</p>
          <Link className="btn" to="/start">Start a fundraiser</Link>
        </div>
      ) : (
        <ul className="own-list">
          {query.data.map((campaign) => {
            const state = status(campaign);
            return (
              <li key={campaign.id} className="own card">
                <Link className="own-cover" to={`/f/${campaign.id}`} tabIndex={-1} aria-hidden="true"><Cover campaign={campaign} /></Link>
                <div className="own-body">
                  <p><span className={state.tone}>{state.label}</span></p>
                  <h3><Link to={`/f/${campaign.id}`}>{campaign.title}</Link></h3>
                  <p className="muted">{state.note}</p>
                  <CardTally campaign={campaign} />
                </div>
                <div className="own-actions">
                  <Link className="btn btn-secondary btn-sm" to={`/dashboard/${campaign.id}`}><Icon name="edit" size={16} />Edit</Link>
                  <CopyButton value={`${location.origin}${import.meta.env.BASE_URL}f/${campaign.id}`} className="btn btn-secondary btn-sm" copied="Link copied">Copy link</CopyButton>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function EditFundraiser() {
  const { id } = useParams();
  const { session } = useAuth();
  const query = useOwn();
  const campaign = query.data?.find((candidate) => candidate.id === id);
  return (
    <div className="container page narrow">
      <header className="page-head">
        <p><Link className="back-link" to="/dashboard"><Icon name="arrowLeft" size={16} />Your fundraisers</Link></p>
        <h1>Edit fundraiser</h1>
      </header>
      {!session ? (
        <SignedOut what="this fundraiser" />
      ) : query.isError ? (
        <div className="empty">
          <h3>Could not reach Dash Platform</h3>
          <p>Your fundraiser is read straight from the network, and it did not answer.</p>
          <button type="button" className="btn" onClick={() => void query.refetch()}>Try again</button>
        </div>
      ) : query.isPending ? (
        <div className="card wizard-body"><p><span className="skeleton">Loading your fundraiser from Dash Platform</span></p></div>
      ) : campaign ? (
        <FundraiserForm existing={campaign} key={`${campaign.id}:${campaign.revision}`} />
      ) : (
        <div className="empty">
          <h3>This is not one of your fundraisers</h3>
          <p>Sign in with the identity that created it.</p>
          <Link className="btn" to="/dashboard">Your fundraisers</Link>
        </div>
      )}
    </div>
  );
}
