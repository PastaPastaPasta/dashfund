import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { signerOf } from '@/auth/session';
import { APP_NAME, CONTRACT_ID, NETWORK } from '@/config';
import { source } from '@/data';
import { useRefreshCampaigns } from '@/data/hooks';
import { CATEGORIES, CATEGORY_LABEL, type Campaign, type CampaignDraft, type CampaignKind, type Category } from '@/data/types';
import { toHex, utf8Length } from '@/lib/bytes';
import { describeError } from '@/lib/errors';
import { dashDecimal, formatDashShort, parseDash } from '@/lib/format';
import { compressCover } from '@/lib/image';
import { checkView, isAddress, keyFingerprint, readViewingKey, useViewerReady } from '@/lib/viewer';
import { GeneratedCover } from './Cover';
import { Icon } from './Icon';
import { useToast } from './Toast';

const DRAFT_KEY = `dashfund:${NETWORK}:${CONTRACT_ID ?? 'none'}:draft:v1`;
const STEPS = ['Basics', 'Story', 'Receiving', 'Review'] as const;
const STORY_BYTES = 5000;
const MAX_SPENDING = 8;
/** The largest goal the contract stores, in credits. */
const MAX_GOAL = 9_007_199_254_740_991n;

interface FormState {
  kind: CampaignKind;
  category: Category;
  title: string;
  summary: string;
  location: string;
  goal: string;
  story: string;
  link: string;
  spending: { label: string; amount: string }[];
  address: string;
  viewingKey: string;
  withoutKey: boolean;
  understood: boolean;
  closed: boolean;
}

const EMPTY: FormState = {
  kind: 'project',
  category: 'community',
  title: '',
  summary: '',
  location: '',
  goal: '',
  story: '',
  link: '',
  spending: [{ label: '', amount: '' }],
  address: '',
  viewingKey: '',
  withoutKey: false,
  understood: false,
  closed: false,
};

function fromCampaign(campaign: Campaign): FormState {
  return {
    kind: campaign.kind,
    category: campaign.category,
    title: campaign.title,
    summary: campaign.summary,
    location: campaign.location ?? '',
    goal: campaign.goal ? dashDecimal(campaign.goal) : '',
    story: campaign.story,
    link: campaign.link ?? '',
    spending: campaign.spending.length ? campaign.spending.map((line) => ({ label: line.label, amount: dashDecimal(line.credits) })) : [{ label: '', amount: '' }],
    address: campaign.address,
    viewingKey: campaign.viewingKey ? toHex(campaign.viewingKey) : '',
    withoutKey: !campaign.viewingKey,
    understood: Boolean(campaign.viewingKey),
    closed: campaign.closed,
  };
}

function loadDraft(): FormState {
  try {
    const stored = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<FormState> | null;
    if (stored && typeof stored === 'object') return { ...EMPTY, ...stored, understood: false, closed: false };
  } catch { /* A draft that cannot be read is dropped. */ }
  return EMPTY;
}

interface Receiving {
  addressError: string;
  keyError: string;
  key: Uint8Array | null;
  fingerprint: string;
}

const EMPTY_RECEIVING: Receiving = { addressError: '', keyError: '', key: null, fingerprint: '' };

function checkLink(text: string): string {
  if (!text.trim()) return '';
  try {
    return new URL(text.trim()).protocol === 'https:' ? '' : 'Use a link that starts with https://';
  } catch {
    return 'That is not a link. It should start with https://';
  }
}

function checkReceiving(form: FormState): Receiving {
  const address = form.address.trim();
  const result: Receiving = { ...EMPTY_RECEIVING };
  if (address && !isAddress(address)) {
    result.addressError = `That is not a shielded address on this network. It starts with ${NETWORK === 'mainnet' ? 'dash1z' : 'tdash1z'}.`;
  }
  if (form.withoutKey || !form.viewingKey.trim()) return result;
  const read = readViewingKey(form.viewingKey);
  if ('error' in read) {
    result.keyError = /other network/.test(read.error) ? 'That key is for the other network.' : 'That is not a viewing key. Copy it again from your wallet.';
    return result;
  }
  const viewError = address && !result.addressError ? checkView(read.key, address) : null;
  if (viewError) {
    result.keyError = /default address/.test(viewError)
      ? 'This is the account’s main address, which also receives your own change. Use the fundraising address your wallet shows next to this key.'
      : 'This key does not belong to the address above. Copy both from the same place in your wallet.';
    return result;
  }
  result.key = read.key;
  result.fingerprint = keyFingerprint(read.key);
  return result;
}

function Field({ label, hint, error, optional, counter, children }: { label: string; hint?: ReactNode; error?: string; optional?: boolean; counter?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">
        <span>{label}{optional ? <small> optional</small> : null}</span>
        {counter ? <small className="num">{counter}</small> : null}
      </span>
      {children}
      <span className="field-hint" data-tone={error ? 'error' : undefined} role={error ? 'alert' : undefined}>{error || hint}</span>
    </label>
  );
}

interface PublishState {
  phase: 'picture' | 'saving';
  done: number;
  total: number;
}

export function FundraiserForm({ existing }: { existing?: Campaign }) {
  const { session, askToSignIn } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const refresh = useRefreshCampaigns();
  const [form, setForm] = useState<FormState>(() => (existing ? fromCampaign(existing) : loadDraft()));
  const [step, setStep] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [picture, setPicture] = useState<{ bytes: Uint8Array; url: string } | null>(null);
  const [pictureError, setPictureError] = useState('');
  const [pictureBusy, setPictureBusy] = useState(false);
  const [removePicture, setRemovePicture] = useState(false);
  const [publishing, setPublishing] = useState<PublishState | null>(null);
  const [dragging, setDragging] = useState(false);
  const dirty = useRef(false);
  /** The picture already stored on Dash Platform by an attempt that failed later, so a retry does not pay for it twice. */
  const stored = useRef<{ bytes: Uint8Array; cover: { group: string; chunks: number } } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    dirty.current = true;
    setForm((current) => ({ ...current, [key]: value }));
  };

  useEffect(() => {
    if (existing || !dirty.current) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
    } catch { /* The draft lasts for this visit. */ }
  }, [form, existing]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (existing && dirty.current && !publishing) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [existing, publishing]);

  useEffect(() => () => {
    if (picture) URL.revokeObjectURL(picture.url);
  }, [picture]);

  const viewerReady = useViewerReady();
  const receiving = useMemo<Receiving>(() => (viewerReady ? checkReceiving(form) : EMPTY_RECEIVING), [form, viewerReady]);
  const goal = form.goal.trim() ? parseDash(form.goal) : null;
  const storyBytes = utf8Length(form.story);
  const spending = form.spending
    .map((line) => ({ label: line.label.trim(), credits: parseDash(line.amount) }))
    .filter((line): line is { label: string; credits: bigint } => Boolean(line.label) && line.credits !== null && line.credits > 0n);
  const planned = spending.reduce((sum, line) => sum + line.credits, 0n);
  const halfFilled = form.spending.some((line) => {
    const credits = parseDash(line.amount);
    return (line.label.trim() !== '' || line.amount.trim() !== '') && (!line.label.trim() || credits === null || credits <= 0n);
  });
  const spendingError = halfFilled ? 'Give each spending item a name and an amount, or remove it.' : '';
  const linkError = checkLink(form.link);

  const problems: string[][] = [
    [
      form.title.trim().length < 3 ? 'Give the fundraiser a title.' : '',
      !form.summary.trim() ? 'Add a one-line summary.' : '',
      form.goal.trim() && (!goal || goal <= 0n) ? 'The goal should be an amount like 25.' : goal && goal > MAX_GOAL ? 'That goal is too large to store. Use 90,000 DASH or less.' : '',
    ],
    [!form.story.trim() ? 'Tell the story.' : '', storyBytes > STORY_BYTES ? 'The story is too long.' : '', spendingError, linkError],
    [
      !viewerReady ? 'The address check is still loading. Try again in a moment.' : '',
      !form.address.trim() ? 'Add the address donations go to.' : receiving.addressError,
      !form.withoutKey && !form.viewingKey.trim() ? 'Add the viewing key, or choose to publish without one.' : receiving.keyError,
      !form.withoutKey && receiving.key && !form.understood ? 'Confirm that you understand what the key shows.' : '',
    ],
    [],
  ].map((list) => list.filter(Boolean));
  const firstProblemStep = problems.findIndex((list) => list.length > 0);

  const go = (next: number) => {
    setStep(next);
    setShowErrors(false);
    top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const choosePicture = async (file: File | undefined) => {
    if (!file) return;
    setPictureError('');
    setPictureBusy(true);
    try {
      const bytes = await compressCover(file);
      dirty.current = true;
      setRemovePicture(false);
      setPicture({ bytes, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/webp' })) });
    } catch (error) {
      setPictureError(error instanceof Error ? error.message : 'That picture could not be read.');
    } finally {
      setPictureBusy(false);
    }
  };

  const publish = async () => {
    if (!session) {
      askToSignIn('Sign in to publish. Your wallet signs the fundraiser so that only you can change it.');
      return;
    }
    if (existing && existing.ownerId !== session.identityId) {
      toast('This fundraiser belongs to another identity.', 'error');
      return;
    }
    const signer = signerOf(session);
    try {
      let cover = removePicture ? null : (existing?.cover ?? null);
      if (picture && stored.current?.bytes === picture.bytes) {
        cover = stored.current.cover;
      } else if (picture) {
        setPublishing({ phase: 'picture', done: 0, total: 1 });
        cover = await source.uploadCover(signer, picture.bytes, (done, total) => setPublishing({ phase: 'picture', done, total }));
        stored.current = { bytes: picture.bytes, cover };
      }
      setPublishing({ phase: 'saving', done: 0, total: 1 });
      const draft: CampaignDraft = {
        title: form.title,
        summary: form.summary,
        story: form.story,
        kind: form.kind,
        category: form.category,
        location: form.location,
        address: form.address,
        viewingKey: form.withoutKey ? null : receiving.key,
        goal: goal && goal > 0n ? goal : null,
        link: form.link,
        spending,
        cover,
        closed: form.closed,
      };
      let id: string;
      if (existing) {
        await source.updateCampaign(signer, existing, draft);
        id = existing.id;
      } else {
        id = await source.createCampaign(signer, draft);
      }
      dirty.current = false;
      if (!existing) {
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch { /* Nothing to clear. */ }
      }
      await refresh();
      toast(existing ? 'Changes saved' : 'Fundraiser published');
      navigate(`/f/${id}`);
    } catch (error) {
      toast(describeError(error), 'error');
    } finally {
      setPublishing(null);
    }
  };

  const stepProblems = problems[step] ?? [];
  const pictureUrl = removePicture ? null : (picture?.url ?? null);

  return (
    <div className="wizard" ref={top}>
      <ol className="wizard-steps" aria-label="Steps">
        {STEPS.map((name, index) => (
          <li key={name} data-state={index === step ? 'current' : index < step ? 'done' : 'todo'}>
            <button type="button" onClick={() => go(index)} aria-label={`Step ${index + 1}: ${name}`} aria-current={index === step ? 'step' : undefined} disabled={Boolean(publishing)}>
              <span className="wizard-dot num">{index < step ? <Icon name="check" size={14} /> : index + 1}</span>
              <span>{name}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className="wizard-body card">
        {step === 0 ? (
          <div className="stack">
            <div className="field">
              <span className="field-label">What are you raising for?</span>
              <div className="segmented" role="group" aria-label="Kind">
                <button type="button" aria-pressed={form.kind === 'project'} onClick={() => update('kind', 'project')}>A project</button>
                <button type="button" aria-pressed={form.kind === 'cause'} onClick={() => update('kind', 'cause')}>Someone in need</button>
              </div>
              <span className="field-hint">{form.kind === 'project' ? 'Software, events, infrastructure, community work.' : 'Medical bills, education, emergencies.'}</span>
            </div>
            <Field label="Title" counter={`${form.title.length} / 80`} error={showErrors && form.title.trim().length < 3 ? 'Give the fundraiser a title.' : ''} hint="Say what it is for in a few words.">
              <input className="input" maxLength={80} value={form.title} onChange={(event) => update('title', event.target.value)} aria-invalid={showErrors && form.title.trim().length < 3} />
            </Field>
            <Field label="One-line summary" counter={`${form.summary.length} / 160`} error={showErrors && !form.summary.trim() ? 'Add a one-line summary.' : ''} hint="Shown under the title and when the link is shared.">
              <input className="input" maxLength={160} value={form.summary} onChange={(event) => update('summary', event.target.value)} aria-invalid={showErrors && !form.summary.trim()} />
            </Field>
            <div className="form-row">
              <Field label="Category">
                <select className="select" value={form.category} onChange={(event) => update('category', event.target.value as Category)}>
                  {CATEGORIES.map((category) => <option key={category} value={category}>{CATEGORY_LABEL[category]}</option>)}
                </select>
              </Field>
              <Field label="Where" optional hint="City and country.">
                <input className="input" maxLength={60} value={form.location} onChange={(event) => update('location', event.target.value)} />
              </Field>
            </div>
            <Field label="Goal in DASH" optional error={showErrors && form.goal.trim() && (!goal || goal <= 0n) ? 'The goal should be an amount like 25.' : ''} hint="The page shows progress towards it. You can raise more.">
              <input className="input num" inputMode="decimal" placeholder="25" value={form.goal} onChange={(event) => update('goal', event.target.value)} />
            </Field>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="stack">
            <div className="field">
              <span className="field-label"><span>Picture<small> optional</small></span></span>
              <div
                className="dropzone"
                data-dragging={dragging}
                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); void choosePicture(event.dataTransfer.files[0]); }}
              >
                <div className="dropzone-preview cover">
                  <GeneratedCover seed={existing?.id ?? (form.title || 'new')} category={form.category} />
                  {pictureUrl ? <img src={pictureUrl} alt="" /> : null}
                </div>
                <div className="dropzone-text">
                  <p><strong>{pictureUrl ? 'Your picture' : existing?.cover && !removePicture ? 'Keeping the current picture' : 'No picture yet'}</strong></p>
                  <p className="muted">Drop a photo here or choose one. It is cropped to this shape, shrunk, and stored on Dash Platform with its location and camera details removed.</p>
                  <div className="dropzone-actions">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={pictureBusy} onClick={() => fileInput.current?.click()}>
                      <Icon name="upload" size={16} />{pictureBusy ? 'Preparing the picture' : pictureUrl ? 'Choose another' : 'Choose a picture'}
                    </button>
                    {pictureUrl || (existing?.cover && !removePicture) ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { dirty.current = true; setPicture(null); setRemovePicture(true); }}>Remove</button>
                    ) : null}
                  </div>
                  <input ref={fileInput} type="file" accept="image/*" hidden onChange={(event) => { void choosePicture(event.target.files?.[0]); event.target.value = ''; }} />
                </div>
              </div>
              <span className="field-hint" data-tone={pictureError ? 'error' : undefined} role={pictureError ? 'alert' : undefined}>{pictureError || 'Without a picture, the page shows artwork drawn for this fundraiser.'}</span>
            </div>
            <Field
              label="Story"
              counter={`${storyBytes.toLocaleString('en-US')} / ${STORY_BYTES.toLocaleString('en-US')}`}
              error={showErrors && !form.story.trim() ? 'Tell the story.' : storyBytes > STORY_BYTES ? 'The story is too long. Shorten it a little.' : ''}
              hint="Who you are, what the money is for, and how people will know it was used. Leave a blank line between paragraphs."
            >
              <textarea className="textarea textarea-story" value={form.story} onChange={(event) => update('story', event.target.value)} aria-invalid={(showErrors && !form.story.trim()) || storyBytes > STORY_BYTES} />
            </Field>
            <div className="field">
              <span className="field-label"><span>How the funds will be used<small> optional</small></span></span>
              <div className="spending-edit">
                {form.spending.map((line, index) => (
                  <div className="spending-edit-row" key={index}>
                    <input className="input" placeholder="What it pays for" aria-label={`Item ${index + 1}`} maxLength={60} value={line.label} onChange={(event) => update('spending', form.spending.map((entry, at) => (at === index ? { ...entry, label: event.target.value } : entry)))} />
                    <input className="input num" placeholder="DASH" aria-label={`Amount for item ${index + 1}`} inputMode="decimal" value={line.amount} onChange={(event) => update('spending', form.spending.map((entry, at) => (at === index ? { ...entry, amount: event.target.value } : entry)))} />
                    <button type="button" className="icon-btn" aria-label={`Remove item ${index + 1}`} disabled={form.spending.length === 1} onClick={() => update('spending', form.spending.filter((_, at) => at !== index))}>
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="spending-edit-foot">
                <button type="button" className="btn btn-ghost btn-sm" disabled={form.spending.length >= MAX_SPENDING} onClick={() => update('spending', [...form.spending, { label: '', amount: '' }])}>
                  <Icon name="plus" size={16} />Add an item
                </button>
                {planned > 0n ? (
                  <span className="muted spending-edit-total" data-tone={goal && goal > 0n && planned !== goal ? 'caution' : undefined}>
                    <span className="num">{formatDashShort(planned)} DASH</span> planned{goal && goal > 0n ? (planned === goal ? ', the same as your goal' : `, your goal is ${formatDashShort(goal)} DASH`) : ''}
                  </span>
                ) : null}
              </div>
            </div>
            <Field label="Link" optional error={linkError} hint="A project page, a repository, or anywhere people can learn more.">
              <input className="input" inputMode="url" placeholder="https://" maxLength={255} value={form.link} onChange={(event) => update('link', event.target.value)} aria-invalid={Boolean(linkError)} />
            </Field>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="stack">
            <div className="notice">
              <Icon name="wallet" />
              <div>
                <strong>Where to find these.</strong> In DashPay Desktop, open Receive, choose Shielded, then “Fundraising address and viewing key”. It shows an address made for fundraising and the viewing key that goes with it. Copy both here.
              </div>
            </div>
            <Field label="Shielded address" error={showErrors && !form.address.trim() ? 'Add the address donations go to.' : receiving.addressError} hint="Donations go straight to this address.">
              <textarea className="textarea input-mono textarea-key" rows={2} spellCheck={false} autoComplete="off" value={form.address} onChange={(event) => update('address', event.target.value.replace(/\s+/g, ''))} aria-invalid={Boolean(receiving.addressError)} />
            </Field>
            {form.withoutKey ? null : (
              <Field
                label="Viewing key"
                error={showErrors && !form.viewingKey.trim() ? 'Add the viewing key, or choose to publish without one.' : receiving.keyError}
                hint={receiving.key ? <span className="hint-ok"><Icon name="check" size={16} />Checked: this key reads the address above. Fingerprint <span className="mono">{receiving.fingerprint}</span></span> : 'It lets the page count donations. It cannot spend.'}
              >
                <textarea className="textarea input-mono textarea-key" rows={3} spellCheck={false} autoComplete="off" value={form.viewingKey} onChange={(event) => update('viewingKey', event.target.value.replace(/\s+/g, ''))} aria-invalid={Boolean(receiving.keyError)} />
              </Field>
            )}
            {!form.withoutKey && receiving.key ? (
              <label className="check check-box" data-invalid={showErrors && !form.understood}>
                <input type="checkbox" checked={form.understood} onChange={(event) => update('understood', event.target.checked)} />
                <span>
                  <strong>I understand what publishing this key does.</strong> Anyone will be able to see every payment this wallet’s shielded balance receives, now and later, and when it spends and how much it keeps, which can be enough to work out how much it sent. Who it pays stays private only for payments to other shielded addresses: moving money in from or out to a regular Dash address, a Platform address or an identity balance is public, and the key ties it to this wallet. Anyone who has another address of the same shielded balance can tell it is this wallet’s. I cannot take the key back. I am using a wallet kept for fundraising, not my everyday one.
                </span>
              </label>
            ) : null}
            <label className="check">
              <input type="checkbox" checked={form.withoutKey} onChange={(event) => update('withoutKey', event.target.checked)} />
              <span>Publish without a viewing key. The page will not show a total or any donations, and will say it is not verified.</span>
            </label>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="stack">
            <div className="review-preview">
              <div className="cover">
                <GeneratedCover seed={existing?.id ?? (form.title || 'new')} category={form.category} />
                {pictureUrl ? <img src={pictureUrl} alt="" /> : null}
              </div>
              <div>
                <p className="muted">{form.kind === 'project' ? 'Project' : 'Cause'} · {CATEGORY_LABEL[form.category]}{form.location.trim() ? ` · ${form.location.trim()}` : ''}</p>
                <h3>{form.title.trim() || 'Untitled fundraiser'}</h3>
                <p>{form.summary.trim()}</p>
                <p className="muted">{goal && goal > 0n ? `Goal ${formatDashShort(goal)} DASH` : 'No goal set'} · {form.withoutKey ? 'Not verified' : receiving.key ? 'Verified total' : 'Viewing key missing'}</p>
              </div>
            </div>
            {firstProblemStep >= 0 ? (
              <div className="notice notice-caution">
                <Icon name="alert" />
                <div>
                  <strong>A few things are missing.</strong>
                  <ul className="problem-list">
                    {problems.flatMap((list, index) => list.map((problem) => (
                      <li key={`${index}-${problem}`}><button type="button" className="link-btn" onClick={() => { go(index); setShowErrors(true); }}>{STEPS[index]}</button>: {problem}</li>
                    )))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="notice">
                <Icon name="info" />
                <div>
                  {existing
                    ? existing.reviewed
                      ? 'Saving sends this fundraiser back to review. It stays reachable by its link and returns to the listings once a reviewer has looked at the changes.'
                      : 'Your changes are saved to Dash Platform and are public straight away.'
                    : `Publishing stores the fundraiser on Dash Platform, paid from your identity’s credit: a few cents, a little more with a picture. It is reachable by its link at once and joins the listings after a ${APP_NAME} reviewer has read it.`}
                </div>
              </div>
            )}
            {existing ? (
              <label className="check">
                <input type="checkbox" checked={form.closed} onChange={(event) => update('closed', event.target.checked)} />
                <span>Close this fundraiser. It stays readable, stops asking for donations and leaves the listings.</span>
              </label>
            ) : null}
          </div>
        ) : null}

        <div className="wizard-foot">
          <button type="button" className="btn btn-secondary" disabled={step === 0 || Boolean(publishing)} onClick={() => go(step - 1)}><Icon name="arrowLeft" size={18} />Back</button>
          <p className="wizard-status" role="status">
            {publishing
              ? publishing.phase === 'picture'
                ? `Storing the picture, piece ${Math.min(publishing.done + 1, publishing.total)} of ${publishing.total}`
                : 'Saving the fundraiser'
              : showErrors && stepProblems[0]
                ? stepProblems[0]
                : `Step ${step + 1} of ${STEPS.length}`}
          </p>
          {step < STEPS.length - 1 ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (stepProblems.length > 0) setShowErrors(true);
                else go(step + 1);
              }}
            >
              Continue<Icon name="arrowRight" size={18} />
            </button>
          ) : (
            <button type="button" className="btn" disabled={firstProblemStep >= 0 || Boolean(publishing)} onClick={publish}>
              {publishing ? 'Publishing' : !session ? 'Sign in to publish' : existing ? 'Save changes' : 'Publish fundraiser'}
            </button>
          )}
        </div>
        {publishing ? (
          <div className="progress wizard-progress" role="progressbar" aria-label="Publishing" aria-valuemin={0} aria-valuemax={publishing.total} aria-valuenow={publishing.done}>
            <span style={{ width: `${publishing.phase === 'saving' ? 96 : Math.max(6, (publishing.done / publishing.total) * 90)}%` }} />
          </div>
        ) : <div className="wizard-progress" />}
      </div>
    </div>
  );
}
