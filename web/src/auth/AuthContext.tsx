import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CURATOR_ID, FIXTURE } from '@/config';
import { FIXTURE_CURATOR, FIXTURE_ORGANIZER } from '@/data/fixture';
import { loadSession, saveSession, type Session } from './session';

interface AuthState {
  session: Session | null;
  isCurator: boolean;
  signIn(session: Session): void;
  signOut(): void;
  /** Whether the sign-in dialog is open, and what the person was about to do. */
  prompt: { reason: string } | null;
  askToSignIn(reason: string): void;
  dismissPrompt(): void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [prompt, setPrompt] = useState<{ reason: string } | null>(null);

  const signIn = useCallback((next: Session) => {
    saveSession(next);
    setSession(next);
    setPrompt(null);
  }, []);
  const signOut = useCallback(() => {
    saveSession(null);
    setSession(null);
  }, []);
  const askToSignIn = useCallback((reason: string) => setPrompt({ reason }), []);
  const dismissPrompt = useCallback(() => setPrompt(null), []);

  useEffect(() => {
    const onStorage = () => setSession(loadSession());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!session?.expiresAt) return;
    const remaining = session.expiresAt - Date.now();
    if (remaining <= 0) {
      signOut();
      return;
    }
    const timer = setTimeout(signOut, Math.min(remaining, 2_000_000_000));
    return () => clearTimeout(timer);
  }, [session, signOut]);

  useEffect(() => {
    if (!FIXTURE) return;
    const sample = (identityId: string): Session => ({ kind: 'wallet', identityId, keyId: 1, privateKey: new Uint8Array(32).fill(7), expiresAt: null });
    (window as unknown as Record<string, unknown>).__dashfundFixture = {
      signInAs: (who: 'organizer' | 'curator') => signIn(sample(who === 'curator' ? FIXTURE_CURATOR : FIXTURE_ORGANIZER)),
      signOut,
    };
  }, [signIn, signOut]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      isCurator: Boolean(session && (FIXTURE ? session.identityId === FIXTURE_CURATOR : session.identityId === CURATOR_ID)),
      signIn,
      signOut,
      prompt,
      askToSignIn,
      dismissPrompt,
    }),
    [session, signIn, signOut, prompt, askToSignIn, dismissPrompt],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth needs an AuthProvider');
  return value;
}
