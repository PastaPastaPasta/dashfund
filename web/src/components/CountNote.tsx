import type { ReactNode } from 'react';
import { tallyStore, useTallyProgress } from '@/data/tallies';
import type { TallyProgress } from '@/data/tallystore';
import type { Tally } from '@/data/types';
import { timeAgo } from '@/lib/format';
import { Icon } from './Icon';

type State = 'counted' | 'checking' | 'counting' | 'updating' | 'failed' | 'behind' | 'keyless';
const STATES: State[] = ['counted', 'checking', 'counting', 'updating', 'failed', 'behind', 'keyless'];

/** The read of the fundraisers whose totals are on screen. */
export interface ListRead {
  data: unknown;
  isError: boolean;
  isFetching: boolean;
  refetch(): unknown;
}

type ListState = 'loading' | 'failed' | 'ready';

function listStateOf(list: ListRead | undefined): ListState {
  if (!list || list.data !== undefined) return 'ready';
  return list.isError ? 'failed' : 'loading';
}

/** Totals are only ever called counted once there is a list of fundraisers they are the totals of. */
function stateOf(tallies: Tally[], list: ListState, behind: boolean): State {
  if (list === 'failed') return 'failed';
  if (list === 'loading') return 'counting';
  const live = tallies.filter((tally) => tally.status !== 'unverified');
  if (tallies.length > 0 && live.length === 0) return 'keyless';
  if (live.some((tally) => tally.status === 'stale')) return behind ? 'behind' : 'failed';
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
  const size = progress.size || null;
  return (
    <span
      className="count-bar"
      data-indeterminate={size === null}
      role="progressbar"
      aria-label="Payments checked"
      aria-valuemin={0}
      aria-valuemax={size ?? undefined}
      aria-valuenow={size === null ? undefined : Math.min(progress.tried, size)}
    >
      <span style={size === null ? undefined : { width: `${Math.max(2, Math.min(1, progress.tried / size) * 100)}%` }} />
    </span>
  );
}

/**
 * Says where the totals on screen come from and how far counting them here has got. Every
 * wording is laid out in the same place at once, the inactive ones hidden, so the line keeps
 * its height whichever is showing. Only the sentence is announced, from a live region of its
 * own; the count of payments changes with every chunk and is left for the reader to look at.
 */
export function CountNote({ tallies, list, one, counted, tone, compact = false }: { tallies: Tally[]; list?: ListRead; one: boolean; counted: string; tone?: 'night'; compact?: boolean }) {
  const progress = useTallyProgress();
  const listState = listStateOf(list);
  const state = stateOf(tallies, listState, progress.behind);
  const known = tallies.some((tally) => tally.status !== 'unverified' && tally.basis !== 'none');
  const it = one ? 'it' : 'them';
  const when = progress.publishedAt ? timeAgo(progress.publishedAt) : 'earlier';
  const retrying = listState === 'failed' ? list!.isFetching : progress.counting;
  const busy = (
    <>
      <Bar progress={progress} />
      <span className="num">{payments(progress)}</span>
    </>
  );
  const retry = (
    <button type="button" className="link-btn" disabled={retrying} onClick={() => void (listState === 'failed' ? list!.refetch() : tallyStore.refresh())}>
      {retrying ? 'Trying again…' : 'Try again'}
    </button>
  );
  const unchecked = known ? `${one ? 'this total is' : 'these numbers are'} not checked yet.` : 'the donations are not counted yet.';
  const variants: Record<State, [string, ReactNode]> = {
    counted: [counted, progress.counted === null ? null : <span className="num">All {progress.counted.toLocaleString('en-US')} payments in the pool checked</span>],
    checking: [`${one ? 'Total' : 'Totals'} published ${when}. Checking ${it} in your browser…`, busy],
    counting: [`Counting donations in your browser… ${one ? 'The total appears' : 'Totals appear'} once every payment is checked.`, busy],
    updating: ['Counted here on an earlier visit. Checking for new donations…', busy],
    failed: [known ? `Could not reach Dash Platform, so ${unchecked}` : 'Could not reach Dash Platform to count the donations.', retry],
    behind: [`A Dash Platform node is out of date, so ${unchecked}`, retry],
    keyless: ['None of these fundraisers has published a viewing key yet, so there is no total to count.', null],
  };
  return (
    <div className="count-note" data-tone={tone} data-state={state} data-compact={compact || undefined}>
      <p className="sr-only" role="status">{variants[state][0]}</p>
      {STATES.map((candidate) => (
        <div key={candidate} className="count-note-variant" data-active={candidate === state} inert={candidate !== state}>
          <p aria-hidden="true">
            {candidate === 'failed' || candidate === 'behind' ? <Icon name="alert" size={16} /> : null}
            {variants[candidate][0]}
          </p>
          <p className="count-meta">{variants[candidate][1]}</p>
        </div>
      ))}
    </div>
  );
}
