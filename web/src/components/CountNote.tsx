import type { ReactNode } from 'react';
import { tallyStore, useTallyProgress } from '@/data/tallies';
import type { TallyProgress } from '@/data/tallystore';
import type { Tally } from '@/data/types';
import { timeAgo } from '@/lib/format';
import { Icon } from './Icon';

type State = 'counted' | 'checking' | 'counting' | 'updating' | 'failed';
const STATES: State[] = ['counted', 'checking', 'counting', 'updating', 'failed'];

function stateOf(tallies: Tally[], loading: boolean): State {
  if (loading) return 'counting';
  const live = tallies.filter((tally) => tally.status !== 'unverified');
  if (live.some((tally) => tally.status === 'stale')) return 'failed';
  if (live.every((tally) => tally.status === 'ready')) return 'counted';
  if (live.some((tally) => tally.basis === 'published')) return 'checking';
  if (live.every((tally) => tally.basis === 'counted')) return 'updating';
  return 'counting';
}

function payments(progress: TallyProgress): string {
  const tried = progress.tried.toLocaleString('en-US');
  if (progress.size === null) return progress.tried > 0 ? `${tried} payments so far` : 'Starting';
  return `${tried} of ${progress.exact ? '' : 'about '}${progress.size.toLocaleString('en-US')} payments`;
}

function Bar({ progress }: { progress: TallyProgress }) {
  const share = progress.size ? Math.min(1, progress.tried / progress.size) : null;
  return (
    <span className="count-bar" data-indeterminate={share === null} aria-hidden="true">
      <span style={share === null ? undefined : { width: `${Math.max(2, share * 100)}%` }} />
    </span>
  );
}

/**
 * Says where the totals on screen come from and how far counting them here has got. Every
 * wording is laid out in the same place at once, the inactive ones hidden, so the line keeps
 * its height whichever is showing.
 */
export function CountNote({ tallies, loading = false, one, counted, tone }: { tallies: Tally[]; loading?: boolean; one: boolean; counted: ReactNode; tone?: 'night' }) {
  const progress = useTallyProgress();
  const state = stateOf(tallies, loading);
  const known = tallies.some((tally) => tally.status !== 'unverified' && tally.basis !== 'none');
  const it = one ? 'it' : 'them';
  const when = progress.publishedAt ? timeAgo(progress.publishedAt) : 'earlier';
  const busy = (
    <>
      <Bar progress={progress} />
      <span className="num">{payments(progress)}</span>
    </>
  );
  const variants: Record<State, [ReactNode, ReactNode]> = {
    counted: [counted, progress.size === null ? null : <span className="num">All {progress.size.toLocaleString('en-US')} payments in the pool checked</span>],
    checking: [`${one ? 'Total' : 'Totals'} published ${when}. Checking ${it} in your browser…`, busy],
    counting: [`Counting donations in your browser… ${one ? 'The total appears' : 'Totals appear'} once every payment is checked.`, busy],
    updating: ['Counted here on an earlier visit. Checking for new donations…', busy],
    failed: [
      <>
        <Icon name="alert" size={16} />
        {known ? `Could not reach Dash Platform, so ${one ? 'this total is' : 'these numbers are'} not checked yet.` : 'Could not reach Dash Platform to count the donations.'}
      </>,
      <button type="button" className="link-btn" disabled={progress.counting} onClick={() => void tallyStore.refresh()}>
        {progress.counting ? 'Trying again…' : 'Try again'}
      </button>,
    ],
  };
  return (
    <div className="count-note" data-tone={tone} data-state={state} role="status">
      {STATES.map((candidate) => (
        <div key={candidate} className="count-note-variant" data-active={candidate === state} inert={candidate !== state}>
          <p>{variants[candidate][0]}</p>
          <p className="count-meta">{variants[candidate][1]}</p>
        </div>
      ))}
    </div>
  );
}
