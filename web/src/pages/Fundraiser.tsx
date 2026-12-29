import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { signerOf } from '@/auth/session';
import { CopyButton } from '@/components/CopyButton';
import { CountNote } from '@/components/CountNote';
import { Cover } from '@/components/Cover';
import { Dialog } from '@/components/Dialog';
import { DonateDialog } from '@/components/DonateDialog';
import { Figure } from '@/components/Figure';
import { Icon } from '@/components/Icon';
import { Anonymous } from '@/components/Anonymous';
import { useToast } from '@/components/Toast';
import { APP_NAME, CONTACT_EMAIL } from '@/config';
import { source } from '@/data';
import { useCampaign, useOrganizer } from '@/data/hooks';
import { useTally } from '@/data/tallies';
import { countable } from '@/data/tallystore';
import { CATEGORY_LABEL, REPORT_REASONS, REPORT_REASON_LABEL, type Campaign, type ReportReason, type Tally } from '@/data/types';
import { describeError } from '@/lib/errors';
import { daysRunning, formatDash, formatDashShort, formatDate, middle, percentOf, plural, timeAgo } from '@/lib/format';
import { raised } from '@/lib/tally';
import { keyFingerprint, useViewerReady, viewingKeyText } from '@/lib/viewer';

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onEvent = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !ref.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('mousedown', onEvent);
    document.addEventListener('keydown', onEvent);
    return () => {
      document.removeEventListener('mousedown', onEvent);
      document.removeEventListener('keydown', onEvent);
    };
  }, [open, close]);
  return ref;
}

function ReviewChip({ campaign }: { campaign: Campaign }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  if (campaign.reviewed === null) return null;
  if (!campaign.reviewed) {
    return <span className="chip chip-caution"><Icon name="alert" />{campaign.review?.stale ? 'Changed since review' : 'Not reviewed yet'}</span>;
  }
  const review = campaign.review;
  const hasKey = countable(campaign);
  const checks: [boolean, string][] = [
    [true, 'A reviewer read this fundraiser and found it within the rules.'],
    [hasKey, hasKey ? 'The address belongs to the published viewing key. Your browser checks this again before you donate.' : 'No usable viewing key is published, so the total cannot be counted.'],
    [Boolean(review?.ownershipChecked), 'The organizer proved they can read payments to this address.'],
    [Boolean(review?.identityChecked), 'A reviewer spoke with the organizer.'],
    [Boolean(review?.evidenceChecked), 'A reviewer saw evidence for what the fundraiser says.'],
  ];
  return (
    <div className="popover-anchor" ref={ref}>
      <button type="button" className="chip chip-verified chip-button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Icon name="shield" />Reviewed by {APP_NAME}<Icon name="chevronDown" />
      </button>
      {open ? (
        <div className="popover" role="dialog" aria-label="What was checked">
          <h3>What was checked</h3>
          <ul className="checklist">
            {checks.map(([done, text]) => (
              <li key={text} data-done={done}>
                <Icon name={done ? 'check' : 'close'} size={16} />
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <p className="muted">{review?.reviewedAt ? `Reviewed ${formatDate(review.reviewedAt)}. ` : ''}A review cannot make a fundraiser risk-free. Give to people and projects you have reason to trust.</p>
        </div>
      ) : null}
    </div>
  );
}

function Story({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean);
  return (
    <div className="story">
      {paragraphs.map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
    </div>
  );
}

function Spending({ campaign }: { campaign: Campaign }) {
  if (campaign.spending.length === 0) return null;
  const total = campaign.spending.reduce((sum, line) => sum + line.credits, 0n);
  return (
    <section className="fblock">
      <h2>How the funds will be used</h2>
      <ul className="spending">
        {campaign.spending.map((line) => (
          <li key={line.label}>
            <div className="spending-row">
              <span>{line.label}</span>
              <strong className="num">{formatDashShort(line.credits)} DASH</strong>
            </div>
            <div className="progress"><span style={{ width: `${percentOf(line.credits, total)}%` }} /></div>
          </li>
        ))}
      </ul>
      <p className="fnote">The organizer’s own plan, {formatDashShort(total)} DASH in all.</p>
    </section>
  );
}

function Words({ tally, duplicate }: { tally: Tally; duplicate: boolean }) {
  const words = tally.donations.filter((donation) => donation.text);
  return (
    <section className="fblock">
      <h2>Words of support {words.length > 0 ? <span className="count num">{words.length}</span> : null}</h2>
      <p className="fnote">A donor can add a short message. It travels encrypted with the donation and is shown without a name.</p>
      {tally.status === 'unverified' ? (
        <div className="words-empty">{duplicate ? 'Messages are not shown because this address already belongs to another fundraiser.' : 'Messages cannot be shown because this fundraiser has no usable viewing key.'}</div>
      ) : words.length === 0 ? (
        <div className="words-empty">{tally.basis === 'none' ? <span className="skeleton">Looking for messages on Dash Platform</span> : 'No messages yet. Be the first to leave a few kind words with your donation.'}</div>
      ) : (
        <ul className="words">
          {words.map((donation) => (
            <li key={donation.position.toString()}>
              <span className="words-mark" aria-hidden="true"><Icon name="heart" size={18} /></span>
              <div>
                <p className="words-text">{donation.text}</p>
                <p className="words-meta">
                  <Anonymous />
                  <span className="num">{formatDashShort(donation.credits)} DASH</span>
                  {donation.at ? <span>{timeAgo(donation.at)}</span> : null}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function VerifiedBox({ campaign, tally }: { campaign: Campaign; tally: Tally }) {
  const [open, setOpen] = useState(false);
  const viewerReady = useViewerReady();
  const keyText = useMemo(() => {
    if (!viewerReady || !campaign.viewingKey) return '';
    try {
      return viewingKeyText(campaign.viewingKey);
    } catch {
      return '';
    }
  }, [viewerReady, campaign.viewingKey]);
  if (!campaign.viewingKey || tally.status === 'unverified') {
    return (
      <div className="vbox" data-tone="plain">
        <div className="vbox-head vbox-static">
          <Icon name="info" />
          <span>
            <strong>{campaign.duplicate ? 'Total not shown' : 'Not verified'}</strong>
            <span>{campaign.duplicate ? 'This address already belongs to another fundraiser.' : 'This fundraiser has no usable viewing key, so the total cannot be counted.'}</span>
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="vbox" data-open={open}>
      <button type="button" className="vbox-head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Icon name="shield" />
        <span>
          <strong>Verified with a viewing key</strong>
          <span>How this total is counted</span>
        </span>
        <Icon name="chevronDown" size={18} />
      </button>
      {open ? (
        <div className="vbox-body">
          {tally.status === 'ready' ? (
            <p>The organizer published a read-only key for this address. Your browser used it just now to open every payment sent here and add them up. Nobody had to be trusted for the number above.</p>
          ) : (
            <p>The organizer published a read-only key for this address. Your browser uses it to open every payment sent here and add them up, so nobody has to be trusted for the total. {tally.basis === 'published' ? 'Until it finishes, the total shown is the one this site published.' : ''}</p>
          )}
          <dl className="vbox-facts">
            <div><dt>Key fingerprint</dt><dd className="mono">{keyFingerprint(campaign.viewingKey)}</dd></div>
            <div><dt>Address</dt><dd className="mono" title={campaign.address}>{middle(campaign.address, 12, 8)}</dd></div>
          </dl>
          <div className="vbox-actions">
            <CopyButton value={keyText} className="btn btn-secondary btn-sm" copied="Key copied">Copy viewing key</CopyButton>
            <CopyButton value={campaign.address} className="btn btn-secondary btn-sm" copied="Address copied">Copy address</CopyButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Recent({ tally }: { tally: Tally }) {
  if (tally.status === 'unverified') return null;
  const loading = tally.basis === 'none';
  return (
    <div className="recent">
      <h3>Recent donations</h3>
      {loading ? (
        <ul aria-hidden="true">{[0, 1, 2].map((row) => <li key={row}><span className="skeleton">anonymous donor</span><span className="skeleton">0.00 DASH</span></li>)}</ul>
      ) : tally.donations.length === 0 ? (
        <p className="muted recent-empty">None yet. Yours can be the first.</p>
      ) : (
        <ul>
          {tally.donations.slice(0, 6).map((donation) => (
            <li key={donation.position.toString()}>
              <span className="recent-who">
                <Anonymous />
                {donation.at ? <span className="muted">{timeAgo(donation.at)}</span> : null}
              </span>
              <strong className="num">{formatDashShort(donation.credits)} DASH</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Sidebar({ campaign, tally, onDonate, onShare }: { campaign: Campaign; tally: Tally; onDonate(): void; onShare(): void }) {
  const total = raised(tally.donations);
  const unverified = tally.status === 'unverified';
  const loading = !unverified && tally.basis === 'none';
  const percent = campaign.goal ? percentOf(total, campaign.goal) : 0;
  return (
    <aside className="fside panel">
      <div className="fside-amount">
        {unverified ? (
          <p className="fside-total fside-unknown">Total not published</p>
        ) : (
          <p className="fside-total num"><Figure known={!loading} note="Total not counted yet">{formatDash(total, 4)}</Figure> <small aria-hidden={loading || undefined}>DASH</small></p>
        )}
        <p className="muted">{campaign.goal ? `raised of ${formatDashShort(campaign.goal)} DASH goal` : unverified ? 'No goal set' : 'raised so far'}</p>
      </div>
      <div className="progress" data-size="lg" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={unverified || loading ? undefined : Math.round(Math.min(100, percent))} aria-label="Raised so far">
        <span style={{ width: `${unverified || loading ? 0 : Math.max(Math.min(100, percent), total > 0n ? 2 : 0)}%` }} />
      </div>
      <dl className="fside-stats">
        <div><dt>Donations</dt><dd className="num">{unverified ? '–' : <Figure known={!loading}>{tally.donations.length}</Figure>}</dd></div>
        <div><dt>Funded</dt><dd className="num">{unverified || !campaign.goal ? '–' : <Figure known={!loading}>{percent >= 10 ? Math.floor(percent) : Math.floor(percent * 10) / 10}%</Figure>}</dd></div>
        <div><dt>Running</dt><dd className="num">{campaign.createdAt ? plural(daysRunning(campaign.createdAt), 'day') : '–'}</dd></div>
      </dl>
      {unverified ? null : <CountNote tallies={[tally]} one counted="Counted in your browser from the published viewing key. Anyone can count it again." />}
      <button type="button" className="btn btn-lg btn-block" disabled={campaign.closed || campaign.duplicate} onClick={onDonate}>
        <Icon name="heart" size={20} />{campaign.closed ? 'This fundraiser is closed' : 'Donate privately'}
      </button>
      <button type="button" className="btn btn-secondary btn-block" onClick={onShare}><Icon name="share" size={18} />Share this fundraiser</button>
      <VerifiedBox campaign={campaign} tally={tally} />
      <Recent tally={tally} />
    </aside>
  );
}

function ReportDialog({ campaign, open, onClose }: { campaign: Campaign; open: boolean; onClose(): void }) {
  const { session, askToSignIn } = useAuth();
  const toast = useToast();
  const [reason, setReason] = useState<ReportReason>('scam');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const mail = CONTACT_EMAIL ? `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`Report: ${campaign.title}`)}&body=${encodeURIComponent(`${location.href}\n\n`)}` : null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Report this fundraiser"
      subtitle="A reviewer reads every report. A fundraiser that breaks the rules loses its review and its place in the listings."
      confirmClose={() => !details.trim() || window.confirm('Discard what you wrote?')}
    >
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!session) {
            askToSignIn('Sign in to send a report. It is signed with your identity so that reports cannot be faked.');
            return;
          }
          setBusy(true);
          try {
            await source.report(signerOf(session), campaign.id, reason, details);
            toast('Report sent');
            setDetails('');
            onClose();
          } catch (error) {
            toast(describeError(error), 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="radios">
          <legend className="field-label">What is wrong?</legend>
          {REPORT_REASONS.map((option) => (
            <label key={option} className="radio">
              <input type="radio" name="reason" checked={reason === option} onChange={() => setReason(option)} />
              <span>{REPORT_REASON_LABEL[option]}</span>
            </label>
          ))}
        </fieldset>
        <label className="field">
          <span className="field-label">What should the reviewer know? <small>optional</small></span>
          <textarea className="textarea" maxLength={500} value={details} onChange={(event) => setDetails(event.target.value)} />
          <span className="field-hint">A report is public on Dash Platform, with the identity you sign in with. Don’t include anything private.</span>
        </label>
        <button type="submit" className="btn btn-block" disabled={busy}>{busy ? 'Sending the report' : session ? 'Send report' : 'Sign in and send report'}</button>
        {mail ? <p className="muted center">Or <a href={mail}>report it by email</a> without signing in.</p> : null}
      </form>
    </Dialog>
  );
}

function FundraiserSkeleton() {
  return (
    <div className="container page fpage" aria-busy="true">
      <div className="fhead">
        <div className="fchips"><span className="chip skeleton">Category</span></div>
        <h1 className="ftitle"><span className="skeleton">A fundraiser title that is loading right now</span></h1>
        <div className="fcover"><div className="cover skeleton" /></div>
      </div>
      <aside className="fside panel">
        <div className="fside-amount" aria-hidden="true"><p className="fside-total"><span className="skeleton">0.0000 DASH</span></p><p><span className="skeleton">raised of 100 DASH goal</span></p></div>
        <div className="progress" data-size="lg"><span style={{ width: 0 }} /></div>
        <button type="button" className="btn btn-lg btn-block" disabled>Donate privately</button>
      </aside>
      <div className="fbody">
        <div className="story">
          <p><span className="skeleton">A line of the story that is still loading from Dash Platform and will be here shortly.</span></p>
          <p><span className="skeleton">Another line of the story that is still loading from Dash Platform.</span></p>
        </div>
      </div>
    </div>
  );
}

export function Fundraiser() {
  const { id } = useParams();
  const { campaign, state, checked, checkFailed, retry } = useCampaign(id);
  const tally = useTally(campaign);
  const organizer = useOrganizer(campaign?.ownerId);
  const { session } = useAuth();
  const toast = useToast();
  const [donating, setDonating] = useState(false);
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    if (campaign) document.title = `${campaign.title} · ${APP_NAME}`;
    return () => {
      document.title = `${APP_NAME} · Private fundraising on Dash`;
    };
  }, [campaign]);

  const link = useMemo(() => {
    try {
      // Anything but a web page (a wallet link, a script) is not shown as a link.
      const url = campaign?.link ? new URL(campaign.link) : null;
      return url?.protocol === 'https:' ? url : null;
    } catch {
      return null;
    }
  }, [campaign]);

  if (state === 'loading') return <FundraiserSkeleton />;
  if (!campaign) {
    return (
      <div className="container page">
        <div className="empty">
          <h1>{state === 'failed' ? 'Could not reach Dash Platform' : 'Fundraiser not found'}</h1>
          <p>{state === 'failed' ? 'Fundraisers are read straight from the network, and it did not answer.' : 'It may have been removed by its organizer, or the link may be wrong.'}</p>
          {state === 'failed' ? <button type="button" className="btn" onClick={retry}>Try again</button> : <Link className="btn" to="/explore">Explore fundraisers</Link>}
        </div>
      </div>
    );
  }

  const share = async () => {
    const data = { title: campaign.title, text: campaign.summary, url: location.href };
    if (navigator.share) {
      await navigator.share(data).catch(() => undefined);
      return;
    }
    try {
      await navigator.clipboard.writeText(location.href);
      toast('Link copied');
    } catch {
      toast('Copy the address from your browser’s address bar', 'error');
    }
  };
  const name = organizer?.name ? `@${organizer.name}` : null;
  const own = session?.identityId === campaign.ownerId;

  return (
    <div className="container page fpage">
      <div className="fhead">
        <div className="fchips">
          <Link className="chip" to={`/explore?category=${campaign.category}`}>{CATEGORY_LABEL[campaign.category]}</Link>
          <ReviewChip campaign={campaign} />
          {campaign.closed ? <span className="chip">Closed</span> : null}
        </div>
        <h1 className="ftitle">{campaign.title}</h1>
        <p className="fsummary">{campaign.summary}</p>

        {campaign.reviewed === false ? (
          <div className="notice notice-caution fwarn">
            <Icon name="alert" />
            <div>
              <strong>{campaign.review?.stale ? 'This fundraiser changed after it was reviewed.' : 'This fundraiser has not been reviewed.'}</strong>{' '}
              {own ? 'It is visible to anyone with the link, and it joins the listings once a reviewer approves it.' : 'Only give if you know the organizer.'}
            </div>
          </div>
        ) : null}

        <div className="fcover"><Cover campaign={campaign} eager /></div>

        <div className="forganizer">
          <span className="avatar avatar-lg" aria-hidden="true">{(organizer?.name ?? campaign.title).slice(0, 1).toUpperCase()}</span>
          <div>
            <p><strong>{name ?? (organizer ? 'An organizer without a username' : <span className="skeleton">@organizer-name</span>)}</strong> is organizing this fundraiser</p>
            <p className="muted forganizer-meta">
              {campaign.location ? <span><Icon name="pin" size={15} />{campaign.location}</span> : null}
              <span>{campaign.kind === 'project' ? 'Project' : 'Cause'}</span>
              {campaign.createdAt ? <span>Started {formatDate(campaign.createdAt)}</span> : null}
            </p>
          </div>
          {own ? <Link className="btn btn-secondary btn-sm forganizer-edit" to={`/dashboard/${campaign.id}`}><Icon name="edit" size={16} />Edit</Link> : null}
        </div>

        {link ? (
          <a className="chip chip-link" href={link.href} rel="noopener noreferrer nofollow" target="_blank"><Icon name="link" />{link.hostname.replace(/^www\./, '')}<Icon name="external" /></a>
        ) : null}
      </div>

      <Sidebar campaign={campaign} tally={tally} onDonate={() => setDonating(true)} onShare={share} />

      <div className="fbody">
        <section className="fblock">
          <h2>About this fundraiser</h2>
          <Story text={campaign.story} />
          <div className="fblock-actions">
            <button type="button" className="btn" disabled={campaign.closed || campaign.duplicate} onClick={() => setDonating(true)}>Donate privately</button>
            <button type="button" className="btn btn-secondary" onClick={share}>Share</button>
          </div>
        </section>

        <Spending campaign={campaign} />
        <Words tally={tally} duplicate={Boolean(campaign.duplicate)} />

        <p className="freport">
          <button type="button" className="link-btn" onClick={() => setReporting(true)}><Icon name="flag" size={15} />Report this fundraiser</button>
        </p>
      </div>

      <div className="fsticky">
        <div>
          <strong className="num">{tally.status === 'unverified' ? 'Not verified' : <Figure known={tally.basis !== 'none'} note="Total not counted yet">{formatDashShort(raised(tally.donations))} DASH</Figure>}</strong>
          <span className="muted">{campaign.goal && tally.status !== 'unverified' ? `of ${formatDashShort(campaign.goal)}` : ''}</span>
        </div>
        <button type="button" className="btn" disabled={campaign.closed || campaign.duplicate} onClick={() => setDonating(true)}>Donate privately</button>
      </div>

      <DonateDialog campaign={campaign} checked={checked} checkFailed={checkFailed} onRetry={retry} open={donating} onClose={() => setDonating(false)} />
      <ReportDialog campaign={campaign} open={reporting} onClose={() => setReporting(false)} />
    </div>
  );
}
