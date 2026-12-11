import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { awaitLogin, createLoginRequest, type LoginRequest } from '@/auth/appconnect';
import { useAuth } from '@/auth/AuthContext';
import { signInWithKey } from '@/auth/keysignin';
import type { Session } from '@/auth/session';
import { APP_NAME, FIXTURE } from '@/config';
import { FIXTURE_ORGANIZER } from '@/data/fixture';
import { useOrganizer } from '@/data/hooks';
import { middle } from '@/lib/format';
import { CopyButton } from './CopyButton';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

type Phase =
  | { step: 'request'; login: LoginRequest; qr: string }
  | { step: 'confirm'; sessions: Session[] }
  | { step: 'expired' }
  | { step: 'failed'; message: string };

function IdentityChoice({ session, onPick }: { session: Session; onPick(): void }) {
  const organizer = useOrganizer(session.identityId);
  return (
    <button type="button" className="identity-choice" onClick={onPick}>
      <span className="avatar" aria-hidden="true">{(organizer?.name ?? session.identityId).slice(0, 1).toUpperCase()}</span>
      <span>
        <strong>{organizer?.name ? `@${organizer.name}` : 'Identity without a username'}</strong>
        <span className="muted mono">{middle(session.identityId, 8, 6)}</span>
      </span>
      <Icon name="arrowRight" />
    </button>
  );
}

function WalletSignIn() {
  const { signIn } = useAuth();
  const [phase, setPhase] = useState<Phase | null>(null);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setPhase(null);
    (async () => {
      try {
        if (FIXTURE) {
          const qr = await QRCode.toString('dashpay://connect?v=2&n=t&r=sample-request', { type: 'svg', margin: 0, errorCorrectionLevel: 'L' });
          setPhase({ step: 'request', login: { uri: 'dashpay://connect?v=2&n=t&r=sample-request' } as LoginRequest, qr });
          return;
        }
        const login = createLoginRequest();
        const qr = await QRCode.toString(login.uri, { type: 'svg', margin: 0, errorCorrectionLevel: 'L' });
        if (abort.signal.aborted) return;
        setPhase({ step: 'request', login, qr });
        const outcome = await awaitLogin(login, abort.signal);
        if (!outcome || abort.signal.aborted) return;
        if (outcome.kind === 'granted') setPhase({ step: 'confirm', sessions: outcome.sessions });
        else if (outcome.kind === 'expired') setPhase({ step: 'expired' });
        else setPhase({ step: 'failed', message: 'Too many answers arrived for this request. Start again.' });
      } catch (error) {
        if (!abort.signal.aborted) setPhase({ step: 'failed', message: error instanceof Error ? error.message : 'Could not reach Dash Platform.' });
      }
    })();
    return () => abort.abort();
  }, [turn]);

  if (!phase) {
    return (
      <div className="signin-wallet">
        <div className="qr skeleton" />
        <p className="muted">Preparing a sign-in request</p>
      </div>
    );
  }
  if (phase.step === 'confirm') {
    return (
      <div className="stack">
        <p>{phase.sessions.length === 1 ? 'Your wallet answered. Continue as:' : 'More than one wallet answered. Choose yours:'}</p>
        {phase.sessions.map((session) => (
          <IdentityChoice key={session.identityId} session={session} onPick={() => signIn(session)} />
        ))}
      </div>
    );
  }
  if (phase.step === 'expired' || phase.step === 'failed') {
    return (
      <div className="stack">
        <div className="notice notice-caution">
          <Icon name="clock" />
          <div>{phase.step === 'expired' ? 'This request ran out after ten minutes.' : phase.message}</div>
        </div>
        <button type="button" className="btn btn-block" onClick={() => setTurn((value) => value + 1)}>Start again</button>
      </div>
    );
  }
  return (
    <div className="signin-wallet">
      <div className="qr" role="img" aria-label="Sign-in code for your wallet" dangerouslySetInnerHTML={{ __html: phase.qr }} />
      <ol className="steps">
        <li>Open your Dash wallet and scan this code, or use the button below on this device.</li>
        <li>Approve the request. Your wallet adds a key that can only manage your fundraisers here.</li>
      </ol>
      <a className="btn btn-block" href={phase.login.uri}><Icon name="wallet" size={18} />Open in my wallet</a>
      <CopyButton value={phase.login.uri} className="btn btn-secondary btn-block" copied="Link copied">Copy sign-in link</CopyButton>
      <p className="signin-wait"><span className="pulse" aria-hidden="true" />Waiting for your wallet</p>
      {FIXTURE ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => signIn({ kind: 'wallet', identityId: FIXTURE_ORGANIZER, keyId: 1, privateKey: new Uint8Array(32).fill(7), expiresAt: null })}>
          Sample data: approve as the sample organizer
        </button>
      ) : null}
    </div>
  );
}

function KeySignIn() {
  const { signIn } = useAuth();
  const [identityId, setIdentityId] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const keyInput = useRef<HTMLInputElement>(null);
  return (
    <form
      className="stack"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        const result = await signInWithKey(identityId, key).catch(() => ({ error: 'Could not reach Dash Platform. Try again.' }));
        setBusy(false);
        if ('error' in result) {
          setError(result.error);
          keyInput.current?.focus();
        } else {
          signIn(result.session);
        }
      }}
    >
      <div className="notice notice-caution">
        <Icon name="alert" />
        <div>Only for wallets that cannot sign in above. The key is kept in this browser until you sign out. Never paste a master key.</div>
      </div>
      <label className="field">
        <span className="field-label">Identity ID</span>
        <input className="input input-mono" value={identityId} onChange={(event) => setIdentityId(event.target.value)} autoComplete="off" spellCheck={false} required />
      </label>
      <label className="field">
        <span className="field-label">High-level authentication key</span>
        <input ref={keyInput} className="input input-mono" type="password" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" spellCheck={false} required aria-invalid={Boolean(error)} />
        <span className="field-hint" data-tone="error" role="alert">{error}</span>
      </label>
      <button type="submit" className="btn btn-block" disabled={busy}>{busy ? 'Checking the key' : 'Sign in with this key'}</button>
    </form>
  );
}

export function SignInDialog() {
  const { prompt, dismissPrompt } = useAuth();
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => {
    if (!prompt) setAdvanced(false);
  }, [prompt]);
  return (
    <Dialog open={Boolean(prompt)} onClose={dismissPrompt} title={`Sign in to ${APP_NAME}`} subtitle={prompt?.reason}>
      {advanced ? <KeySignIn /> : <WalletSignIn />}
      <button type="button" className="link-btn signin-other" onClick={() => setAdvanced((value) => !value)}>
        {advanced ? 'Back to signing in with a wallet' : 'Other ways to sign in'}
      </button>
    </Dialog>
  );
}
